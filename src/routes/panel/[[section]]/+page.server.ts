import { error, fail } from "@sveltejs/kit";
import type { SupabaseClient } from "@supabase/supabase-js";
import { officialGroupPayload, manualModes, manualPayload, panelFunction, publicDocument } from "../../../lib/server/staging-panel";
import { manualOutcome } from "../../../lib/panel/manual-submission";
import { manualReceiptMaxBytes, manualReceiptSizeError } from "../../../lib/panel/manual-receipt";
import { canOperate, panelPermissions } from "../../../lib/panel/permissions";
import { sections } from "../../../lib/panel/navigation";
import { auditLabel, missingRosterNames, pesosToCents, withPaymentOwners, withActivityOwners, type OverviewSnapshot, type Config, type Group, type PaymentLists, type Registration } from "../../../lib/panel/staging-presentation";
import { requireStaff } from "../../../lib/server/panel-auth";
import { readEmergencyReport } from "../../../lib/server/emergency-report";
import type { Actions, PageServerLoad } from "./$types";

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const liveSections = new Set(["resumen", "registros", "delegaciones", "finanzas", "asignaciones", "espera", "configuracion", "auditoria", "usuarios", "catalogo"]);
const missingFacultyConsent = "Para abrir Faculty, configura la versión de consentimiento en «Reglamento y privacidad».";
const staleSettings = "La configuración cambió. Actualiza la página y revisa los valores antes de guardar.";

async function facultySettings(supabase: SupabaseClient) {
  const { data } = await Promise.resolve(supabase.rpc("staging_panel_snapshot", { view_name: "configuracion" }))
    .catch(() => ({ data: null }));
  const faculty = (data as Config | null)?.faculty;
  return faculty ? { ...faculty, rules_url: publicDocument(faculty.rules_url), privacy_url: publicDocument(faculty.privacy_url) } : null;
}

