import { error, redirect, type RequestEvent } from "@sveltejs/kit";
import type { EmergencyRow } from "../panel/emergency-report";
import { checkStaff, panelEdition } from "./panel-auth";

export async function readEmergencyReport(event: RequestEvent, download = false): Promise<{
  role: Awaited<ReturnType<typeof checkStaff>>["role"] | null;
  rows: EmergencyRow[] | null;
}> {
  if (import.meta.env.DEV && !import.meta.env.PANEL_HOSTED) {
    const { demoEmergencyRows } = await import("./emergency-report-demo");
    return { role: null, rows: demoEmergencyRows };
  }
  if (!import.meta.env.PANEL_HOSTED) error(404);

  const { role, supabase } = await checkStaff(event);
  if (!role) {
    if (download) error(403, "Se requiere acceso al panel.");
    redirect(303, "/acceso/");
  }

  const edition = panelEdition();

  const { data, error: unavailable } = await supabase.rpc("panel_emergency_report", { target_edition: edition });
  return { role, rows: !unavailable && Array.isArray(data) ? data : null };
}
