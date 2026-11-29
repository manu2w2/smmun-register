import { resolve } from "$app/paths";
import type { Section } from "./navigation";
export function panelLink(
  section: Section,
  filters: Record<string, string> = {},
) {
  const route = resolve("/panel/[[section]]", {
    section: section === "resumen" ? undefined : section,
  });
  const query = new URLSearchParams(filters).toString();
  return route.replace(/\/?$/, "/") + (query ? "?" + query : "");
}
