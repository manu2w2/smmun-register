import test from "node:test";
import assert from "node:assert/strict";

test("Administración de cuentas del panel con Auth simulado", async t => {
  const actor = { id: crypto.randomUUID(), email: "owner@example.com", app_metadata: { panel_role: "technology" } };
  const second = crypto.randomUUID();
  let ids = "";
  const user = { id: crypto.randomUUID(), email: "demo@example.com", app_metadata: { staging_managed: true, panel_role: "technology" } };
  const calls = [];
  const token = "a".repeat(64);
  let handler;
  globalThis.Deno = {
    env: { get: name => name === "PANEL_RECOVERY_USER_IDS" ? ids : name === "SUPABASE_URL" ? "https://thospiqlsgtsxzkbpkux.supabase.co" : "test" },
    serve: callback => handler = callback,
  };
  t.after(() => { delete globalThis.Deno; });
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const path = new URL(url).pathname;
    if (path === "/auth/v1/user") return Response.json(actor);
    calls.push([path, options.method]);
    if (path === "/auth/v1/admin/users") return Response.json({ users: [actor, user] });
    if (path === "/auth/v1/admin/users/" + actor.id) return Response.json(actor);
    if (path === "/auth/v1/admin/generate_link") {
      const target = JSON.parse(options.body).email === actor.email ? actor : user;
      assert.deepEqual(JSON.parse(options.body), { type: "recovery", email: target.email });
      return Response.json({ ...target, hashed_token: token, email_otp: "omitido" });
    }
    assert.equal(path, "/auth/v1/admin/users/" + user.id);
    return Response.json(user);
  });
  await import("../supabase/functions/staging-panel-users/index.ts");
  const request = (action, id = user.id) => handler(new Request("https://example.invalid/", {
    method: "POST", headers: { authorization: "Bearer test" }, body: JSON.stringify({ action, id }),
  }));
  const list = async () => (await handler(new Request("https://example.invalid/", {
    headers: { authorization: "Bearer test" },
  }))).json();
  assert.equal((await request("recovery", actor.id)).status, 403);
  ids = second;
  assert.equal((await request("recovery")).status, 403);
  ids = [actor.id, second, user.id].join(",");
  assert.equal((await request("recovery")).status, 403);
  assert.equal(calls.length, 0);
  assert.ok((await list()).every(row => !row.canRecover));
  ids = actor.id + ", " + second;
  for (const action of ["delete", "suspend", "restore"]) {
    assert.equal((await request(action, actor.id.toUpperCase())).status, 400);
  }
  assert.deepEqual((await list()).map(row => [row.canRecover, row.canManage]), [[true, false], [true, true]]);
  assert.deepEqual(await (await request("recovery", actor.id)).json(), { token });
  user.app_metadata.staging_managed = false;
  assert.equal((await request("delete")).status, 404);
  assert.equal((await request("recovery")).status, 200);
  user.app_metadata.panel_role = "unknown";
  assert.equal((await request("recovery")).status, 404);
  user.app_metadata.panel_role = "technology";
  user.app_metadata.staging_managed = true;
  calls.length = 0;
  assert.equal((await request("delete")).status, 409);
  assert.ok(calls.every(([, method]) => method === "GET"));
  const result = await request("recovery");
  assert.equal(result.headers.get("cache-control"), "no-store");
  assert.deepEqual(await result.json(), { token });
  user.banned_until = "2126-01-01T00:00:00Z";
  assert.equal((await list())[1].canRecover, false);
  assert.equal((await request("recovery")).status, 409);
  assert.equal((await request("delete")).status, 200);
  assert.equal(calls.at(-1)[1], "DELETE");
  actor.app_metadata.panel_role = "secretary_general";
  actor.id = second;
  assert.equal((await request("recovery", actor.id)).status, 200);
  assert.equal((await request("recovery")).status, 409);
  for (const role of ["finance", "consultants", "unknown"]) {
    actor.app_metadata.panel_role = role;
    assert.equal((await request("delete")).status, 403);
    assert.equal((await request("recovery")).status, 403);
  }
});
