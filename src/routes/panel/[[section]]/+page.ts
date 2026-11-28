import { error } from "@sveltejs/kit";
import { sections } from "../../../lib/panel/model";
import type { EntryGenerator, PageLoad } from "./$types";

export const entries: EntryGenerator = () =>
  sections.map(([section]) => (section === "resumen" ? {} : { section }));
export const load: PageLoad = ({ params }) => {
  const section = sections.find(([id]) => id === (params.section || "resumen"));
  if (!section || params.section === "resumen")
    error(404, "Sección desconocida");
  return { section: section[0], title: section[1] };
};
