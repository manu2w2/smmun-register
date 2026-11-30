<script lang="ts">
  import type { Section } from "./navigation";
  type Entry = {
    folio: string; group?: string; received?: string; status?: string; people?: string[];
    preferences?: { committee: string; ids: string[] }[]; receipt?: boolean; amount?: number;
    representation?: string; confirmed?: boolean; cancelled?: boolean;
    contact?: { firstName: string; lastName: string; institution: string };
    requests?: { kind: string; roster: string[]; payment_status: string }[];
    codes_used?: number; codes_issued?: number; cancelled_at?: string;
    at?: string; operation?: string; actor?: string; subject?: string; detail?: object;
  };
  type Config = { delegations: { is_open: boolean; individual_amount: number; pair_amount: number };
    faculty: { is_open: boolean; unit_amount: number } };
  type Staff = { id: string; email: string; role: string; self: boolean; suspended: boolean };
  const roleNames: Record<string, string> = { finance: "Finanzas", technology: "Tecnología",
    secretary_general: "Secretaría General", consultants: "Consultorías" };
  type AssignmentStatus = {
    pending: number;
    options: { id: string; name: string; committee: string }[];
    runs: { id: number; ran_at: string; examined: number; placed: number }[];
  };
  let { section, snapshot, assignments }: { section: Section; snapshot: unknown; assignments: unknown } = $props();
  const assignmentStatus = $derived(assignments as AssignmentStatus | null);
  const optionNames = $derived(new Map(assignmentStatus?.options.map(({id, committee, name}) => [id, committee + " · " + name])));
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
        {#if payment.receipt}
          <form method="POST" class="staging-action">
            <input type="hidden" name="operation" value="receipt" />
            <input type="hidden" name="subject" value={payment.folio} />
            <input type="hidden" name="kind" value={kind} />
            <button class="spark-button--secondary">Descargar comprobante</button>
          </form>
        {/if}
        {#if payment.status === "in_review"}
          {@render action(kind + "_approve", "Aprobar pago", payment.folio)}
          {@render action(kind + "_correction", "Registrar corrección", payment.folio, true)}
        {:else if payment.status === "approved"}
          {@render action(kind + "_refund", "Registrar reembolso", payment.folio, true)}
        {/if}
      </article>
    {:else}<p>Sin pagos para mostrar.</p>{/each}
  {/each}
{:else if section === "usuarios"}
  <form method="POST" class="staging-action">
    <input type="hidden" name="operation" value="user" />
    <input type="hidden" name="action" value="create" />
    <label>Usuario de prueba <input name="alias" pattern={/^[a-z][a-z0-9-]{2,31}$/.source} required /></label>
    <label>Rol
      <select name="role">{#each Object.entries(roleNames) as [id, title]}<option value={id}>{title}</option>{/each}</select>
    </label>
    <button class="spark-button--primary">Crear cuenta</button>
  </form>
  {#each (snapshot as Staff[]) as user (user.id)}
    <article class="staging-row">
      <p>{user.email} · {roleNames[user.role]} · {user.suspended ? "Suspendida" : "Activa"}</p>
      {#if !user.self}
        <form method="POST" class="staging-action">
          <input type="hidden" name="operation" value="user" />
          <input type="hidden" name="action" value={user.suspended ? "restore" : "suspend"} />
          <input type="hidden" name="subject" value={user.id} />
          <button class="spark-button--secondary">{user.suspended ? "Restaurar acceso" : "Suspender acceso"}</button>
        </form>
      {/if}
    </article>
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
  {#if assignmentStatus}
    <p>Nuevos registros elegibles para el siguiente lote: {assignmentStatus.pending} de 10.</p>
    {@render action("batch", "Asignar registros pendientes")}
    {#if assignmentStatus.runs.length}
      <details><summary>Últimos lotes</summary>
        {#each assignmentStatus.runs as run (run.id)}
          <p>{date.format(new Date(run.ran_at))} · {run.placed} propuestas de {run.examined} registros</p>
        {/each}
      </details>
    {/if}
  {/if}
  <label>Buscar por folio <input type="search" bind:value={query} /></label>
  {#each rows.filter((row) => row.folio.toLowerCase().includes(query.trim().toLowerCase())) as row}
    <article class="staging-row">
      <h2>{row.folio}</h2>
      {#if section === "delegaciones"}
        <p>{row.contact?.institution} · {row.contact?.firstName} {row.contact?.lastName}</p>
        <p>Códigos activos: {row.codes_issued ?? 0} · utilizados: {row.codes_used ?? 0}</p>
        {#if row.cancelled_at}<p>Delegación cancelada.</p>
        {:else}{@render action("faculty_cancel", "Cancelar delegación oficial", row.folio, true)}{/if}
        {#each row.requests ?? [] as request}
          <p>{request.kind === "initial" ? "Alta" : "Ampliación"} · {paymentStatus[request.payment_status]} · {request.roster.join(", ")}</p>
        {/each}
      {:else}
        <p>{row.people?.join(" · ")} · {row.received ? date.format(new Date(row.received)) : ""}</p>
        <p>{row.cancelled ? "Cancelado" : (paymentStatus[row.status ?? ""] ?? "Sin pago acreditado")} · {row.confirmed ? "Asignación confirmada" : row.representation ? "Reserva pendiente" : "Sin asignación"}</p>
        {#if row.representation}<p>Representación · {optionNames.get(row.representation) ?? row.representation}</p>{/if}
        <details><summary>Preferencias declaradas</summary>
          {#each row.preferences ?? [] as preference}<p>{preference.committee} · {preference.ids.map(id => optionNames.get(id) ?? id).join(", ")}</p>{:else}<p>Sin preferencias.</p>{/each}
        </details>
        {#if section === "espera"}
          {@render action("waitlist_note", "Registrar seguimiento de vacante", row.folio, true)}
        {/if}
        {#if !row.cancelled && section === "registros"}
          {@render action("cancel", "Cancelar registro", row.folio, true)}
        {/if}
        {#if !row.cancelled && section === "asignaciones" && row.status === "approved"}
          <form method="POST" class="staging-action">
            <input type="hidden" name="operation" value="reserve" />
            <input type="hidden" name="subject" value={row.folio} />
            <label>Representación
              <select name="representation" required>
                <option value="">Selecciona una representación</option>
                {#each assignmentStatus?.options ?? [] as option (option.id)}
                  <option value={option.id}>{option.committee} · {option.name}</option>
                {/each}
              </select>
            </label>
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