export const load: PageServerLoad = async (event) => {
  const demo = import.meta.env.DEV && !import.meta.env.PANEL_HOSTED;
  if (!demo && !import.meta.env.PANEL_HOSTED) error(404, "Panel no disponible.");
  const section = sections.find(([id]) => id === (event.params.section ?? "resumen"));
  if (!section || event.params.section === "resumen") error(404, "Sección desconocida");
  const staff = demo ? null : await requireStaff(event);
  const role = staff?.role ?? null;
  const nameRequest = staff && section[0] !== "configuracion"
    ? Promise.resolve(staff.supabase.rpc("staging_edition_name")).catch(() => null) : null;
  const emergencyReport = section[0] === "emergencias" ? await readEmergencyReport(event, false, staff) : null;
  let live: unknown = null;
  let liveError = false;
  let assignments: unknown = null;
  let manualSettings: unknown = null;
  const people = event.url.searchParams.get("personas") === "2" ? 2 : 1;
  const permissions = { ...panelPermissions(role ?? null), cleanup: null as null | {
    edition: string; registrations: number; groups: number; payments: number;
  } };
  if (staff && liveSections.has(section[0])) {
    const { supabase } = staff;
    if (section[0] === "usuarios" && !permissions.administration) {
      live = [];
    } else if (section[0] === "usuarios") {
      const [users, preview] = await Promise.all([
        panelFunction(supabase, "staging-panel-users").catch(() => null),
        supabase.rpc("registration_cleanup_preview"),
      ]);
      if (!preview.error) permissions.cleanup = preview.data;
      live = users?.ok ? await users.json() : null;
      liveError = !users?.ok;
    } else {
      const needsCatalog = ["registros", "espera", "finanzas"].includes(section[0]);
      const needsNames = section[0] === "finanzas" || section[0] === "resumen";
      const [result, registrations, groups, status, manualStatus] = await Promise.all([
        section[0] === "asignaciones" ? supabase.rpc("staging_assignment_desk") :
        section[0] === "configuracion" ? supabase.rpc("staging_registration_settings") :
        supabase.rpc("staging_panel_snapshot", { view_name: section[0] === "resumen" ? "resumen_presentacion" : section[0] }),
        needsNames ? supabase.rpc("staging_panel_snapshot", { view_name: "registros" }) : null,
        needsNames ? supabase.rpc("staging_panel_snapshot", { view_name: "delegaciones" }) : null,
        needsCatalog ? Promise.resolve(supabase.rpc("staging_panel_assignment_status")).catch(() => null) : null,
        section[0] === "delegaciones" ? facultySettings(supabase) :
        section[0] === "registros" ? manualModes(supabase) : null,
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
      if (section[0] === "configuracion" && live) {
        const config = live as Config;
        config.links = {
          privacy_url: publicDocument(config.delegations.privacy_url),
          rules_url: publicDocument(config.delegations.rules_url),
          faculty_rules_url: publicDocument(config.faculty.rules_url),
          faculty_privacy_url: publicDocument(config.faculty.privacy_url),
        };
      }
      manualSettings = manualStatus;
    }
  }
  const editionName = section[0] === "configuracion" ? (live as Config | null)?.public_name : (await nameRequest)?.data;
  return { permissions, section: section[0], title: section[1], role, demo, live, liveError, assignments, manualSettings, people,
    editionName: demo ? "Our Spark · 2027" : typeof editionName === "string" ? editionName : "SMMUN",
    emergencyReport, operatorId: staff?.operatorId, requestId: crypto.randomUUID() };
};

export const actions: Actions = {
  default: async (event) => {
    if (!import.meta.env.PANEL_HOSTED) error(404);
    const { role, supabase, operatorId } = await requireStaff(event);
    const form = await event.request.formData();
    const operation = form.get("operation");
    if (typeof operation !== "string" || !canOperate(role, operation)) error(403);
    if ((operation === "save_settings" || operation === "tariffs") && (!operatorId || form.get("operatorId") !== operatorId)) {
      return fail(409, { message: "Cambió la cuenta del panel. Recarga la página antes de guardar los cambios." });
    }
    if (operation === "clear_registrations") {
      if (event.params.section !== "usuarios" || !operatorId || form.get("operatorId") !== operatorId) error(403);
      const expected = form.get("preview");
      const confirmation = form.get("confirmation");
      if (typeof expected !== "string" || expected.length > 1024 || typeof confirmation !== "string") error(400);
      let preview;
      try { preview = JSON.parse(expected); } catch { error(400); }
      const result = await supabase.rpc("clear_registrations", { confirmation, expected: preview });
      if (result.error) return fail(409, { message: "No se realizó la limpieza. Comprueba el texto, cierra ambas recepciones y espera a que terminen las operaciones. Actualiza la página antes de reintentar." });
      return { message: "Registros eliminados. Los comprobantes se retirarán automáticamente." };
    }
    if (operation === "save_settings") {
      const setting = form.get("setting");
      const expected = form.get("expected");
      if (event.params.section !== "configuracion" || typeof setting !== "string" || typeof expected !== "string") error(400);
      const input: Record<string, string | string[]> = {};
      for (const [key, value] of form) {
        if (["setting", "expected", "operation", "operatorId", "receipt_extensions"].includes(key)) continue;
        if (typeof value !== "string") error(400);
        input[key] = value.trim().replace(/\r\n?/g, "\n");
      }
      if (setting === "receipts") {
        const extensions = form.getAll("receipt_extensions").map(String);
        if (!extensions.length) return fail(400, { message: "Selecciona al menos un formato de comprobante." });
        const mb = String(input.receipt_mb);
        if (!/^\d+(?:\.\d{1,6})?$/.test(mb)) return fail(400, { message: "Escribe el tamaño en MB con hasta seis decimales." });
        input.max_receipt_bytes = String(Math.round(Number(mb) * 1_000_000));
        delete input.receipt_mb;
        input.receipt_extensions = extensions;
      }
      if (setting === "documents" || setting === "faculty_documents") {
        for (const key of ["rules_url", "privacy_url"]) {
          const path = input[key];
          if (typeof path === "string" && path && (!path.startsWith("https://") || !publicDocument(path))) {
            return fail(400, { message: "Revisa los enlaces. Usa enlaces HTTPS completos." });
          }
        }
      }
      if (setting === "ages" && input.max_age && Number(input.max_age) < Number(input.min_age)) {
        return fail(400, { message: "La edad máxima debe ser igual o mayor que la mínima." });
      }
      const { error: dbError } = await supabase.rpc("staging_save_settings", { setting, input, expected });
      if (dbError?.message === "stale_settings") return fail(409, { message: staleSettings });
      if (dbError?.message === "incomplete_delegation_settings" || dbError?.message.includes("production_open_requires_complete_settings")) {
        return fail(400, { message: "Revisa las tarifas, instrucciones, correo de Finanzas y versión del consentimiento antes de abrir delegaciones." });
      }
      if (dbError?.message === "rules_version_required") {
        return fail(400, { message: "Para cambiar el enlace del reglamento, escribe una nueva versión y guarda ambos cambios juntos." });
      }
      if (dbError?.message === "rules_version_reused") {
        return fail(400, { message: "Esta versión del reglamento ya se usó en esta edición. Escribe una versión nueva." });
      }
      if (dbError?.message === "faculty_consent_required") return fail(400, { message: missingFacultyConsent });
      if (dbError?.message.includes("faculty_open_settings")) {
        return fail(400, { message: "Para abrir Faculty se necesitan tarifa e instrucciones de pago." });
      }
      if (dbError) return fail(400, { message: "No se guardaron los cambios. Revisa los valores de la configuración." });
      return { message: auditLabel("settings_" + setting) + " · Guardado" };
    }
    if (operation === "manual_settings") {
      if (form.get("operatorId") !== operatorId) return fail(409, { accountChanged: true, message: "Cambió la cuenta del panel." });
      if (event.params.section === "delegaciones") return { manualSettings: await facultySettings(supabase) };
      if (event.params.section === "registros") return { manualSettings: await manualModes(supabase) };
      error(400);
    }
    if ((operation === "faculty_resend" || operation === "faculty_overview" || operation === "faculty_copy")
        && event.params.section === "finanzas") {
      const payment = form.has("payment");
      const reference = form.get(payment ? "payment" : "folio");
      const requestId = form.get("requestId");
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
    if (operation === "delete_registration") {
      if (!uuid.test(subject) || form.get("confirmation") !== subject) {
        return fail(400, { message: "El folio de confirmación no coincide." });
      }
      input.confirmation = subject;
    }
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
          if (data.error === "closed") {
            return fail(409, { rejected: true, manualSettings: await facultySettings(supabase),
              message: "El alta de Faculty no está disponible. Revisa los requisitos actualizados." });
          }
          if (data.error === "invalid_receipt" || data.error === "review_changed") {
            return fail(409, {
              rejected: true, manualSettings: await facultySettings(supabase),
              message: data.error === "invalid_receipt"
                ? "Revisa el formato y el tamaño del comprobante de esta edición."
                : "Revisa el aviso de privacidad, el importe y los datos de pago antes de volver a adjuntar el comprobante.",
            });
          }
          const messages: Record<string, string> = {
            invalid_contact: "Comprueba el correo, el teléfono (7 a 15 dígitos) y los datos del responsable.",
            invalid_roster: "Incluye al menos un integrante, con un máximo de 254 caracteres por nombre.",
          };
          return fail(400, { rejected: true, message: messages[data.error] ?? "No se recibió el alta. Revisa los datos antes de volver a enviarla." });
        }
        if (data.error === "ineligible") {
          const participant = data.index === 0 || data.index === 1 ? " del participante " + (data.index + 1) : "";
          return fail(422, {
            rejected: true, manualSettings: await manualModes(supabase),
            message: "Revisa la fecha de nacimiento" + participant + " y la edad requerida al inicio del evento.",
          });
        }
        if (["review_changed", "closed", "preferences_changed", "invalid_receipt"].includes(data.error)) {
          return fail(409, {
            rejected: true, manualSettings: await manualModes(supabase),
            message: data.error === "invalid_receipt"
              ? "Revisa el formato y el tamaño del comprobante antes de confirmar de nuevo."
              : "Revisa el aviso de privacidad, el reglamento, la modalidad y las preferencias. Si cambió el pago, vuelve a adjuntar el comprobante correspondiente.",
          });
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
      if (!input.expected) return fail(409, { message: staleSettings });
      for (const key of ["individual", "pair", "faculty"]) {
        const amount = pesosToCents(form.get(key + "_mxn"));
        if (amount === null) return fail(400, { message: "Escribe cada tarifa en pesos, mayor que cero y con hasta dos decimales." });
        tariffs[key] = amount;
      }
    }
    const { error: dbError } = await supabase.rpc("staging_panel_action", {
      operation, subject,
      input: { ...input, ...tariffs },
    });
    if (dbError?.message === "stale_settings") return fail(409, { message: staleSettings });
    if (dbError?.message === "mail_sending") return fail(409, { message: "Hay un correo en envío. Actualiza su estado antes de volver a intentarlo." });
    if (dbError?.message === "stale_assignment") return fail(409, { message: "Otra persona cambió la asignación. Revisa la ficha actualizada antes de continuar." });
    if (operation === "faculty_approve" && dbError?.message === "missing_roster_names") return fail(409, { message: missingRosterNames });
    if (dbError && operation === "reserve") return fail(409, { message: "No se pudo reservar. Comprueba la disponibilidad, el pago y el motivo." });
    if (dbError) return fail(400, { message: "La operación no pudo completarse. Revisa el estado y los datos del registro." });
    return { message: auditLabel(operation) + " · Guardado" + (subject ? " · " + subject : "") };
  },
};
