import { deserialize } from "$app/forms";
import { panelLink } from "./links";
import { loadCodes, type FinanceCode } from "./finance";
import type { Row } from "./tables";

export const states = {
  pending: "En cola", sending: "Enviando", accepted: "Aceptado por Resend",
  delivered: "Entregado", failed: "Error de envío", bounced: "Rebotado",
  review: "Requiere revisión", blocked: "Bloqueado", obsolete: "Sin vigencia",
};
export type Member = Omit<FinanceCode, "code"> & {
  id: string; current: boolean; registration?: string; recoverable: boolean;
};
export type MailEvent = {
  id: string; kind: "approval" | "resend"; time: string; state: keyof typeof states;
  count: number; actor: string; current: boolean;
};
export type Overview = {
  group: string; name: string; recipient: string; enabled: boolean;
  hold: "pending" | "recent" | null; codes: Member[]; history: MailEvent[];
};

export async function financeAction(operation: string, target: Record<string, string>) {
  const body = new FormData();
  body.set("operation", operation);
  for (const [key, value] of Object.entries(target)) body.set(key, value);
  const response = await fetch(panelLink("finanzas"), {
    method: "POST", body, headers: { accept: "application/json", "x-sveltekit-action": "true" },
    cache: "no-store",
  });
  const result = deserialize(await response.text());
  if (result.type === "success" && result.data) return result.data;
  throw new Error(result.type === "failure" && typeof result.data?.message === "string"
    ? result.data.message : "No se pudo completar la operación. Comprueba tu sesión.");
}

export async function simulatedGroup(rows: Row[], payment: string, times: Record<string, number>): Promise<Overview> {
  const { registrations } = await import("./model");
  const owner = rows[0].record!;
  const codes: Member[] = [];
  const history: MailEvent[] = [];
  function addEvent(id: string, time: number, count: number, current: boolean, kind: MailEvent["kind"]) {
    const age = Date.now() - time;
    history.push({ id, kind, count, time: new Date(time).toISOString(), current,
      actor: kind === "approval" ? "Automático" : "Finanzas · Demo",
      state: age < 2000 ? "pending" : age < 4000 ? "sending" : "delivered" });
  }
  for (const row of rows) {
    const items = await loadCodes(row, true);
    addEvent(row.id, times[row.id] ?? Date.parse("2026-12-12T14:00:00-06:00"), items.length, row.id === payment, "approval");
    for (const item of items) {
      codes.push({ id: item.code!, name: item.name, status: item.status, current: row.id === payment,
        recoverable: true, registration: registrations.find(r => r.members.includes(item.name))?.id });
    }
  }
  for (const [key, time] of Object.entries(times)) {
    if (key.startsWith(owner.folio + "/")) addEvent(key, time, Number(key.split("/")[1]), false, "resend");
  }
  history.sort((a, b) => b.time.localeCompare(a.time));
  return { group: owner.folio, name: owner.name ?? "", recipient: "faculty@example.test", enabled: true, codes, history,
    hold: history.some(event => event.state !== "delivered") ? "pending" : null };
}
