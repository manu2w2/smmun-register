const origin = "https://thospiqlsgtsxzkbpkux.supabase.co";
const roles = new Set(["technology", "secretary_general", "finance", "consultants"]);
const response = (data: unknown, status = 200) => Response.json(data, {
  status, headers: { "Cache-Control": "no-store" },
});

type Staff = {
  id: string;
  email?: string;
  banned_until?: string;
  is_anonymous?: boolean;
  app_metadata?: { panel_role?: string; staging_operator?: boolean; staging_managed?: boolean };
};

Deno.serve(async request => {
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (Deno.env.get("SUPABASE_URL") !== origin || !service) return response({ error: "unavailable" }, 503);
  const authorization = request.headers.get("authorization") ?? "";
  if (!/^Bearer \S+$/.test(authorization)) return response({ error: "unauthorized" }, 401);
  try {
    const auth = await fetch(origin + "/auth/v1/user", {
      headers: { apikey: service, authorization }, signal: AbortSignal.timeout(8000),
    });
    const actor: Staff | null = auth.ok ? await auth.json() : null;
    if (!actor || actor.is_anonymous || actor.app_metadata?.panel_role !== "finance" ||
        actor.app_metadata.staging_operator !== true ||
        (actor.banned_until && Date.parse(actor.banned_until) > Date.now())) {
      return response({ error: "unauthorized" }, 403);
    }

    const admin = (path: string, method = "GET", body?: object) => fetch(origin + "/auth/v1/admin/users" + path, {
      method, headers: { apikey: service, authorization: "Bearer " + service, "content-type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(8000),
    });
    if (request.method === "GET") {
      const result = await admin("?page=1&per_page=100");
      if (!result.ok) return response({ error: "unavailable" }, 503);
      const { users }: { users: Staff[] } = await result.json();
      return response(users.filter(user => user.id === actor.id || user.app_metadata?.staging_managed).map(user => ({
        id: user.id, email: user.email, role: user.app_metadata?.panel_role,
        self: user.id === actor.id, suspended: Boolean(user.banned_until && Date.parse(user.banned_until) > Date.now()),
      })));
    }
    if (request.method !== "POST") return response({ error: "method" }, 405);
    const body = await request.text();
    if (body.length > 4096) return response({ error: "invalid" }, 400);
    const { action, alias, role, id } = JSON.parse(body);
    if (action === "create") {
      if (typeof alias !== "string" || !/^[a-z][a-z0-9-]{2,31}$/.test(alias) || !roles.has(role)) {
        return response({ error: "invalid" }, 400);
      }
      const email = alias + "@example.com";
      const password = "Smmun!" + crypto.randomUUID().replaceAll("-", "");
      const result = await admin("", "POST", {
        email, password, email_confirm: true,
        app_metadata: { panel_role: role, staging_operator: role === "finance", staging_managed: true },
      });
      return result.ok ? response({ email, password }) : response({ error: "create_failed" }, 409);
    }
    if (!["suspend", "restore"].includes(action) || typeof id !== "string" || id === actor.id ||
        !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id)) {
      return response({ error: "invalid" }, 400);
    }
    const target = await admin("/" + id);
    const user: Staff | null = target.ok ? await target.json() : null;
    if (!user?.app_metadata?.staging_managed) return response({ error: "not_found" }, 404);
    const result = await admin("/" + id, "PUT", {
      ban_duration: action === "suspend" ? "876000h" : "none",
      app_metadata: { ...user.app_metadata, staging_operator: action === "restore" && user.app_metadata.panel_role === "finance" },
    });
    return result.ok ? response({ saved: true }) : response({ error: "unavailable" }, 503);
  } catch {
    return response({ error: "unavailable" }, 503);
  }
});
