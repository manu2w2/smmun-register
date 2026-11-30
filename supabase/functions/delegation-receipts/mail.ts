type FacultyReceipt = { id: string; folio: string; recipient: string; people: number; kind: string };

export function facultyMessage(job: FacultyReceipt) {
  const kind = job.kind === "expansion" ? "ampliación" : "alta";
  return {
    key: "smmun-faculty/" + job.id, to: job.recipient, subject: "SMMUN · Solicitud de " + kind + " recibida",
    text: [
      "Recibimos tu solicitud de " + kind + " de delegación oficial.",
      "Folio de faculty: " + job.folio,
      "Integrantes en esta solicitud: " + job.people,
      "El pago quedó en revisión. Conserva tu folio para futuras ampliaciones.",
      "Cuando se apruebe el pago, cada integrante deberá completar el registro de delegaciones con su código.",
    ].join("\n"),
  };
}

export async function sendReceipt(message: { key: string; to: string; subject: string; text: string },
  sender: string, apiKey: string, send = fetch) {
  const sent = await send("https://api.resend.com/emails", {
    method: "POST", signal: AbortSignal.timeout(7000),
    headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json", "Idempotency-Key": message.key },
    body: JSON.stringify({ from: sender, to: [message.to], subject: message.subject, text: message.text }),
  }).catch(() => undefined);
  return sent?.ok === true;
}
