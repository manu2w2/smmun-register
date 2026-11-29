import { error } from "@sveltejs/kit";
import { sections } from "../../../lib/panel/navigation";
import { requireStaff } from "../../../lib/server/panel-auth";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async (event) => {
  const demo = import.meta.env.DEV && !import.meta.env.PANEL_HOSTED;
  if (!demo && !import.meta.env.PANEL_HOSTED) error(404, "Panel no disponible.");
  const role = demo ? null : await requireStaff(event);
  const section = sections.find(([id]) => id === (event.params.section ?? "resumen"));
  if (!section || event.params.section === "resumen") error(404, "Sección desconocida");
  return { section: section[0], title: section[1], role, demo };
};
