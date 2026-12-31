import { registrations, paymentFor, seats } from "./model";
import { demoStates } from "./demo-payments.svelte";
import { catalog, canBatch, type Desk, type Simulation } from "./assignments";
import type { Registration } from "./staging-presentation";

const history = $state<Pick<Desk, "changes" | "mail" | "runs">>({ changes: [], mail: [], runs: [] });
const placements = $state<Record<string, Partial<Registration>>>({});
export function demoDesk(): Desk {
  const rows = registrations.map(r => {
    const payment = paymentFor(r);
    const status = payment && (demoStates[payment.id] ?? payment.state);
    const preferences: Registration["preferences"] = [];
    for (const id of r.preferences) {
      const committee = id.split(" · ")[0];
      const group = preferences.find(p => p.committee === committee);
      if (group) group.ids.push(id);
      else preferences.push({ committee, ids: [id] });
    }
    return {
      folio: r.id, received: r.date, responsible: 0, people: r.members, official: r.official,
      status: !status ? null : status === "Aprobado" ? "approved" : status === "Reembolsado" ? "refunded" : "in_review",
      waitlisted: !!r.waiting, checked: !!r.waiting, cancelled: r.status === "Cancelado", preferences,
      representation: r.seat ?? null, confirmed: !!r.confirmed, ...placements[r.id],
    };
  });
  return { ...history, rows, options: seats.map(s => ({ ...s, available: true })) };
}

// The preview picks the first compatible choice. Staging uses the database batch optimizer.
export const simulate: Simulation = (op, row, destination, reason) => {
  const data = demoDesk();
  const at = new Date().toISOString();
  if (op === "batch") {
    const missed: string[] = [];
    const candidates = data.rows.filter(canBatch);
    const ranks = Array<number>(Math.max(3, ...candidates.map(r => r.preferences.length))).fill(0);
    for (const r of candidates) {
      const { availability } = catalog(data);
      const seat = r.preferences.flatMap(p => p.ids).find(id => availability(r, id) === "Libre");
      if (seat) ranks[r.preferences.findIndex(p => p.ids.includes(seat))]++;
      else missed.push(r.folio);
      r.representation = seat ?? null;
      placements[r.folio] = { checked: true, representation: r.representation };
    }
    history.runs.unshift({ id: history.runs.length + 1, ran_at: at, ranks, missed,
      examined: candidates.length, placed: candidates.length - missed.length });
    return;
  }
  if (!row) return;
  const folio = row.folio;
  if (op === "cancel_assignment") {
    if (!row.representation) throw Error("Sin asignación.");
    placements[folio] = { representation: row.representation, confirmed: false, checked: true };
    history.changes.unshift({ folio, at, action: op, seat: row.representation });
    return;
  }
  const seat = op === "confirm" ? row.representation : destination;
  if (!seat || (op === "reserve" && catalog(data).availability(row, seat) !== "Libre")) throw Error("Plaza no disponible.");
  const confirmed = op === "confirm" || !!row.confirmed;
  placements[folio] = { representation: seat, confirmed, checked: true };
  history.changes.unshift({ folio, at, action: op, seat, reason, previous: row.representation });
  if (confirmed) row.people.forEach((_, i) => history.mail.unshift({
    folio, at, seat, recipient: folio.toLowerCase() + "-" + (i + 1) + "@example.test", state: "demo",
  }));
};
