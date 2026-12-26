import assert from "node:assert/strict";
import test from "node:test";
import { validateFaculty } from "./validation.ts";
import { message, sendReceipt } from "../delegation-receipts/mail.ts";

const common = { edition: "test", unitAmount: 100, consent: true };
const contact = { firstName: "Ana", lastName: "Prueba", email: "o'connor@example.invalid",
  phone: "9991234567", institution: "Escuela de prueba", position: "Docente" };
const folio = "b4a97d85-e5a2-4d52-8323-930283ff2bc7";

const member = { firstName: "María José", lastName: "de la Cruz Pérez" };

test("conserva los nombres compuestos y exige consentimiento en ambos trámites", () => {
  for (const data of [{ kind: "initial", contact }, { kind: "expansion", folio }]) {
    const submission = { ...common, ...data, roster: [{ ...member, lastName: member.lastName + " " }] };
    assert.deepEqual(validateFaculty(submission).data.roster, [member]);
    for (const roster of [[], ["Nombre"], [{}], [{ ...member, lastName: " " }]]) {
      assert.equal(validateFaculty({ ...submission, roster }).error, "invalid_roster");
    }
    for (const consent of [false, undefined, "true"]) {
      assert.equal(validateFaculty({ ...submission, consent }).error, "invalid_submission");
    }
  }
  assert.equal(validateFaculty({ ...common, kind: "expansion", roster: [member], folio: "inventado" }).error, "invalid_folio");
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

test("el panel solo admite altas manuales con consentimiento", () => {
  const data = { ...common, kind: "initial", contact, roster: [member], manual: true };
  assert.equal(validateFaculty(data, true).data.roster.length, 1);
  assert.equal(validateFaculty({ ...data, roster: [] }, true).error, "invalid_roster");
  assert.ok(validateFaculty({ ...data, kind: "expansion", folio }, true).error);
  assert.ok(validateFaculty({ ...data, consent: false }, true).error);
});
