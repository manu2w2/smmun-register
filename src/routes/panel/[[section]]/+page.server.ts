import { PANEL_SUPABASE_URL } from "$app/env/private";
import { error, fail, redirect } from "@sveltejs/kit";
import { officialGroupPayload, manualPayload, stagingFunction } from "../../../lib/server/staging-panel";
import { manualReceiptMaxBytes, manualReceiptSizeError } from "../../../lib/panel/manual-receipt";
import { sections } from "../../../lib/panel/navigation";
import { auditLabel, pesosToCents, withPaymentOwners, withActivityOwners, type OverviewSnapshot, type Config, type Group, type PaymentLists, type Registration } from "../../../lib/panel/staging-presentation";
import { checkStaff, isStagingPanel, requireStaff } from "../../../lib/server/panel-auth";
import type { Actions, PageServerLoad } from "./$types";

const liveSections = new Set(["resumen", "registros", "delegaciones", "finanzas", "asignaciones", "espera", "configuracion", "auditoria", "usuarios", "catalogo"]);

export const load: PageServerLoad = async (event) => {
  const demo = import.meta.env.DEV && !import.meta.env.PANEL_HOSTED;
  if (!demo && !import.meta.env.PANEL_HOSTED) error(404, "Panel no disponible.");
  const role = demo ? null : await requireStaff(event);
  const section = sections.find(([id]) => id === (event.params.section ?? "resumen"));
  if (!section || event.params.section === "resumen") error(404, "Sección desconocida");
  let live: unknown = null;
  let liveError = false;
  let assignments: unknown = null;
  let overview: unknown = null;
  let manualSettings: unknown = null;
  const people = event.url.searchParams.get("personas") === "2" ? 2 : 1;
  if (!demo && role === "Finanzas" && isStagingPanel() && liveSections.has(section[0])) {
    const { supabase } = await checkStaff(event);
    if (section[0] === "usuarios") {
      const users = await stagingFunction(supabase, "staging-panel-users").catch(() => null);
      live = users?.ok ? await users.json() : null;
      liveError = !users?.ok;
    } else {
      const needsCatalog = ["registros", "espera", "asignaciones", "finanzas"].includes(section[0]);
      const needsNames = section[0] === "finanzas" || section[0] === "resumen";
      const [result, registrations, groups, status, summary, manualStatus] = await Promise.all([
        supabase.rpc("staging_panel_snapshot", { view_name: section[0] === "resumen" ? "resumen_presentacion" : section[0] }),
        needsNames ? supabase.rpc("staging_panel_snapshot", { view_name: "registros" }) : null,
        needsNames ? supabase.rpc("staging_panel_snapshot", { view_name: "delegaciones" }) : null,
        needsCatalog ? Promise.resolve(supabase.rpc("staging_panel_assignment_status")).catch(() => null) : null,
        section[0] === "asignaciones" ? supabase.rpc("staging_panel_snapshot", { view_name: "resumen_presentacion" }) : null,
        section[0] === "delegaciones" ? supabase.rpc("staging_panel_snapshot", { view_name: "configuracion" }) :
        section[0] === "registros" ? Promise.all([1, 2].map(async count => {
          const response = await stagingFunction(supabase, "delegation-registration/manual-status?people=" + count).catch(() => null);
          return response?.ok ? response.json() : null;
        })) : null,
      ]);
      live = result.data;
      if (live && needsNames) {
        const records = (registrations?.data ?? []) as Registration[];
        const institutions = (groups?.data ?? []) as Group[];
        live = section[0] === "finanzas"
          ? withPaymentOwners(live as PaymentLists, records, institutions)
          : withActivityOwners(live as OverviewSnapshot, records, institutions);
      }
      assignments = status?.error ? null : status?.data ?? null;
      overview = summary?.data ?? null;
      liveError = Boolean(result.error || (section[0] === "asignaciones" && (!assignments || summary?.error)));
      if (Array.isArray(manualStatus)) {
        if (manualStatus.some(Boolean)) manualSettings = manualStatus;
      } else if (manualStatus?.data) manualSettings = (manualStatus.data as Config).faculty;
    }
  }
  return { section: section[0], title: section[1], role, demo, live, liveError, assignments, overview, manualSettings, people, requestId: crypto.randomUUID() };
};

