import assert from "node:assert/strict";
import test from "node:test";
import { message, sendReceipt } from "./mail.ts";

const job = { id: "test", folio: "folio", recipient: "uno@example.test", kind: "registration" };
const config = { mode: "test", list: " DOS@example.test, uno@example.test", apiKey: "test", sender: "test@example.test" };

test("la lista se aplica por dirección, incluso para reenvíos y reintentos", async () => {
  let calls = 0;
  const send = async () => { calls++; return Response.json({ id: "ok" }); };
  for (const recipient of ["otro@example.test", "uno@example.test,otro@example.test", "", "uno@example.test\nCC:otro@example.test"]) {
    assert.equal((await sendReceipt({ ...job, kind: "resend", recipient, attempt: 3 }, config, send)).state, "blocked");
  }
  await sendReceipt(job, { ...config, list: "" }, send);
  await sendReceipt(job, { ...config, mode: "" }, send);
  assert.equal(calls, 0);
  await sendReceipt(job, config, send);
  assert.equal(calls, 1);
});

test("lista de espera, asignaciones y códigos legibles sin cargar imágenes", () => {
  assert.match(message({ ...job, waitlisted: true }).text, /lista de espera/);
  const assignment = { ...job, kind: "assignment", committee: "A & B", representation: "<México>" };
  assert.match(message(assignment).subject, /confirmada/);
  assert.match(message({ ...assignment, correction: true }).subject, /Actualización/);
  assert.match(message(assignment).html, /A &amp; B/);
  for (const kind of ["approval", "resend"]) {
    const mail = message({ ...job, kind, codes: [{ name: "<img>", code: "CODIGO" }] });
    assert.match(mail.html, /&lt;img&gt;/);
    assert.match(mail.text, /<img>: CODIGO/);
    assert.ok(!mail.subject.includes("CODIGO"));
  }
});

test("timeouts, cuota, rechazos y respuestas ambiguas", async () => {
  for (const [status, expected] of [[429,"pending"],[503,"pending"],[422,"failed"],[409,"review"],[200,"review"]]) {
    const result = await sendReceipt(job, config, async () => new Response(null, { status }));
    assert.equal(result.state, expected);
  }
  assert.equal((await sendReceipt(job, config, async () => { throw Error(); })).state, "pending");
});
