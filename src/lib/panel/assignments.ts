import type { Registration, AssignmentStatus, Committee } from "./staging-presentation";

export type Seat = { id: string; name: string; committee: string; pair: boolean; available: boolean };
type Event = { folio: string; at: string; seat: string };
export type Desk = {
  rows: Registration[];
  options: Seat[];
  runs: AssignmentStatus["runs"];
  changes: (Event & { action: string; previous?: string | null; reason?: string })[];
  mail: (Event & { recipient: string; state: string })[];
};
export type Operation = "batch" | "reserve" | "confirm";
export type Simulation = (op: Operation, row?: Registration, destination?: string, reason?: string) => void;

export function canBatch(row: Registration) {
  return row.status === "approved" && !row.cancelled && !row.representation && row.preferences.length > 0;
}

export function catalog(data: Desk) {
  const seats = new Map(data.options.map(o => [o.id, o]));
  const owners = new Map(data.rows.filter(r => r.representation).map(r => [r.representation, r]));
  const groups = new Map<string, Committee>();
  for (const seat of data.options) {
    const owner = owners.get(seat.id);
    if (!seat.available && !owner) continue;
    const key = seat.committee.toLowerCase();
    const group = groups.get(key) ?? { name: seat.committee, total: 0, occupied: 0, reserved: 0, free: 0, people: 0 };
    group.total++;
    group.people += owner?.people.length ?? 0;
    group[!owner ? "free" : owner.confirmed ? "occupied" : "reserved"]++;
    groups.set(key, group);
  }
  function availability(row: Registration, id: string) {
    const seat = seats.get(id);
    const owner = owners.get(id);
    if (owner?.folio === row.folio) return row.confirmed ? "Asignación actual" : "Reserva actual";
    if (owner) return owner.confirmed ? "Ocupada" : "Reservada";
    if (!seat?.available) return "No disponible";
    if (row.people.length > 1 && !seat.pair) return "Solo individual";
    const key = seat.committee.toLowerCase();
    const own = seats.get(row.representation ?? "")?.committee.toLowerCase() === key;
    return (groups.get(key)?.people ?? 0) + (own ? 0 : row.people.length) > 45 ? "Sin cupo" : "Libre";
  }
  function label(id: string) {
    const seat = seats.get(id);
    return seat ? seat.committee + " · " + seat.name : "Fuera del catálogo";
  }
  function choices(row: Registration) {
    const free = data.options.filter(o => availability(row, o.id) === "Libre");
    if (!row.representation || row.confirmed) return free;
    const order = new Map(row.preferences.flatMap(p => p.ids).map((id, i) => [id, i]));
    return free.sort((a, b) => (order.get(a.id) ?? order.size) - (order.get(b.id) ?? order.size));
  }
  return { seats, groups, availability, label, choices };
}

export const mailStates: Record<string, string> = {
  pending: "En cola", sending: "En envío", accepted: "Aceptado por el proveedor", delivered: "Entregado",
  bounced: "Rebotado", failed: "Fallido", obsolete: "Sustituido", blocked: "Bloqueado", review: "Requiere revisión",
  demo: "Simulado",
};
