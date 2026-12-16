import { error } from "@sveltejs/kit";
import { filterEmergencyRows } from "../../../../lib/panel/emergency-report";
import { readEmergencyReport } from "../../../../lib/server/emergency-report";
import { emergencyWorkbook } from "../../../../lib/server/emergency-workbook";
import type { RequestHandler } from "./$types";

export const prerender = false;

export const GET: RequestHandler = async (event) => {
  const { rows } = await readEmergencyReport(event, true);
  if (rows === null) error(503, "No se pudo consultar el reporte de emergencias.");
  const params = event.url.searchParams;
  const visible = filterEmergencyRows(rows, params.get("comite") ?? "", params.get("delegacion") ?? "");
  const workbook = await emergencyWorkbook(visible);
  return new Response(new Uint8Array(workbook), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": 'attachment; filename="smmun-emergencias.xlsx"',
      "x-content-type-options": "nosniff",
    },
  });
};