export const actions: Actions = {
  default: async (event) => {
    if (!import.meta.env.PANEL_HOSTED || !isStagingPanel()) error(404);
    const role = await requireStaff(event);
    if (role !== "Finanzas") error(403);
    const form = await event.request.formData();
    const operation = form.get("operation");
    const subject = form.get("subject") ?? "";
    if (typeof operation !== "string" || typeof subject !== "string") error(400);
    const input = Object.fromEntries(["reason", "representation"].flatMap((field) => {
      const value = form.get(field);
      return typeof value === "string" && value.trim() ? [[field, value.trim()]] : [];
    }));
    const { supabase } = await checkStaff(event);
    if (operation === "manual" || operation === "manual_faculty") {
      const official = operation === "manual_faculty";
      const requestId = form.get("requestId");
      if (typeof requestId !== "string") error(400);
      const payload = new FormData();
      payload.set("payload", JSON.stringify(official ? officialGroupPayload(form) : manualPayload(form)));
      const receipt = form.get("receipt");
      if (official && (!(receipt instanceof File) || !receipt.size)) return fail(400, { message: "Adjunta el comprobante del pago colectivo." });
      if (receipt instanceof File && receipt.size) {
        if (receipt.size > manualReceiptMaxBytes) return fail(400, { message: manualReceiptSizeError });
        payload.set("receipt", receipt);
      }
      const result = await stagingFunction(supabase, official ? "faculty-registration/manual-submit" : "delegation-registration/manual-submit", {
        method: "POST", body: payload, headers: { "Idempotency-Key": requestId },
      }).catch(() => null);
      if (!result?.ok) {
        const data = await result?.json().catch(() => null);
        if (official) {
          const messages: Record<string, string> = {
            invalid_contact: "Comprueba el correo, el teléfono (7 a 15 dígitos) y los datos del responsable.",
            invalid_receipt: "Adjunta un comprobante válido en PDF, JPG, PNG o WebP.",
            invalid_roster: "Incluye al menos un integrante, con un máximo de 254 caracteres por nombre.",
            review_changed: "La tarifa o el aviso de privacidad cambió. Recarga la página antes de continuar.",
            key_conflict: "Este envío ya se utilizó. Recarga y revisa las delegaciones antes de crear otra.",
          };
          return fail(400, { message: messages[data?.error] ?? "No se pudo confirmar el alta. Reintenta sin cambiar los datos para evitar duplicados." });
        }
        return fail(400, { message: "No se recibió el registro manual. Revisa las preferencias, los códigos, el comprobante y los datos obligatorios." +
          (data?.field ? " Campo: " + data.field : "") });
      }
      const data = await result.json();
      if (official) return { message: "Delegación creada con pago en revisión. Folio " + data.folio };
      return { message: "Registro manual recibido. Folio " + data.folio };
    }
    if (operation === "user") {
      const action = form.get("action");
      const result = await stagingFunction(supabase, "staging-panel-users", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ action, alias: form.get("alias"), role: form.get("role"), id: subject }),
      }).catch(() => null);
      if (!result?.ok) return fail(400, { message: "No se pudo guardar la cuenta de staging." });
      const data = await result.json();
      if (action === "recovery") {
        if (typeof data.token !== "string" || !/^[a-f0-9]{56,64}$/i.test(data.token)) {
          return fail(502, { message: "No se pudo generar el enlace privado." });
        }
        return { recovery: "https://smmun-register-git-stage-velocity-buck.vercel.app/activar/#token=" + data.token };
      }
      if (action === "delete") return { message: "Cuenta de prueba eliminada." };
      return { message: "Cuenta guardada.", credentials: data.password ? { email: String(data.email), password: String(data.password) } : undefined };
    }
    if (operation === "batch") {
      const result = await supabase.rpc("staging_panel_batch");
      if (result.error) return fail(400, { message: "No fue posible ejecutar el lote." });
      return { message: `Lote guardado. ${result.data.placed} propuestas de ${result.data.examined} registros revisados.` };
    }
    if (operation === "receipt") {
      const { data: path, error: pathError } = await supabase.rpc("staging_panel_receipt_path", {
        kind: form.get("kind"), folio: subject,
      });
      if (pathError || typeof path !== "string") return fail(404, { message: "El comprobante no está disponible." });
      const result = await supabase.storage.from("delegation-receipts").createSignedUrl(path, 60, { download: true });
      if (result.error) return fail(404, { message: "El comprobante no está disponible." });
      const download = new URL(result.data.signedUrl);
      if (download.origin !== PANEL_SUPABASE_URL) return fail(502, { message: "No se pudo abrir el comprobante." });
      redirect(303, download, { external: [PANEL_SUPABASE_URL] });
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
    const { data, error: dbError } = await supabase.rpc("staging_panel_action", {
      operation, subject,
      input: {
        ...input,
        ...(form.has("open") ? { open: form.get("open") === "true" } : {}),
        ...tariffs,
      },
    });
    if (dbError) return fail(400, { message: "La operación no pudo completarse. Revisa el estado y los datos del registro." });
    return { message: auditLabel(operation) + " · Guardado" + (subject ? " · " + subject : ""),
      codes: data?.codes as { name: string; code: string }[] | undefined };
  },
};
