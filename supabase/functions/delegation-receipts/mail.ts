export type Job = {
  id: string; attempt: number; folio: string; recipient: string;
  kind: "registration" | "faculty" | "assignment" | "approval" | "resend";
  people?: number; operation?: string; waitlisted?: boolean; correction?: boolean; paid?: boolean;
  committee?: string; representation?: string; codes?: { name: string; code: string }[];
};

function escape(value: string) {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function copy(job: Job): [string, string, string] {
  switch (job.kind) {
    case "registration": return ["Registro recibido", job.waitlisted
      ? "Tu inscripción quedó en lista de espera." : "Recibimos tu solicitud de registro de delegaciones.",
      "Te avisaremos por correo cuando se confirme tu asignación."];
    case "faculty": return [job.operation === "expansion" ? "Ampliación recibida" : "Registro de faculty recibido",
      "Integrantes en esta solicitud: " + job.people + (job.paid ? ". Tu pago fue aprobado." : ". Tu pago quedó en revisión."),
      "Conserva el folio del grupo para futuras ampliaciones. Los códigos se envían por separado al aprobar el pago."];
    case "assignment": return [job.correction ? "Actualización de tu asignación" : "Asignación confirmada",
      job.correction ? "Tu asignación cambió. Estos datos sustituyen a los anteriores." : "Esta es tu asignación oficial para SMMUN 2027.",
      "Guarda este correo para consultar tu comité y representación."];
    case "approval": return ["Pago aprobado", "Estos códigos corresponden al pago que acabamos de aprobar.",
      "Comparte cada código únicamente con su titular para que complete su registro."];
    case "resend": return ["Códigos disponibles del grupo", "Esta lista reúne los códigos disponibles del registro inicial y sus ampliaciones.",
      "Los códigos siguen siendo los mismos. Comparte cada uno únicamente con su titular."];
  }
}

export function message(job: Job) {
  const [title, intro, instructions] = copy(job);
  const rows = [["Folio", job.folio]];
  if (job.kind === "assignment") rows.push(["Comité", job.committee!], ["Representación", job.representation!]);
  for (const item of job.codes ?? []) rows.push([item.name, item.code]);
  const footer = "Si necesitas ayuda, responde a este correo para contactar a la Secretaría de Finanzas.";
  const text = [title, intro, ...rows.map(([label, value]) => label + ": " + value), instructions, footer,
    "SMMUN 2027 · Our Spark"].join("\n\n");
  const details = rows.map(([label, value]) =>
    `<p style="padding:12px;background:#f1f6fb;margin:6px 0"><strong style="color:#00608a">${escape(label)}</strong><br><span style="word-break:break-all;font-family:monospace">${escape(value)}</span></p>`).join("");
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;background:#f1f6fb;color:#190f5b;font:16px/1.55 Arial,sans-serif">
<div style="max-width:600px;margin:auto;background:white">
<div style="background:#190f5b;color:white;padding:22px;border-bottom:5px solid #67e3ff">
<img src="https://smmun.com/brand/logos/primary.png" alt="SMMUN" width="110" style="display:block;margin-bottom:12px">
<strong>SMMUN 2027</strong> &nbsp; <span style="color:#fdca40">Our Spark</span></div>
<div style="padding:24px"><h1 style="font-size:24px;line-height:1.2">${title}</h1><p>${intro}</p>
${details}<p>${instructions}</p></div>
<div style="padding:20px 24px;color:white;background:#00608a;font-size:14px">${footer}</div></div></body></html>`;
  return { key: "smmun/" + job.id, to: job.recipient, subject: "SMMUN 2027 · " + title, text, html };
}

export function allowed(address: string, mode: string, list: string) {
  if (!/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(address)) return false;
  return mode === "live" || (mode === "test" &&
    list.split(",").some(entry => entry.trim().toLowerCase() === address.toLowerCase()));
}

export async function sendReceipt(job: Job, config: { mode: string; list: string; sender: string; apiKey: string }, send = fetch) {
  if (!allowed(job.recipient, config.mode, config.list)) return { state: "blocked", reason: "recipient" };
  const { key, to, subject, text, html } = message(job);
  const sent = await send("https://api.resend.com/emails", {
    method: "POST", signal: AbortSignal.timeout(7000),
    headers: { Authorization: "Bearer " + config.apiKey, "Content-Type": "application/json", "Idempotency-Key": key },
    body: JSON.stringify({ from: config.sender, to: [to], subject, text, html }),
  }).catch(() => undefined);
  if (!sent) return { state: "pending", reason: "network" };
  if (sent.ok) {
    const data = await sent.json().catch(() => null);
    return typeof data?.id === "string" && data.id ? { state: "accepted", provider: data.id }
      : { state: "review", reason: "missing_id" };
  }
  const transient = sent.status >= 500 || [408, 429].includes(sent.status);
  return { state: transient ? "pending" : sent.status === 409 ? "review" : "failed", reason: "http_" + sent.status };
}
