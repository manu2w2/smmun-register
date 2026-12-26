import postgres from "npm:postgres@3.4.7";
import { submission } from "../_shared/submission.ts";
import { hash, manualOperator } from "../_shared/intake.ts";

const database = Deno.env.get("FACULTY_DATABASE_URL");
const edition = Deno.env.get("FACULTY_EDITION") ?? "";
const origin = Deno.env.get("FACULTY_ORIGIN") ?? "";
const sql = database ? postgres(database, { max: 2, prepare: false, connect_timeout: 10 }) : null;
const headers = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, idempotency-key", "Cache-Control": "no-store", Vary: "Origin" };
const response = (data: unknown, status = 200) => Response.json(data, { status, headers });

Deno.serve(async request => {
  if (!sql || !edition || !origin) return response({ error: "unavailable" }, 503);
  if (request.headers.has("origin") && request.headers.get("origin") !== origin) return response({ error: "origin" }, 403);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  const operation = new URL(request.url).pathname.split("/").filter(Boolean).at(-1);
  try {
    if (request.method === "GET" && operation === "status") {
      const [row] = await sql`select faculty.status(${edition}) as status`;
      return response(row.status);
    }
    if (request.method === "GET" && operation === "fees") {
      const [row] = await sql`select faculty.fees(${edition}) as fees`;
      return response(row.fees);
    }
    const manual = operation === "manual-submission-status" || operation === "manual-submit";
    let operatorId: string | null = null;
    if (manual) {
      const operator = await manualOperator(request);
      if (operator.error) return response({ error: operator.error }, operator.status);
      operatorId = operator.id;
    }
    if (request.method !== "POST" || (!manual && operation !== "submit" && operation !== "submission-status")) {
      return response({ error: "not_found" }, 404);
    }
    const client = request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "local";
    const actor = await hash("faculty/" + edition + "/" + operation + "/" + client);
    const [limit] = await sql`select delegation.rate_limit(${actor}) as allowed`;
    if (!limit.allowed) return response(operation === "submit" || operation === "manual-submit"
      ? { state: "pending" } : { error: "rate_limited" }, 429);
    return await submission(sql, "faculty", edition, operatorId, request,
      operation === "submission-status" || operation === "manual-submission-status", response);
  } catch (error) {
    return error instanceof SyntaxError ? response({ error: "invalid_submission" }, 422)
      : response({ error: "unavailable" }, 503);
  }
});
