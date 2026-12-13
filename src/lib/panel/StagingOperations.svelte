<script lang="ts">
  import { onMount } from "svelte";
  import { enhance, type SubmitFunction } from "$app/forms";
  import { afterNavigate, invalidateAll } from "$app/navigation";
  import { page } from "$app/state";
  import Listing from "./Listing.svelte";
  import Overview from "./Overview.svelte";
  import StagingManualEntry from "./StagingManualEntry.svelte";
  import {
    assignmentLabel, auditLabel, configRows, dateLabel, exportTable, money, paymentKind, paymentStatus,
    roleNames, stagingTable, titleFor, type AssignmentStatus, type Audit, type Catalog, type Config, type Group,
    type OverviewSnapshot, type PaymentLists, type Registration, type Staff,
  } from "./staging-presentation";
  import type { Section } from "./navigation";

  let { section, snapshot, assignments, overview, manualSettings, people, requestId }: {
    section: Section; snapshot: unknown; assignments: unknown; overview: unknown;
    manualSettings: unknown; people: number; requestId: string;
  } = $props();
  const table = $derived(stagingTable(section, snapshot));
  const filteredAssignments = $derived(section === "asignaciones" &&
    Object.keys(table.filters).some(key => page.url.searchParams.get(key)));
  const assignmentStatus = $derived(assignments as AssignmentStatus | null);
  const summary = $derived((section === "resumen" ? snapshot : overview) as OverviewSnapshot | null);
  const optionsById = $derived(new Map(assignmentStatus?.options.map(option => [option.id, option])));
  const missingRepresentation = "Representación fuera del catálogo";
  const catalog = $derived(section === "catalogo" ? snapshot as Catalog : null);
  const paymentLists = $derived(section === "finanzas" ? snapshot as PaymentLists : null);
  let dialog = $state<HTMLDialogElement>();
  let detail = $state("");
  let message = $state("");
  let busy = $state(false);
  let refreshing = $state(false);
  const selected = $derived(table.rows.find(row => row.id === detail));

  afterNavigate(() => {
    const params = page.url.searchParams;
    open(section === "registros" && params.has("alta") ? "manual" : params.get("folio") ?? "");
  });

  onMount(() => {
    if (section !== "catalogo") return;
    const timer = setInterval(() => { if (!document.hidden) void refreshCatalog(); }, 60_000);
    return () => clearInterval(timer);
  });

  async function refreshCatalog() {
    if (refreshing) return;
    refreshing = true;
    try { await invalidateAll(); }
    finally { refreshing = false; }
  }

  function open(id: string) {
    message = "";
    detail = id;
  }

  function close() {
    if (dialog?.open) dialog.close();
    detail = "";
    message = "";
  }

  function showDialog(node: HTMLDialogElement) {
    node.showModal();
  }

  const submit: SubmitFunction = ({ cancel }) => {
    if (busy) { cancel(); return; }
    busy = true;
    message = "";
    return async ({ result, update }) => {
      try {
        if (result.type === "failure") {
          message = String(result.data?.message ?? "No se pudo completar la operación.");
          return;
        }
        await update();
        if (result.type === "success") close();
      } finally {
        busy = false;
      }
    };
  };
</script>

