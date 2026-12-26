import { error, fail } from "@sveltejs/kit";
import { officialGroupPayload, manualPayload, panelFunction } from "../../../lib/server/staging-panel";
import { manualOutcome } from "../../../lib/panel/manual-submission";
import { manualReceiptMaxBytes, manualReceiptSizeError } from "../../../lib/panel/manual-receipt";
import { canOperate, panelPermissions } from "../../../lib/panel/permissions";
import { sections } from "../../../lib/panel/navigation";
import { auditLabel, pesosToCents, withPaymentOwners, withActivityOwners, type OverviewSnapshot, type Config, type Group, type PaymentLists, type Registration } from "../../../lib/panel/staging-presentation";
import { requireStaff } from "../../../lib/server/panel-auth";
import { readEmergencyReport } from "../../../lib/server/emergency-report";
import type { Actions, PageServerLoad } from "./$types";

const liveSections = new Set(["resumen", "registros", "delegaciones", "finanzas", "asignaciones", "espera", "configuracion", "auditoria", "usuarios", "catalogo"]);

export const load: PageServerLoad = async (event) => {
  const demo = import.meta.env.DEV && !import.meta.env.PANEL_HOSTED;
  if (!demo && !import.meta.env.PANEL_HOSTED) error(404, "Panel no disponible.");
  const section = sections.find(([id]) => id === (event.params.section ?? "resumen"));
  if (!section || event.params.section === "resumen") error(404, "Sección desconocida");
  const emergencyReport = section[0] === "emergencias" ? await readEmergencyReport(event) : null;
  const staff = emergencyReport || demo ? null : await requireStaff(event);
  const role = emergencyReport?.role ?? staff?.role ?? null;
  let live: unknown = null;
  let liveError = false;
  let assignments: unknown = null;
  let manualSettings: unknown = null;
  const people = event.url.searchParams.get("personas") === "2" ? 2 : 1;
  const permissions = panelPermissions(role ?? null);
  if (staff && liveSections.has(section[0])) {
    const { supabase } = staff;
    if (section[0] === "usuarios" && !permissions.administration) {
      live = [];
    } else if (section[0] === "usuarios") {
      const users = await panelFunction(supabase, "staging-panel-users").catch(() => null);
      live = users?.ok ? await users.json() : null;
      liveError = !users?.ok;
    } else {
      const needsCatalog = ["registros", "espera", "finanzas"].includes(section[0]);
      const needsNames = section[0] === "finanzas" || section[0] === "resumen";
      const [result, registrations, groups, status, manualStatus] = await Promise.all([
        section[0] === "asignaciones" ? supabase.rpc("staging_assignment_desk") :
        supabase.rpc("staging_panel_snapshot", { view_name: section[0] === "resumen" ? "resumen_presentacion" : section[0] }),
        needsNames ? supabase.rpc("staging_panel_snapshot", { view_name: "registros" }) : null,
        needsNames ? supabase.rpc("staging_panel_snapshot", { view_name: "delegaciones" }) : null,
        needsCatalog ? Promise.resolve(supabase.rpc("staging_panel_assignment_status")).catch(() => null) : null,
        section[0] === "delegaciones" ? supabase.rpc("staging_panel_snapshot", { view_name: "configuracion" }) :
        section[0] === "registros" ? Promise.all([1, 2].map(async count => {
          const response = await panelFunction(supabase, "delegation-registration/manual-status?people=" + count).catch(() => null);
          return response?.ok ? response.json().catch(() => null) : null;
        })) : null,
      ]);
      live = section[0] === "asignaciones" ? result.data?.rows : result.data;
      if (live && needsNames) {
        const records = (registrations?.data ?? []) as Registration[];
        const institutions = (groups?.data ?? []) as Group[];
        live = section[0] === "finanzas"
          ? withPaymentOwners(live as PaymentLists, records, institutions)
          : withActivityOwners(live as OverviewSnapshot, records, institutions);
      }
      assignments = section[0] === "asignaciones" ? result.data : status?.error ? null : status?.data ?? null;
      liveError = Boolean(result.error || live == null || registrations?.error || groups?.error ||
        (section[0] === "asignaciones" && !Array.isArray(live)));
      if (Array.isArray(manualStatus)) {
        if (manualStatus.some(Boolean)) manualSettings = manualStatus;
      } else if (manualStatus?.data) manualSettings = (manualStatus.data as Config).faculty;
    }
  }
  return { permissions, section: section[0], title: section[1], role, demo, live, liveError, assignments, manualSettings, people,
    emergencyReport, operatorId: staff?.operatorId, requestId: crypto.randomUUID() };
};

