import { error } from "@sveltejs/kit";
import { checkStaff, isStagingPanel } from "../../../lib/server/panel-auth";
import type { RequestHandler } from "./$types";

export const prerender = false;

const formats = new Map([
  ["application/pdf", "pdf"], ["image/png", "png"], ["image/jpeg", "jpg"], ["image/webp", "webp"],
]);

export const GET: RequestHandler = async (event) => {
  if (!import.meta.env.PANEL_HOSTED || !isStagingPanel()) error(404);
  const { role, supabase } = await checkStaff(event);
  if (role !== "Finanzas") error(403);
  const params = event.url.searchParams;
  const { data: path, error: unavailable } = await supabase.rpc("staging_panel_receipt_path", {
    kind: params.get("kind"), folio: params.get("folio"),
  });
  if (unavailable || typeof path !== "string") error(404, "Comprobante no disponible.");

  // Revalidate Storage permissions on each request. Never expose the object path or a bearer URL.
  const { data: file } = await supabase.storage.from("delegation-receipts").download(path);
  if (!file) error(404, "No se pudo abrir el comprobante.");
  const type = file.type.split(";")[0].toLowerCase();
  const extension = formats.get(type);
  const download = params.get("download") === "1";
  if (!extension && !download) error(415, "Descarga el comprobante para ver este formato.");
  return new Response(file.stream(), {
    headers: {
      "content-type": extension ? type : "application/octet-stream",
      "content-disposition": (download ? "attachment" : "inline") + "; filename=comprobante." + (extension ?? "bin"),
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; frame-ancestors 'self'",
      "cross-origin-resource-policy": "same-origin",
    },
  });
};
