import assert from "node:assert/strict";
import test from "node:test";
import {
  compatible,
  eligible,
  group,
  occupancy,
  officialMembers,
  paymentFor,
  registrations,
  roster,
  seats,
  seatState,
} from "../src/lib/panel/model.ts";

test("los códigos pagados y los integrantes inscritos tienen conteos independientes", () => {
  assert.equal(roster.length, 20);
  assert.equal(officialMembers.length, 5);
  const pair = registrations.find(
    (r) => r.official && r.members.length === 2 && !r.seat,
  );
  assert.equal(paymentFor(pair).owner, group);
  assert.equal(eligible.filter((r) => r.id === pair.id).length, 1);
});

test("el lote excluye solicitudes sin preferencias, en espera o sin pago aprobado", () => {
  const manual = registrations.find((r) => !r.preferences.length);
  assert.equal(paymentFor(manual).state, "Aprobado");
  assert.ok(!eligible.includes(manual));
  assert.ok(eligible.length > 0);
  for (const r of eligible) {
    assert.equal(paymentFor(r).state, "Aprobado");
    assert.ok(
      r.preferences.length && !r.waiting && !r.seat && r.status !== "Cancelado",
    );
  }
});

test("una plaza física restante admite una persona y excluye una pareja", () => {
  const committee = "Asamblea General";
  assert.equal(occupancy(committee).people, 44);
  const singles = registrations.find((r) => r.members.length === 1 && !r.seat);
  const pair = registrations.find((r) => r.members.length === 2 && !r.seat);
  assert.ok(compatible(singles).some((s) => s.committee === committee));
  assert.ok(compatible(pair).every((s) => s.committee !== committee && s.pair));
});

test("la simulación de una liberación deja intacta la reserva original", () => {
  const reserved = registrations.find((r) => r.seat && !r.confirmed).seat;
  const waiting = registrations.find((r) => r.waiting);
  assert.equal(seatState(reserved), "Reservada");
  assert.ok(!compatible(waiting).some((s) => s.id === reserved));
  assert.ok(compatible(waiting, reserved).some((s) => s.id === reserved));
  assert.equal(seatState(reserved), "Reservada");
  for (const s of seats)
    assert.ok(registrations.filter((r) => r.seat === s.id).length <= 1);
});
