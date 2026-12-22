import { Webhook } from "npm:standardwebhooks@1.4.2";
import { type Job, sendReceipt } from "./mail.ts";
import postgres from "npm:postgres@3.4.7";

const env = (name: string) => Deno.env.get(name) ?? "";
const database = env("DELEGATION_WORKER_DATABASE_URL");
const secret = env("DELEGATION_WORKER_SECRET");
const resendKey = env("RESEND_API_KEY");
const sender = env("DELEGATION_RECEIPT_FROM");
const storageKey = env("SUPABASE_SERVICE_ROLE_KEY");
const project = env("SUPABASE_URL");
const mode = env("DELEGATION_RECEIPT_MODE");
const cleanupOnly = mode === "cleanup";
const storage = project + "/storage/v1/object/delegation-receipts";
const sql = postgres(database, { max: 1, prepare: false, connect_timeout: 10 });

async function cleanupReceipts() {
  const orphaned = await sql`select path from delegation.orphaned_receipts()`;
  if (!orphaned.length) return 0;
  const removed = await fetch(storage, {
    method: "DELETE", signal: AbortSignal.timeout(15000),
    headers: { Authorization: "Bearer " + storageKey, apikey: storageKey, "Content-Type": "application/json" },
    body: JSON.stringify({ prefixes: orphaned.map(row => row.path) }),
  });
  if (!removed.ok) throw new Error("receipt_cleanup_failed");
  return orphaned.length;
}


const staging = project === "https://thospiqlsgtsxzkbpkux.supabase.co";
const edition = env("DELEGATION_EDITION");
const list = env("MAIL_TEST_RECIPIENTS");
const webhookSecret = env("RESEND_WEBHOOK_SECRET");

async function delivery(request: Request) {
  if (!webhookSecret || !database || staging) return new Response(null, { status: 403 });
  let event;
  try {
    event = new Webhook(webhookSecret).verify(await request.text(), {
      "webhook-id": request.headers.get("svix-id") ?? "",
      "webhook-timestamp": request.headers.get("svix-timestamp") ?? "",
      "webhook-signature": request.headers.get("svix-signature") ?? "",
    }) as { type: string; data: { email_id: string } };
  } catch {
    return new Response(null, { status: 400 });
  }
  const outcome = new Map([["email.delivered", "delivered"], ["email.bounced", "bounced"], ["email.failed", "failed"]]).get(event.type);
  if (!outcome || !event.data?.email_id) return new Response(null, { status: 204 });
  const [result] = await sql`select mail.delivery(${event.data.email_id},${outcome}) as recorded`;
  return new Response(null, { status: result.recorded ? 204 : 503 });
}

Deno.serve(async request => {
  if (request.method !== "POST") return new Response(null, { status: 405 });
  if (new URL(request.url).pathname.endsWith("/events")) {
    return delivery(request).catch(() => new Response(null, { status: 503 }));
  }
  if (!secret || request.headers.get("authorization") !== "Bearer " + secret) {
    return new Response(null, { status: 403 });
  }
  if (!database || !project || !storageKey) return new Response(null, { status: 503 });
  try {
    if (cleanupOnly && staging) return Response.json({ attempted: 0, delivered: 0, removed: await cleanupReceipts() });
    if (staging || !edition || !["test", "live"].includes(mode) || !resendKey || !webhookSecret ||
        (mode === "test" && !list.trim()) || (mode === "live" && edition === "staging-2027") ||
        sender !== "SMMUN 2027 <secretariadefinanzas@smmun.com>") return new Response(null, { status: 503 });
    let attempted = 0, accepted = 0;
    // Claim individually so waiting in a batch cannot exhaust another job's lease.
    const deadline = Date.now() + 30000;
    for (let i = 0; i < 30 && Date.now() < deadline; i++) {
      const [row] = await sql`select mail.claim(${edition},${mode}) as job`;
      if (!row.job) break;
      if (row.job.skip) continue;
      const job: Job = row.job;
      const result = await sendReceipt(job, { mode, list, sender, apiKey: resendKey });
      await sql`select mail.finish(${job.id},${job.attempt},${result.state},${result.provider ?? null},${result.reason ?? null})`;
      attempted++;
      if (result.state === "accepted") accepted++;
    }
    return Response.json({ attempted, accepted, removed: await cleanupReceipts() });
  } catch {
    return new Response(null, { status: 503 });
  }
});
