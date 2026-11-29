import { redirect } from "@sveltejs/kit";

export const prerender = import.meta.env.LOCAL_CATALOG_BUILD;

export function load() {
  if (import.meta.env.PANEL_HOSTED) redirect(303, "/panel/catalogo/");
}
