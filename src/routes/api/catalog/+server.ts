import { error } from "@sveltejs/kit";
import { readStaffCatalog } from "../../../lib/server/panel-auth";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async (event) => {
  if (!import.meta.env.PANEL_HOSTED) error(404);
  const response = await readStaffCatalog(event);
  if (response.status === 401 || response.status === 403) error(403, "Acceso revocado.");
  if (!response.ok) error(503, "El catálogo no está disponible.");
  return new Response(response.body, { headers: { "content-type": "application/json" } });
};
