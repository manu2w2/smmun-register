import test from "node:test";
import assert from "node:assert/strict";

test("Administración de cuentas del panel con Auth simulado", async t => {
  const actor = { id: crypto.randomUUID(), app_metadata: { panel_role: "technology" } };
  const user = { id: crypto.randomUUID(), email: "demo@example.com", app_metadata: { staging_managed: true, panel_role: "technology" } };
  const calls = [];
  const token = "a".repeat(64);
  let handler;
  globalThis.Deno = {
    env: { get: name => name === "SUPABASE_URL" ? "https://thospiqlsgtsxzkbpkux.supabase.co" : "test" },
    serve: callback => handler = callback,
  };
  t.after(() => { delete globalThis.Deno; });
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const path = new URL(url).pathname;
    if (path === "/auth/v1/user") return Response.json(actor);
    calls.push([path, options.method]);
    if (path === "/auth/v1/admin/generate_link") {
      assert.deepEqual(JSON.parse(options.body), { type: "recovery", email: user.email });
      return Response.json({ ...user, hashed_token: token, email_otp: "omitido" });
    }
    assert.equal(path, "/auth/v1/admin/users/" + user.id);
    return Response.json(user);
  });
  await import("../supabase/functions/staging-panel-users/index.ts");
  const request = (action, id = user.id) => handler(new Request("https://example.invalid/", {
    method: "POST", headers: { authorization: "Bearer test" }, body: JSON.stringify({ action, id }),
  }));
  assert.equal((await request("delete", actor.id.toUpperCase())).status, 400);
  assert.equal((await request("recovery", actor.id)).status, 400);
  assert.equal(calls.length, 0);
  user.app_metadata.staging_managed = false;
  assert.equal((await request("delete")).status, 404);
  assert.equal((await request("recovery")).status, 404);
  user.app_metadata.staging_managed = true;
  assert.equal((await request("delete")).status, 409);
  assert.ok(calls.every(([, method]) => method === "GET"));
  const result = await request("recovery");
  assert.equal(result.headers.get("cache-control"), "no-store");
  assert.deepEqual(await result.json(), { token });
  user.banned_until = "2126-01-01T00:00:00Z";
  assert.equal((await request("recovery")).status, 409);
  assert.equal((await request("delete")).status, 200);
  assert.equal(calls.at(-1)[1], "DELETE");
  actor.app_metadata.panel_role = "secretary_general";
  assert.equal((await request("recovery")).status, 409);
  for (const role of ["finance", "consultants", "unknown"]) {
    actor.app_metadata.panel_role = role;
    assert.equal((await request("delete")).status, 403);
    assert.equal((await request("recovery")).status, 403);
  }
});
