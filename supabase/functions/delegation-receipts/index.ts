import { facultyMessage, sendReceipt } from "./mail.ts";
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

Deno.serve(async request => {
  if (!database || !secret || !storageKey || (mode && !cleanupOnly) ||
      (cleanupOnly && project !== "https://thospiqlsgtsxzkbpkux.supabase.co") ||
      (!cleanupOnly && (!resendKey || !sender))) return new Response(null, { status: 503 });
  if (request.method !== "POST" || request.headers.get("authorization") !== "Bearer " + secret) {
    return new Response(null, { status: 403 });
  }
  try {
    if (cleanupOnly) return Response.json({ attempted: 0, delivered: 0, removed: await cleanupReceipts() });
    const jobs = await sql`select * from delegation.claim_receipts()`;
    let delivered = 0;
    for (const job of jobs) {
      const text = [
        "Recibimos tu solicitud de registro de delegaciones para SMMUN.",
        "Folio: " + job.folio,
        ...(job.waitlisted ? ["Tu inscripción quedó en lista de espera."] : []),
        "El equipo te comunicará tu asignación después de confirmarla.",
      ].join("\n");
      if (await sendReceipt({ key: "smmun-delegation/" + job.folio, to: job.recipient,
        subject: "SMMUN · Solicitud recibida", text }, sender, resendKey)) {
        await sql`select delegation.complete_receipt(${job.folio})`;
        delivered += 1;
      }
    }
    const facultyJobs = await sql<Parameters<typeof facultyMessage>[0][]>`select * from faculty.claim_receipts()`;
    await Promise.all(facultyJobs.map(async job => {
      if (await sendReceipt(facultyMessage(job), sender, resendKey)) {
        await sql`select faculty.complete_receipt(${job.id})`;
        delivered += 1;
      }
    }));
    await cleanupReceipts();
    return Response.json({ attempted: jobs.length + facultyJobs.length, delivered });
  } catch {
    return new Response(null, { status: 503 });
  }
});
