import { error, fail } from "@sveltejs/kit";
import { sections } from "../../../lib/panel/navigation";
import { checkStaff, isStagingPanel, requireStaff } from "../../../lib/server/panel-auth";
import type { Actions, PageServerLoad } from "./$types";

const liveSections = new Set(["resumen", "registros", "delegaciones", "finanzas", "asignaciones", "espera", "configuracion", "auditoria"]);

export const load: PageServerLoad = async (event) => {
  const demo = import.meta.env.DEV && !import.meta.env.PANEL_HOSTED;
  if (!demo && !import.meta.env.PANEL_HOSTED) error(404, "Panel no disponible.");
  const role = demo ? null : await requireStaff(event);
  const section = sections.find(([id]) => id === (event.params.section ?? "resumen"));
  if (!section || event.params.section === "resumen") error(404, "Sección desconocida");
  let live: unknown = null;
  let liveError = false;
  if (!demo && role === "Finanzas" && isStagingPanel() && liveSections.has(section[0])) {
    const { supabase } = await checkStaff(event);
    const result = await supabase.rpc("staging_panel_snapshot", { view_name: section[0] });
    live = result.data;
    liveError = Boolean(result.error);
  }
  return { section: section[0], title: section[1], role, demo, live, liveError };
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
    const { data, error: dbError } = await supabase.rpc("staging_panel_action", {
      operation, subject,
      input: {
        ...input,
        ...(form.has("open") ? { open: form.get("open") === "true" } : {}),
        ...(operation === "tariffs" ? {
          individual: Number(form.get("individual")),
          pair: Number(form.get("pair")),
          faculty: Number(form.get("faculty")),
        } : {}),
      },
    });
    if (dbError) return fail(400, { message: "La operación no pudo completarse. Revisa el estado y los datos del registro." });
    return { message: "Operación guardada.", codes: data?.codes as { name: string; code: string }[] | undefined };
  },
};