export const actions: Actions = {
  default: async (event) => {
    if (!import.meta.env.PANEL_HOSTED) error(404);
    const { role, supabase, operatorId } = await requireStaff(event);
    const form = await event.request.formData();
    const operation = form.get("operation");
    if (typeof operation !== "string" || !canOperate(role, operation)) error(403);
    if ((operation === "faculty_resend" || operation === "faculty_overview" || operation === "faculty_copy")
        && event.params.section === "finanzas") {
      const payment = form.has("payment");
      const reference = form.get(payment ? "payment" : "folio");
      const requestId = form.get("requestId");
      const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
      if (typeof reference !== "string" || !uuid.test(reference.trim())) {
        return fail(400, { message: "Comprueba el folio del grupo." });
      }
      const target = { reference: reference.trim(), by_payment: payment };
      if (operation === "faculty_overview") {
        const { data, error: unavailable } = await supabase.rpc("faculty_mail_overview", target);
        if (unavailable || !data) return fail(400, { message: "No se pudo consultar el grupo. Revisa el folio." });
        return { overview: data };
      }
      if (operation === "faculty_copy") {
        const handle = form.get("handle");
        if (typeof handle !== "string" || !uuid.test(handle)) error(400);
        const { data, error: unavailable } = await supabase.rpc("faculty_copy_code", { ...target, handle });
        if (unavailable || !data) return fail(400, { message: "Código no disponible. Actualiza el grupo." });
        return { code: data };
      }
      const count = Number(form.get("count"));
      if (!Number.isSafeInteger(count) || count < 1 || typeof requestId !== "string" || !uuid.test(requestId)) error(400);
      const result = await supabase.rpc("resend_faculty_codes", {
        ...target, request_id: requestId, expected_count: count,
      });
      if (result.data === "changed") return fail(409, { message: "Cambió la cantidad de códigos. Vuelve a confirmar el reenvío." });
      if (result.data === "queued") return { message: "Reenvío en cola para el contacto del grupo." };
      if (result.data === "duplicate") return fail(409, { message: "Ya hay un envío pendiente o reciente para este grupo." });
      if (result.data === "empty") return fail(400, { message: "El grupo no tiene códigos disponibles." });
      return fail(400, { message: "Reenvío no disponible. Comprueba el folio y la configuración de correo." });
    }
    const subject = form.get("subject") ?? "";
    if (typeof subject !== "string") error(400);
    const input = Object.fromEntries(["reason", "representation", "expected", "wasConfirmed"].flatMap((field) => {
      const value = form.get(field);
      return typeof value === "string" && value.trim() ? [[field, value.trim()]] : [];
    }));
    if (operation === "manual" || operation === "manual_faculty") {
      const official = operation === "manual_faculty";
      const requestId = form.get("requestId");
      if (typeof requestId !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(requestId)) error(400);
      const api = official ? "faculty-registration/" : "delegation-registration/";
      const lookup = form.has("lookup");
      if (!operatorId || form.get("operatorId") !== operatorId) {
        return fail(409, { accountChanged: true, message: lookup
          ? "Cambió la cuenta del panel. Inicia sesión con la cuenta original para consultar el alta pendiente."
          : "Cambió la cuenta del panel. Se cerró el formulario sin enviar el alta." });
      }
      const headers = { "Idempotency-Key": requestId };
      let body;
      if (!lookup) {
        body = new FormData();
        body.set("payload", JSON.stringify(official ? officialGroupPayload(form) : manualPayload(form)));
        const receipt = form.get("receipt");
        if (official && (!(receipt instanceof File) || !receipt.size)) return fail(400, { rejected: true, message: "Adjunta el comprobante del pago colectivo." });
        if (receipt instanceof File && receipt.size) {
          if (receipt.size > manualReceiptMaxBytes) return fail(400, { rejected: true, message: manualReceiptSizeError });
          body.set("receipt", receipt);
        }
      }
      const result = await panelFunction(supabase, api + (lookup ? "manual-submission-status" : "manual-submit"),
        { method: "POST", body, headers }).catch(() => null);
      const data = await result?.json().catch(() => null);
      const outcome = manualOutcome(result?.status ?? 0, data, lookup, official);
      if (outcome === "conflict") {
        return fail(409, { message: lookup
          ? "No se puede consultar esta referencia con la cuenta actual. Verifica la cuenta que hizo el envío original."
          : "Esta referencia corresponde a otros datos. Los cambios no se registraron. Al consultar el estado, el folio corresponde al envío original." });
      }
      if (lookup && outcome === "rejected") {
        return fail(400, { rejected: true, message: "No se recibió el alta. Revisa los datos antes de enviar de nuevo." });
      }
      if (outcome === "rejected") {
        if (official) {
          const messages: Record<string, string> = {
            invalid_contact: "Comprueba el correo, el teléfono (7 a 15 dígitos) y los datos del responsable.",
            invalid_receipt: "Revisa el formato y el tamaño del comprobante de esta edición.",
            invalid_roster: "Incluye al menos un integrante, con un máximo de 254 caracteres por nombre.",
            review_changed: "Cambiaron las condiciones de pago. Recarga la página antes de continuar.",
          };
          return fail(400, { rejected: true, message: messages[data.error] ?? "No se recibió el alta. Revisa los datos antes de volver a enviarla." });
        }
        return fail(400, { rejected: true, message: "No se recibió el registro manual. Revisa las preferencias, los códigos, el comprobante y los datos obligatorios." +
          (data?.field ? " Campo: " + data.field : "") });
      }
      if (outcome === "pending") {
        return fail(503, { message: "El alta sigue pendiente de confirmación. Consulta su estado en unos momentos." });
      }
      if (data.waitlisted) return { operatorId, message: "Registro manual en lista de espera. Folio " + data.folio };
      if (official) return { operatorId, message: "Delegación creada con pago en revisión. Folio " + data.folio };
      return { operatorId, message: "Registro manual recibido. Folio " + data.folio };
    }
    if (operation === "user") {
      const action = form.get("action");
      const result = await panelFunction(supabase, "staging-panel-users", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, alias: form.get("alias"), role: form.get("role"), id: subject }),
      }).catch(() => null);
      if (!result?.ok) return fail(400, { message: "No se pudo guardar la cuenta." });
      const data = await result.json();
      if (action === "recovery") {
        if (typeof data.token !== "string" || !/^[a-f0-9]{56,64}$/i.test(data.token)) {
          return fail(502, { message: "No se pudo generar el enlace privado." });
        }
        return { recovery: event.url.origin + "/activar/#token=" + data.token };
      }
      if (action === "delete") return { message: "Cuenta eliminada." };
      return { message: "Cuenta guardada.", credentials: data.password ? { email: String(data.email), password: String(data.password) } : undefined };
    }
    if (operation === "batch") {
      const result = await supabase.rpc("staging_panel_batch");
      if (result.error) return fail(400, { message: "No fue posible ejecutar el lote." });
      return { message: `Lote guardado. ${result.data.placed} propuestas de ${result.data.examined} registros revisados.` };
    }
    if (operation === "faculty_codes") {
      const { data, error: unavailable } = await supabase.rpc("staging_finance_codes", { payment_id: subject });
      if (unavailable || !Array.isArray(data)) return fail(400, { message: "No se pudieron consultar los códigos." });
      return { codes: data };
    }
    if (operation === "correct_name") {
      const index = form.get("person");
      const given = form.get("given");
      const family = form.get("family");
      if ((index !== "0" && index !== "1") || typeof given !== "string" || !given.trim() ||
          typeof family !== "string" || !family.trim()) {
        return fail(400, { message: "Selecciona al participante y completa nombres y apellidos." });
      }
      const result = await supabase.rpc("staging_correct_name", {
        registration: subject, person_index: Number(index), expected_name: form.get("previous"),
        given_names: given.trim(), surnames: family.trim(),
      });
      if (result.error) return fail(400, { message: result.error.message === "stale_registration"
        ? "El nombre cambió durante la edición. Vuelve a cargar el expediente y revisa los datos."
        : "No se pudo corregir el nombre. Comprueba que el registro siga activo y que la corrección esté habilitada." });
      return { message: "Nombre corregido en el expediente " + subject + "." };
    }
    const tariffs: Record<string, number> = {};
    if (operation === "tariffs") {
      for (const key of ["individual", "pair", "faculty"]) {
        const amount = pesosToCents(form.get(key + "_mxn"));
        if (amount === null) return fail(400, { message: "Escribe cada tarifa en pesos, mayor que cero y con hasta dos decimales." });
        tariffs[key] = amount;
      }
    }
    const { error: dbError } = await supabase.rpc("staging_panel_action", {
      operation, subject,
      input: {
        ...input,
        ...(form.has("open") ? { open: form.get("open") === "true" } : {}),
        ...tariffs,
      },
    });
    if (dbError?.message === "stale_assignment") return fail(409, { message: "Otra persona cambió la asignación. Revisa la ficha actualizada antes de continuar." });
    if (dbError && operation === "reserve") return fail(409, { message: "No se pudo reservar. Comprueba la disponibilidad, el pago y el motivo." });
    if (dbError) return fail(400, { message: "La operación no pudo completarse. Revisa el estado y los datos del registro." });
    return { message: auditLabel(operation) + " · Guardado" + (subject ? " · " + subject : "") };
  },
};