{#snippet action(operation: string, label: string, subject = "", reason = false, primary = false)}
  <form method="POST" class="staging-action" use:enhance={submit}>
    <input type="hidden" name="operation" value={operation} />
    <input type="hidden" name="subject" value={subject} />
    {#if reason}<label>Motivo <input name="reason" required maxlength="500" /></label>{/if}
    <button class:primary disabled={busy}>{label}</button>
  </form>
{/snippet}

{#snippet listing()}
  <Listing {section} title={titleFor[section]} {table} onSelect={open}
    onExport={(rows) => exportTable(section, table.columns, rows)}>
    {#snippet tools()}
      {#if section === "registros" && manualSettings}
        <button class="primary" type="button" onclick={() => open("manual")}>Alta manual</button>
      {:else if section === "usuarios"}
        <button class="primary" type="button" onclick={() => open("account")}>Crear cuenta</button>
      {/if}
    {/snippet}
  </Listing>
{/snippet}

{#if section === "resumen" && summary}
  <Overview waitingLabel="Registros sin plaza" summary={{
    ...summary,
    events: summary.events.map(event => ({
      id: event.id, date: dateLabel(event.at), action: auditLabel(event.operation), owner: event.subject, actor: event.actor,
    })),
  }} />
{:else}
  {#if filteredAssignments}{@render listing()}{/if}
  {#if section === "asignaciones" && assignmentStatus}
    <section class="card">
      <header>
        <div><h2>Próximo lote</h2><p>{assignmentStatus.pending} de 10 inscripciones nuevas elegibles</p></div>
        <button type="button" class:primary={!filteredAssignments} onclick={() => open("batch")}>Asignar registros pendientes</button>
      </header>
      <details>
        <summary>Ocupación e historial de ejecuciones</summary>
        {#each summary?.committees ?? [] as item (item.name)}
          <p><strong>{item.name}</strong> · {item.free} libres · {item.reserved} reservadas · {item.occupied} ocupadas · {item.people} personas con plaza</p>
        {/each}
        {#each assignmentStatus.runs as run (run.id)}
          <p>{dateLabel(run.ran_at)} · {run.placed} propuestas de {run.examined} registros</p>
        {:else}<p>Sin ejecuciones registradas.</p>{/each}
      </details>
    </section>
  {:else if catalog}
    <section class="card">
      <header>
        <div>
          <h2>Sincronización del catálogo</h2>
          <p>Edición Our Spark 2027 · {catalog.schedule?.active ? "Programada cada 20 minutos" :
            catalog.schedule ? "Programación pausada" : "Pruebas manuales"}</p>
        </div>
        <button class="textbtn" type="button" onclick={refreshCatalog} disabled={refreshing}>
          {refreshing ? "Actualizando…" : "Actualizar vista ↗"}
        </button>
      </header>
      {#if catalog.schedule?.overdue}<p class="notice" role="status">La sincronización está atrasada.</p>{/if}
      {#if catalog.runs.length}
        <details>
          <summary>Últimas ejecuciones</summary>
          {#each catalog.runs as run (run.id)}
            <p>{dateLabel(run.started_at)} · {run.mode === "apply" ? "Aplicación" : "Vista previa"} ·
              {{ success: "Correcta", review: "Requiere revisión", error: "Fallida", running: "En ejecución" }[run.status] ?? run.status}
              {#if run.altas !== null}
                · {run.altas} altas · {run.cambios} cambios · {run.iguales} iguales · {run.ausentes} ausentes
              {/if}
            </p>
          {/each}
        </details>
      {/if}
    </section>
  {/if}
  {#if !filteredAssignments}{@render listing()}{/if}
{/if}

{#if selected || detail === "account" || detail === "batch" || (detail === "manual" && manualSettings)}
  <dialog bind:this={dialog} use:showDialog onclose={close} aria-labelledby="staging-detail">
    <div class="dialog-head">
      <h2 id="staging-detail">{selected?.cells[0] ?? ({ manual: "Alta manual", batch: "Asignar registros pendientes", account: "Crear cuenta" }[detail] ?? "")}</h2>
      <form method="dialog"><button class="iconbtn" aria-label="Cerrar detalle">×</button></form>
    </div>
    {#if message}<p class="notice" role="alert">{message}</p>{/if}
    {#if selected}
      <dl>
        {#each table.columns.slice(1) as column, i}
          <dt>{column}</dt><dd>{selected.cells[i + 1]}</dd>
        {/each}
      </dl>
    {/if}
    {#if detail === "manual"}
      {#key people}<StagingManualEntry settings={manualSettings} count={people} {requestId} {submit} />{/key}
    {:else if detail === "batch"}
      <p>Se revisarán las inscripciones elegibles y se reservarán las representaciones de las propuestas.</p>
      {@render action("batch", "Ejecutar lote", "", false, true)}
    {:else if detail === "account"}
      <form method="POST" use:enhance={submit}>
        <input type="hidden" name="operation" value="user" />
        <input type="hidden" name="action" value="create" />
        <label>Usuario de prueba <input name="alias" pattern={/^[a-z][a-z0-9\-]{2,31}$/.source} required /></label>
        <label>Rol
          <select name="role">{#each Object.entries(roleNames) as [id, name]}<option value={id}>{name}</option>{/each}</select>
        </label>
        <button class="primary" disabled={busy}>Crear cuenta</button>
      </form>
    {:else if section === "finanzas" && paymentLists}
      {@const payment = [...paymentLists.faculty, ...paymentLists.participants].find(row => row.folio === detail)}
      {#if payment}
        {@const kind = payment.group ? "faculty" : "participant"}
        <p>{paymentKind(payment)} · {money(payment.amount)}</p>
        {#if payment.receipt}
          <form method="POST">
            <input type="hidden" name="operation" value="receipt" />
            <input type="hidden" name="subject" value={payment.folio} />
            <input type="hidden" name="kind" value={kind} />
            <button>Descargar comprobante</button>
          </form>
        {/if}
        {#if payment.status === "in_review"}
          {@render action(kind + "_approve", "Aprobar pago", payment.folio, false, true)}
          {@render action(kind + "_correction", "Registrar corrección", payment.folio, true)}
        {:else if payment.status === "approved"}
          {@render action(kind + "_refund", "Registrar reembolso", payment.folio, true)}
        {/if}
      {/if}
    {:else if section === "configuracion"}
      {@const config = snapshot as Config}
      {@const setting = configRows(config).find(row => row.id === detail)}
      {#if detail === "faculty" || detail === "delegation"}
        {@const openNow = detail === "faculty" ? config.faculty.is_open : config.delegations.is_open}
        <form method="POST" use:enhance={submit}>
          <input type="hidden" name="operation" value={detail + "_open"} />
          <input type="hidden" name="open" value={String(!openNow)} />
          <button class="primary" disabled={busy}>{openNow ? "Cerrar" : "Abrir"} registro de {setting?.title}</button>
        </form>
      {:else if setting?.section === "Tarifa"}
        <form method="POST" use:enhance={submit}>
          <input type="hidden" name="operation" value="tariffs" />
          <label>Individual (centavos MXN) <input name="individual" type="number" min="1" value={config.delegations.individual_amount ?? undefined} required /></label>
          <label>Codelegación (centavos MXN) <input name="pair" type="number" min="1" value={config.delegations.pair_amount ?? undefined} required /></label>
          <label>Faculty por persona (centavos MXN) <input name="faculty" type="number" min="1" value={config.faculty.unit_amount ?? undefined} required /></label>
          <button class="primary" disabled={busy}>Guardar tarifas</button>
        </form>
      {:else if setting?.url}
        <p><a href={setting.url} target="_blank" rel="noreferrer">Abrir documento ↗</a></p>
      {/if}
    {:else if section === "delegaciones"}
      {@const group = (snapshot as Group[]).find(row => row.folio === detail)}
      {#if group}
        <p>{group.contact.firstName} {group.contact.lastName} · Códigos utilizados: {group.codes_used}</p>
        {#each group.requests ?? [] as request}
          <p>{request.kind === "initial" ? "Alta" : "Ampliación"} · {paymentStatus[request.payment_status]} · {request.roster.join(", ")}</p>
        {/each}
        {#if !group.cancelled_at}{@render action("faculty_cancel", "Cancelar delegación oficial", group.folio, true)}{/if}
      {/if}
    {:else if section === "usuarios"}
      {@const account = (snapshot as Staff[]).find(row => row.id === detail)}
      {#if account && !account.self}
        <form method="POST" use:enhance={submit}>
          <input type="hidden" name="operation" value="user" />
          <input type="hidden" name="action" value={account.suspended ? "restore" : "suspend"} />
          <input type="hidden" name="subject" value={account.id} />
          <button disabled={busy}>{account.suspended ? "Restaurar acceso" : "Suspender acceso"}</button>
        </form>
      {/if}
    {:else if section === "auditoria"}
      {@const event = (snapshot as Audit[]).find(row => String(row.id) === detail)}
      {#if event?.detail && Object.keys(event.detail).length}
        <p><code>{JSON.stringify(event.detail)}</code></p>
      {/if}
    {:else if section === "registros" || section === "espera" || section === "asignaciones"}
      {@const row = (snapshot as Registration[]).find(row => row.folio === detail)}
      {#if row}
        <p>{row.people.join(" · ")} · {dateLabel(row.received)}</p>
        {@const assignedOption = row.representation ? optionsById.get(row.representation) : undefined}
        <p>
          {assignmentLabel(row)}
          {#if assignedOption} · {assignedOption.committee} · {assignedOption.name}
          {:else if row.representation && assignmentStatus} · {missingRepresentation}{/if}
        </p>
        <details>
          <summary>Preferencias declaradas</summary>
          {#if row.preferences.length}
            {#if !assignmentStatus}<p role="status">No se pudieron consultar los nombres de las representaciones.</p>{/if}
            <ol>
              {#each row.preferences as preference (preference.committee)}
                <li>
                  <strong>{preference.committee}</strong>
                  {#if assignmentStatus}
                    <ol>
                      {#each preference.ids as id (id)}
                        <li>{optionsById.get(id)?.name ?? missingRepresentation}</li>
                      {/each}
                    </ol>
                  {/if}
                </li>
              {/each}
            </ol>
          {:else}<p>Sin preferencias.</p>{/if}
        </details>
        {#if section === "espera"}
          {@render action("waitlist_note", "Registrar seguimiento de vacante", row.folio, true)}
        {:else if !row.cancelled && section === "registros"}
          {@render action("cancel", "Cancelar registro", row.folio, true)}
        {:else if !row.cancelled && section === "asignaciones" && row.status === "approved"}
          <form method="POST" class="staging-action" use:enhance={submit}>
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
            <button disabled={busy}>{row.representation ? "Reasignar" : "Reservar"}</button>
          </form>
          {#if row.representation && !row.confirmed}{@render action("confirm", "Confirmar asignación", row.folio, false, true)}{/if}
        {/if}
      {/if}
    {/if}
  </dialog>
{/if}

<style>
  dialog { overflow-wrap: anywhere; }
  dialog > form { margin-block: .75rem; }
  .staging-action { display: flex; flex-wrap: wrap; align-items: end; gap: .75rem; }
</style>
