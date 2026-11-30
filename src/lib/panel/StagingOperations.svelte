<script lang="ts">
  import type { Section } from "./navigation";
  type Entry = {
    folio: string; group?: string; received?: string; status?: string; people?: string[];
    preferences?: { committee: string; ids: string[] }[]; receipt?: boolean; amount?: number;
    representation?: string; confirmed?: boolean; cancelled?: boolean;
    contact?: { firstName: string; lastName: string; institution: string };
    requests?: { kind: string; roster: string[]; payment_status: string }[];
    codes_used?: number; codes_issued?: number;
    at?: string; operation?: string; actor?: string; subject?: string; detail?: object;
  };
  type Config = { delegations: { is_open: boolean; individual_amount: number; pair_amount: number };
    faculty: { is_open: boolean; unit_amount: number } };
  let { section, snapshot }: { section: Section; snapshot: unknown } = $props();
  let query = $state("");
  const rows = $derived(Array.isArray(snapshot) ? snapshot as Entry[] : []);
  const config = $derived(snapshot as Config);
  const finance = $derived(snapshot as { participants: Entry[]; faculty: Entry[] });
  const paymentGroups = $derived([
    { kind: "participant", label: "Pagos individuales y de parejas", payments: finance.participants },
    { kind: "faculty", label: "Pagos colectivos", payments: finance.faculty },
  ]);
  const paymentStatus: Record<string, string> = { approved: "Aprobado", in_review: "En revisión", refunded: "Reembolsado" };
  const money = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" });
  const date = new Intl.DateTimeFormat("es-MX", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Mexico_City" });
</script>

{#snippet action(operation: string, label: string, subject = "", reason = false)}
  <form method="POST" class="staging-action">
    <input type="hidden" name="operation" value={operation} />
    <input type="hidden" name="subject" value={subject} />
    {#if reason}<label>Motivo <input name="reason" required maxlength="500" /></label>{/if}
    <button class="spark-button--secondary">{label}</button>
  </form>
{/snippet}

{#if section === "resumen"}
  <dl>{#each Object.entries(snapshot as Record<string, number>) as [label, value]}
    <dt>{label}</dt><dd>{value}</dd>
  {/each}</dl>
{:else if section === "configuracion"}
  {#each [["delegation", "Delegaciones", config.delegations.is_open], ["faculty", "Faculty", config.faculty.is_open]] as [flow, label, open]}
    <form method="POST" class="staging-action">
      <input type="hidden" name="operation" value={flow + "_open"} />
      <input type="hidden" name="open" value={String(!open)} />
      <p>{label} · {open ? "Abierto" : "Cerrado"}</p>
      <button class="spark-button--secondary">{open ? "Cerrar" : "Abrir"} registro de {label}</button>
    </form>
  {/each}
  <form method="POST" class="staging-action">
    <input type="hidden" name="operation" value="tariffs" />
    <label>Individual (centavos MXN) <input name="individual" type="number" min="1" value={config.delegations.individual_amount} required /></label>
    <label>Codelegación (centavos MXN) <input name="pair" type="number" min="1" value={config.delegations.pair_amount} required /></label>
    <label>Faculty por persona (centavos MXN) <input name="faculty" type="number" min="1" value={config.faculty.unit_amount} required /></label>
    <button class="spark-button--secondary">Guardar tarifas</button>
  </form>
{:else if section === "finanzas"}
  {#each paymentGroups as { kind, label, payments }}
    <h2>{label}</h2>
    {#each payments as payment}
      <article class="staging-row">
        <strong>{payment.folio}</strong>
        {#if payment.group}<p>Folio de la DO · {payment.group}</p>{/if}
        <p>{paymentStatus[payment.status ?? ""]} · {money.format((payment.amount ?? 0) / 100)}</p>
        {#if payment.status === "in_review"}
          {@render action(kind + "_approve", "Aprobar pago", payment.folio)}
          {@render action(kind + "_correction", "Registrar corrección", payment.folio, true)}
        {:else if kind === "participant" && payment.status === "approved"}
          {@render action("participant_refund", "Registrar reembolso", payment.folio, true)}
        {/if}
      </article>
    {:else}<p>Sin pagos para mostrar.</p>{/each}
  {/each}
{:else if section === "auditoria"}
  {#each rows as row}
    <article class="staging-row">
      <strong>{row.operation}</strong><p>{row.at ? date.format(new Date(row.at)) : ""} · {row.subject}</p>
      <p>Cuenta · {row.actor}</p>
      <code>{JSON.stringify(row.detail)}</code>
    </article>
  {:else}<p>Sin operaciones registradas.</p>{/each}
{:else}
  <label>Buscar por folio <input type="search" bind:value={query} /></label>
  {#each rows.filter((row) => row.folio.toLowerCase().includes(query.trim().toLowerCase())) as row}
    <article class="staging-row">
      <h2>{row.folio}</h2>
      {#if section === "delegaciones"}
        <p>{row.contact?.institution} · {row.contact?.firstName} {row.contact?.lastName}</p>
        <p>Códigos emitidos: {row.codes_issued ?? 0} · utilizados: {row.codes_used ?? 0}</p>
        {#each row.requests ?? [] as request}
          <p>{request.kind === "initial" ? "Alta" : "Ampliación"} · {paymentStatus[request.payment_status]} · {request.roster.join(", ")}</p>
        {/each}
      {:else}
        <p>{row.people?.join(" · ")} · {row.received ? date.format(new Date(row.received)) : ""}</p>
        <p>{row.cancelled ? "Cancelado" : (paymentStatus[row.status ?? ""] ?? "Sin pago acreditado")} · {row.confirmed ? "Asignación confirmada" : row.representation ? "Reserva pendiente" : "Sin asignación"}</p>
        {#if row.representation}<p>Representación · {row.representation}</p>{/if}
        <details><summary>Preferencias declaradas</summary>
          {#each row.preferences ?? [] as preference}<p>{preference.committee} · {preference.ids.join(", ")}</p>{:else}<p>Sin preferencias.</p>{/each}
        </details>
        {#if !row.cancelled && section === "registros"}
          {@render action("cancel", "Cancelar registro", row.folio, true)}
        {/if}
        {#if !row.cancelled && section === "asignaciones" && row.status === "approved"}
          <form method="POST" class="staging-action">
            <input type="hidden" name="operation" value="reserve" />
            <input type="hidden" name="subject" value={row.folio} />
            <label>UUID de la representación <input name="representation" required /></label>
            <label>Motivo de excepción o reasignación <input name="reason" required={row.confirmed ?? false} maxlength="500" /></label>
            <button class="spark-button--secondary">{row.representation ? "Reasignar" : "Reservar"}</button>
          </form>
          {#if row.representation && !row.confirmed}{@render action("confirm", "Confirmar asignación", row.folio)}{/if}
        {/if}
      {/if}
    </article>
  {:else}<p>Sin resultados.</p>{/each}
{/if}

<style>
  .staging-row { border-block-end: 1px solid #bbb6d0; padding-block: 1rem; overflow-wrap: anywhere; }
  .staging-row h2 { font-size: 1rem; }
  .staging-action { display: flex; flex-wrap: wrap; align-items: end; gap: .75rem; margin-block: .75rem; }
  label { display: grid; gap: .25rem; }
</style>
