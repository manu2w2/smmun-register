import { PANEL_DELEGATION_EDITION } from "$app/env/private";
import { error, redirect, type RequestEvent } from "@sveltejs/kit";
import type { EmergencyRow } from "../panel/emergency-report";
import { checkStaff, isStagingPanel } from "./panel-auth";

export async function readEmergencyReport(event: RequestEvent, download = false): Promise<{
  role: Awaited<ReturnType<typeof checkStaff>>["role"] | null;
  staging: boolean;
  rows: EmergencyRow[] | null;
}> {
  if (import.meta.env.DEV && !import.meta.env.PANEL_HOSTED) {
    const { demoEmergencyRows } = await import("./emergency-report-demo");
    return { role: null, staging: false, rows: demoEmergencyRows };
  }
  if (!import.meta.env.PANEL_HOSTED) error(404);

  const { role, supabase } = await checkStaff(event);
  if (!role) {
    if (download) error(403, "Se requiere acceso al panel.");
    redirect(303, "/acceso/");
  }

  const staging = isStagingPanel();
  const edition = staging ? "staging-2027" : PANEL_DELEGATION_EDITION?.trim();
  if (!edition) return { role, staging, rows: null };

  const { data, error: unavailable } = await supabase.rpc("panel_emergency_report", { target_edition: edition });
  return { role, staging, rows: !unavailable && Array.isArray(data) ? data : null };
}
