import { facultyMessage, sendReceipt } from "./mail.ts";
import postgres from "npm:postgres@3.4.7";

const env = (name: string) => Deno.env.get(name) ?? "";
const database = env("DELEGATION_WORKER_DATABASE_URL");
const secret = env("DELEGATION_WORKER_SECRET");
const resendKey = env("RESEND_API_KEY");
const sender = env("DELEGATION_RECEIPT_FROM");
const storageKey = env("SUPABASE_SERVICE_ROLE_KEY");
const storage = env("SUPABASE_URL") + "/storage/v1/object/delegation-receipts";
const sql = postgres(database, { max: 1, prepare: false, connect_timeout: 10 });

Deno.serve(async request => {
  if (!database || !secret || !resendKey || !sender || !storageKey) return new Response(null, { status: 503 });
  if (request.method !== "POST" || request.headers.get("authorization") !== "Bearer " + secret) {
    return new Response(null, { status: 403 });
  }
  try {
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
    const orphaned = await sql`select path from delegation.orphaned_receipts()`;
    if (orphaned.length) {
      const removed = await fetch(storage, {
        method: "DELETE", signal: AbortSignal.timeout(15000),
        headers: { Authorization: "Bearer " + storageKey, apikey: storageKey, "Content-Type": "application/json" },
        body: JSON.stringify({ prefixes: orphaned.map(row => row.path) }),
      });
      if (!removed.ok) return new Response(null, { status: 503 });
    }
    return Response.json({ attempted: jobs.length + facultyJobs.length, delivered });
  } catch {
    return new Response(null, { status: 503 });
  }
});
