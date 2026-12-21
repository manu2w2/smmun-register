import assert from "node:assert/strict";
import test from "node:test";
import { validateFaculty } from "./validation.ts";
import { message, sendReceipt } from "../delegation-receipts/mail.ts";

const common = { edition: "test", unitAmount: 100, privacy: true, privacyVersion: "v1" };
const contact = { firstName: "Ana", lastName: "Prueba", email: "ana@example.invalid",
  phone: "9991234567", institution: "Escuela de prueba", position: "Docente" };
const folio = "b4a97d85-e5a2-4d52-8323-930283ff2bc7";

test("requiere cuatro integrantes en el alta y uno en la ampliación", () => {
  const initial = { ...common, kind: "initial", contact, roster: ["Uno", "Dos", "Tres"] };
  const expansion = { ...common, kind: "expansion", folio, roster: [] };
  assert.equal(validateFaculty(initial).error, "invalid_roster");
  assert.equal(validateFaculty({ ...initial, roster: [...initial.roster, "Cuatro"] }).data.contact.email, contact.email);
  assert.equal(validateFaculty(expansion).error, "invalid_roster");
  assert.equal(validateFaculty({ ...expansion, roster: ["Uno"], folio: "inventado" }).error, "invalid_folio");
  assert.equal(validateFaculty({ ...expansion, roster: [" Uno "] }).data.roster[0], "Uno");
});

test("los acuses comparten folio y usan una clave de correo por operación", async () => {
  const initial = message({ kind: "faculty", id: "alta", folio, recipient: contact.email, people: 4, operation: "initial" });
  const expansion = message({ kind: "faculty", id: "ampliacion", folio, recipient: contact.email, people: 1, operation: "expansion" });
  assert.match(initial.text, new RegExp(folio));
  assert.match(expansion.text, new RegExp(folio));
  assert.notEqual(initial.key, expansion.key);
  const keys = [];
  const send = async (_, options) => {
    keys.push(options.headers["Idempotency-Key"]);
    return Response.json({ id: "ok" }, { status: keys.length === 1 ? 503 : 200 });
  };
  const config = { sender: "test@example.invalid", apiKey: "test", mode: "test", list: contact.email };
  const job = { kind: "faculty", id: "ampliacion", folio, recipient: contact.email, people: 1, operation: "expansion" };
  assert.equal((await sendReceipt(job, config, send)).state, "pending");
  assert.equal((await sendReceipt(job, config, send)).state, "accepted");
  assert.deepEqual(keys, [expansion.key, expansion.key]);
});

test("el mínimo de un integrante solo se habilita para altas manuales", () => {
  const data = { ...common, kind: "initial", contact, roster: ["Uno"], manual: true };
  assert.equal(validateFaculty(data).error, "invalid_roster");
  assert.equal(validateFaculty(data, true).data.roster.length, 1);
  assert.equal(validateFaculty({ ...data, roster: [] }, true).error, "invalid_roster");
  assert.ok(validateFaculty({ ...data, kind: "expansion", folio }, true).error);
  assert.ok(validateFaculty({ ...data, privacy: false }, true).error);
});
