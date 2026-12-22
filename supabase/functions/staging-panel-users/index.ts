const administrators = new Set(["technology", "secretary_general"]);
const roles = new Set(["technology", "secretary_general", "finance", "consultants"]);
const response = (data: unknown, status = 200) => Response.json(data, {
  status, headers: { "Cache-Control": "no-store" },
});

type Staff = {
  id: string;
  email?: string;
  banned_until?: string;
  is_anonymous?: boolean;
  app_metadata?: { panel_role?: string; staging_operator?: boolean; panel_managed?: boolean; staging_managed?: boolean };
};

const managed = (user: Staff) => user.app_metadata?.panel_managed === true || user.app_metadata?.staging_managed === true;
const suspended = (user: Staff) => Boolean(user.banned_until && Date.parse(user.banned_until) > Date.now());
const panelAccount = (user: Staff) => !user.is_anonymous && !!user.email && roles.has(user.app_metadata?.panel_role ?? "");

Deno.serve(async request => {
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const origin = Deno.env.get("SUPABASE_URL");
  if (!origin || !service) return response({ error: "unavailable" }, 503);
  const authorization = request.headers.get("authorization") ?? "";
  if (!/^Bearer \S+$/.test(authorization)) return response({ error: "unauthorized" }, 401);
  try {
    const auth = await fetch(origin + "/auth/v1/user", {
      headers: { apikey: service, authorization }, signal: AbortSignal.timeout(8000),
    });
    const actor: Staff | null = auth.ok ? await auth.json() : null;
    if (!actor || actor.is_anonymous || !administrators.has(actor.app_metadata?.panel_role ?? "") ||
        suspended(actor)) {
      return response({ error: "unauthorized" }, 403);
    }

    const recoveryIds = (Deno.env.get("PANEL_RECOVERY_USER_IDS") ?? "").split(",").map(id => id.trim().toLowerCase());
    const canRecover = recoveryIds.length <= 2 && recoveryIds.includes(actor.id);
    const admin = (path: string, method = "GET", body?: object) => fetch(origin + "/auth/v1/admin" + path, {
      method, headers: { apikey: service, authorization: "Bearer " + service, "content-type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(8000),
    });
    if (request.method === "GET") {
      const result = await admin("/users?page=1&per_page=100");
      if (!result.ok) return response({ error: "unavailable" }, 503);
      const { users }: { users: Staff[] } = await result.json();
      return response(users.filter(user => user.id === actor.id || managed(user) || (canRecover && panelAccount(user))).map(user => ({
        id: user.id, email: user.email, role: user.app_metadata?.panel_role,
        self: user.id === actor.id, suspended: suspended(user),
        canRecover: canRecover && panelAccount(user) && !suspended(user),
        canManage: user.id !== actor.id && managed(user),
      })));
    }
    if (request.method !== "POST") return response({ error: "method" }, 405);
    const body = await request.text();
    if (body.length > 4096) return response({ error: "invalid" }, 400);
    const { action, alias, role, id } = JSON.parse(body);
    if (action === "create") {
      if (typeof alias !== "string" || alias.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(alias) || !roles.has(role)) {
        return response({ error: "invalid" }, 400);
      }
      const email = alias.trim().toLowerCase();
      const password = "Smmun!" + crypto.randomUUID().replaceAll("-", "");
      const result = await admin("/users", "POST", {
        email, password, email_confirm: true,
        app_metadata: { panel_role: role, panel_managed: true },
      });
      return result.ok ? response({ email, password }) : response({ error: "create_failed" }, 409);
    }
    if (action === "recovery" && !canRecover) return response({ error: "unauthorized" }, 403);
    if (!["suspend", "restore", "delete", "recovery"].includes(action) || typeof id !== "string" ||
        (action !== "recovery" && id.toLowerCase() === actor.id.toLowerCase()) ||
        !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id)) {
      return response({ error: "invalid" }, 400);
    }
    const target = await admin("/users/" + id);
    const user: Staff | null = target.ok ? await target.json() : null;
    if (!user || user.id !== id.toLowerCase() || !roles.has(user.app_metadata?.panel_role ?? "") ||
        (action === "recovery" ? !panelAccount(user) : !managed(user) || user.id === actor.id)) {
      return response({ error: "not_found" }, 404);
    }
    const isSuspended = suspended(user);
    if (action === "delete") {
      if (!isSuspended) return response({ error: "suspend_first" }, 409);
      const deleted = await admin("/users/" + user.id, "DELETE");
      return deleted.ok ? response({ deleted: true }) : response({ error: "delete_failed" }, 409);
    }
    if (action === "recovery") {
      if (isSuspended) {
        return response({ error: "restore_first" }, 409);
      }
      const link = await admin("/generate_link", "POST", { type: "recovery", email: user.email });
      if (!link.ok) return response({ error: "recovery_failed" }, 409);
      const recovery = await link.json();
      if (recovery.id !== user.id || typeof recovery.hashed_token !== "string" || !/^[a-f0-9]{56,64}$/i.test(recovery.hashed_token)) {
        return response({ error: "recovery_failed" }, 409);
      }
      return response({ token: recovery.hashed_token });
    }
    const result = await admin("/users/" + id, "PUT", {
      ban_duration: action === "suspend" ? "876000h" : "none",
    });
    return result.ok ? response({ saved: true }) : response({ error: "unavailable" }, 503);
  } catch {
    return response({ error: "unavailable" }, 503);
  }
});
