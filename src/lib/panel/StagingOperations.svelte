<script lang="ts">
  import { onMount } from "svelte";
  import { enhance, type SubmitFunction } from "$app/forms";
  import { afterNavigate, invalidateAll } from "$app/navigation";
  import { page } from "$app/state";
  import OfficialGroupForm from "./OfficialGroupForm.svelte";
  import RunHistory from "./RunHistory.svelte";
  import SettingsMenu from "./SettingsMenu.svelte";
  import Listing from "./Listing.svelte";
  import Overview from "./Overview.svelte";
  import StagingManualEntry from "./StagingManualEntry.svelte";
  import {
    assignmentLabel, auditLabel, configRows, dateLabel, exportTable, money, paymentStatus, pesosToCents,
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
  function optionLabel(id: string) {
    const option = optionsById.get(id);
    return option ? option.committee + " · " + option.name : missingRepresentation;
  }
  const catalog = $derived(section === "catalogo" ? snapshot as Catalog : null);
  const paymentLists = $derived(section === "finanzas" ? snapshot as PaymentLists : null);
  let dialog = $state<HTMLDialogElement>();
  let detail = $state("");
  let viewingRecord = $state(false);
  let message = $state("");
  let recovery = $state("");
  let busy = $state(false);
  let refreshing = $state(false);
  let dirty = $state(false);
  let participant = $state(0);
  let destination = $state("");
  const detailLabel: Record<string, string> = {
    reason: "Motivo", previous_representation: "Representación anterior", representation: "Representación",
    open: "Recepción abierta", participant: "Participante", individual: "Individual",
    pair: "Codelegación", faculty: "Faculty por persona",
  };
  const selected = $derived(table.rows.find(row => row.id === detail));

  const payment = $derived(paymentLists && [...paymentLists.faculty, ...paymentLists.participants].find(row => row.folio === detail));
  const title = $derived(payment ? payment.ownerName || (payment.group ? "Pago colectivo" : "Pago individual") : selected?.cells[0]);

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

  function open(id: string, record = false) {
    viewingRecord = record;
    recovery = "";
    dirty = false;
    participant = 0;
    destination = "";
    message = "";
    detail = id;
  }

  function close() {
    recovery = "";
    dirty = false;
    if (dialog?.open) dialog.close();
    detail = "";
    message = "";
  }

  function requestClose(event: Event) {
    event.preventDefault();
    if (!busy && (!dirty || window.confirm("¿Descartar los cambios sin guardar y cerrar la ficha?"))) close();
  }

  function showDialog(node: HTMLDialogElement) {
    node.showModal();
  }

  const submit: SubmitFunction = ({ cancel, formData, formElement }) => {
    if (busy) { cancel(); return; }
    const operation = String(formData.get("operation"));
    const prompt = formElement.dataset.review;
    if (prompt) {
      let summary = prompt;
      if (operation === "manual_faculty") summary = formData.get("institution") + "\n" + summary;
      if (operation === "tariffs") {
        const config = snapshot as Config;
        const lines = [];
        for (const [key, before] of Object.entries({ individual: config.delegations.individual_amount,
          pair: config.delegations.pair_amount, faculty: config.faculty.unit_amount })) {
          const after = pesosToCents(formData.get(key + "_mxn"));
          if (after === null) {
            message = "Comprueba la tarifa de " + detailLabel[key] + ". Usa pesos y hasta dos decimales.";
            dialog?.scrollTo(0, 0);
            cancel();
            return;
          }
          if (before !== after) lines.push(detailLabel[key] + " · " + money(before) + " → " + money(after));
        }
        if (!lines.length) { message = "Las tarifas siguen iguales."; dialog?.scrollTo(0, 0); cancel(); return; }
        summary += "\n" + lines.join("\n");
      } else if (operation === "correct_name") {
        summary += "\n" + formData.get("previous") + " → " + formData.get("given") + " " + formData.get("family");
      }
      if (!window.confirm(title ? title + "\n" + summary : summary)) { cancel(); return; }
    }
    busy = true;
    message = "";
    return async ({ result, update }) => {
      try {
        if (result.type === "failure") {
          message = String(result.data?.message ?? "No se pudo completar la operación.");
          dialog?.scrollTo(0, 0);
          return;
        }
        if (result.type === "success" && typeof result.data?.recovery === "string") {
          recovery = result.data.recovery;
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

{#snippet action(operation: string, label: string, subject = "", reason = false, primary = false, review = "")}
  <form method="POST" class="staging-action" use:enhance={submit} data-review={review}>
    <input type="hidden" name="operation" value={operation} />
    <input type="hidden" name="subject" value={subject} />
    {#if reason}<label>Motivo <input name="reason" required maxlength="500" /></label>{/if}
    <button class:primary disabled={busy || (operation === "confirm" && !!destination)}>{label}</button>
  </form>
{/snippet}

{#snippet registrationInfo(row: Registration)}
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
{/snippet}

{#snippet groupInfo(group: Group)}
    <p>{group.contact.firstName} {group.contact.lastName} · Códigos utilizados: {group.codes_used}</p>
    {#each group.requests ?? [] as request}
      <p>{request.kind === "initial" ? "Alta" : "Ampliación"} · {paymentStatus[request.payment_status]} · {request.roster.join(", ")}</p>
    {/each}
{/snippet}

{#snippet listing()}
  <Listing {section} title={titleFor[section]} {table} onSelect={open} onRecord={(id) => open(id, true)} csv
    onExport={(rows) => exportTable(section, table.columns, rows)}>
    {#snippet tools()}
      {#if section === "registros" && manualSettings}
        <button class="primary" type="button" onclick={() => open("manual")}>Alta manual</button>
      {:else if section === "delegaciones"}
        <button class="primary" type="button" onclick={() => open("official")}>Crear delegación oficial</button>
      {:else if section === "usuarios"}
        <button class="primary" type="button" onclick={() => open("account")}>Crear cuenta</button>
      {/if}
    {/snippet}
  </Listing>
{/snippet}

{#if section === "resumen" && summary}
  <Overview unassigned summary={{
    ...summary,
    events: summary.events.map(event => ({
      id: event.id, date: dateLabel(event.at), action: auditLabel(event.operation), owner: event.owner ?? "Expediente", folio: event.folio,
    })),
  }} />
{:else if section === "configuracion"}
  <SettingsMenu config={snapshot as Config} {table} onSelect={open} />
{:else}
  {#if filteredAssignments}{@render listing()}{/if}
  {#if section === "asignaciones" && assignmentStatus}
    <section class="card">
      <header>
        <div><h2>Próximo lote</h2><p>{assignmentStatus.pending} de 10 inscripciones nuevas elegibles</p></div>
        <button type="button" class:primary={!filteredAssignments} onclick={() => open("batch")}>Asignar registros pendientes</button>
      </header>
      <RunHistory assignments={assignmentStatus} committees={summary?.committees} />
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
          {refreshing ? "Actualizando…" : "Volver a consultar"}
        </button>
      </header>
      {#if catalog.schedule?.overdue}<p class="notice" role="status">La sincronización está atrasada.</p>{/if}
      {#if catalog.runs.length}
        {@const applied = catalog.runs.find(run => run.mode === "apply" && run.status === "success")}
        {#if applied}<p>Última aplicación correcta registrada · {dateLabel(applied.started_at)}</p>{/if}
      {/if}
      <RunHistory {catalog} />
    </section>
  {/if}
  {#if !filteredAssignments}{@render listing()}{/if}
{/if}

{#if selected || (detail === "official" && section === "delegaciones") || detail === "account" || detail === "batch" || (detail === "manual" && manualSettings)}
  <dialog bind:this={dialog} use:showDialog onclose={close} oncancel={requestClose}
    oninput={() => dirty = true} aria-labelledby="staging-detail">
    <div class="dialog-head">
      <h2 id="staging-detail">{title ?? ({ official: "Crear delegación oficial", manual: "Alta manual", batch: "Asignar registros pendientes", account: "Crear cuenta" }[detail] ?? "")}</h2>
      <button type="button" class="iconbtn" disabled={busy} onclick={requestClose} aria-label="Cerrar detalle">×</button>
    </div>
    {#if message}<p class="notice" role="alert">{message}</p>{/if}
    {#if busy}<p class="panel-loading" role="status">Procesando solicitud…</p>{/if}
    {#if payment}
      <p class="subheading">{viewingRecord ? "Expediente" : "Pago"} · Folio {viewingRecord ? payment.group ?? payment.folio : payment.folio}</p>
    {/if}
    {#if section === "registros" && selected}
      {@const registration = (snapshot as Registration[]).find(r => r.folio === detail)}
      {#if registration && !registration.cancelled}
        <details class="disclosure">
          <summary><svg width="18" height="18" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 16 16 4l4 4L8 20H4zM13 7l4 4"/></svg>Corregir nombre</summary>
          <form method="POST" use:enhance={submit} data-review="¿Guardar esta corrección de nombre? El pago y la asignación se conservarán.">
            <input type="hidden" name="operation" value="correct_name" />
            <input type="hidden" name="subject" value={registration.folio} />
            {#if registration.people.length > 1}
            <label>Participante
              <select name="person" value={participant} onchange={event => {
                const select = event.currentTarget;
                if (select.form?.querySelector('input[name=given]:valid, input[name=family]:valid') &&
                  !window.confirm("Cambiar de participante descartará el nombre escrito. ¿Continuar?")) {
                  select.value = String(participant);
                  return;
                }
                participant = Number(select.value);
              }}>
                {#each registration.people as name, index}<option value={index}>{name}</option>{/each}
              </select>
            </label>
            {:else}
              <input type="hidden" name="person" value="0" />
            {/if}
            <p class="subheading">Nombre actual</p>
            <strong>{registration.people[participant]}</strong>
            {#key participant}
              <div class="form-grid">
              <input type="hidden" name="previous" value={registration.people[participant]} />
              <label>Nombres corregidos<input name="given" required maxlength="1000" /></label>
              <label>Apellidos corregidos<input name="family" required maxlength="1000" /></label>
              </div>
            {/key}
            <p class="subheading">Revisa la escritura antes de confirmar. El pago y la asignación se conservan.</p>
            <button class="primary" disabled={busy}>Revisar corrección</button>
          </form>
        </details>
      {/if}
    {/if}
    {#if payment && viewingRecord}
      {#if payment.registration}
        {@const row = payment.registration}
        <dl>
          <dt>Registro</dt><dd>{row.cancelled ? "Cancelado" : "Recibido"}</dd>
          <dt>Modalidad</dt><dd>{row.people.length === 2 ? "Codelegación" : "Individual"}</dd>
          <dt>Pago</dt><dd>{paymentStatus[payment.status]}</dd>
        </dl>
        {@render registrationInfo(row)}
      {:else if payment.institution}
        {@render groupInfo(payment.institution)}
      {:else}
        <p role="status">El expediente no está disponible en este momento.</p>
      {/if}
      <button type="button" onclick={() => { viewingRecord = false; dialog?.scrollTo(0, 0); }}>
        {payment.status === "in_review" ? "Revisar pago" : "Ver pago"}
      </button>
    {:else if selected}
      <dl>
        {#each table.columns.slice(1) as column, i}
          {#if !payment || (column !== "Responsable o institución" && (column !== "Expediente" || payment.group))}
            <dt>{column}</dt><dd>{selected.cells[i + 1]}</dd>
          {/if}
        {/each}
      </dl>
    {/if}
    {#if detail === "official"}
      <OfficialGroupForm settings={manualSettings as Config["faculty"] | null} {submit} {busy} {requestId} />
    {:else if detail === "manual"}
      {#key people}<StagingManualEntry settings={manualSettings} count={people} {requestId} {submit} />{/key}
    {:else if detail === "batch"}
      <p>Se revisarán las inscripciones elegibles y se reservarán las representaciones de las propuestas.</p>
      {@render action("batch", "Ejecutar lote", "", false, true, "¿Procesar los registros elegibles? Las propuestas reservarán plazas pendientes de aprobación.")}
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
      {#if payment && !viewingRecord}
        {@const kind = payment.group ? "faculty" : "participant"}
        {#if payment.receipt}
          <form method="POST">
            <input type="hidden" name="operation" value="receipt" />
            <input type="hidden" name="subject" value={payment.folio} />
            <input type="hidden" name="kind" value={kind} />
            <button>Descargar comprobante</button>
          </form>
        {/if}
        {#if payment.status === "in_review"}
          {@render action(kind + "_approve", "Aprobar pago", payment.folio, false, true,
            "¿Acreditar " + money(payment.amount) + " para " + payment.people + (payment.people === 1 ? " persona? " : " personas? ") +
            (payment.group ? "Se emitirán códigos para " + (payment.ownerName ?? "la delegación") + ". Cópialos al terminar. El ensayo no envía correos." : "La asignación seguirá siendo independiente del pago."))}
          <p>Si registras una corrección, el pago seguirá en revisión. El ensayo no enviará un correo.</p>
          {@render action(kind + "_correction", "Registrar corrección", payment.folio, true)}
        {:else if payment.status === "approved"}
          {@render action(kind + "_refund", "Registrar reembolso", payment.folio, true, false,
            "¿Registrar la devolución de " + money(payment.amount) + "? Confirma que ya se realizó fuera del sistema." + (payment.group ? " Se invalidarán los códigos de este pago." : ""))}
        {/if}
      {/if}
    {:else if section === "configuracion"}
      {@const config = snapshot as Config}
      {@const setting = configRows(config).find(row => row.id === detail)}
      {#if detail === "faculty" || detail === "delegation"}
        {@const openNow = detail === "faculty" ? config.faculty.is_open : config.delegations.is_open}
        <form method="POST" use:enhance={submit} data-review={"¿" + (openNow ? "Cerrar" : "Abrir") + " la recepción pública de " + setting?.title + "?"}>
          <input type="hidden" name="operation" value={detail + "_open"} />
          <input type="hidden" name="open" value={String(!openNow)} />
          <button class="primary" disabled={busy}>{openNow ? "Cerrar" : "Abrir"} registro de {setting?.title}</button>
        </form>
      {:else if setting?.section === "Tarifa"}
        <form method="POST" use:enhance={submit} data-review="¿Guardar estos cambios en pesos mexicanos?">
          <input type="hidden" name="operation" value="tariffs" />
          <p>Escribe las tarifas en pesos mexicanos. Por ejemplo, 250.50. Se revisarán juntas antes de guardar.</p>
          {#each Object.entries({ individual: config.delegations.individual_amount, pair: config.delegations.pair_amount, faculty: config.faculty.unit_amount }) as [key, amount]}
            <label>{detailLabel[key]} (MXN)
              <input name={key + "_mxn"} inputmode="decimal" value={amount === null ? "" : (amount / 100).toFixed(2)} required />
            </label>
          {/each}
          <button class="primary" disabled={busy}>Guardar tarifas</button>
        </form>
      {:else if setting?.url}
        <p><a href={setting.url} target="_blank" rel="noreferrer">Abrir documento ↗</a></p>
      {/if}
    {:else if section === "delegaciones"}
      {@const group = (snapshot as Group[]).find(row => row.folio === detail)}
      {#if group}
        {@render groupInfo(group)}
        {#if !group.cancelled_at}
          <details><summary>Cancelar delegación oficial</summary>
            <p>Se cancelarán las inscripciones del grupo, se liberarán sus plazas y se invalidarán los códigos.</p>
            {@render action("faculty_cancel", "Cancelar delegación oficial", group.folio, true, false,
              "¿Cancelar " + group.contact.institution + "? Personas inscritas: " + group.registered + ". Códigos emitidos: " + group.codes_issued + ". Se liberarán las plazas.")}
          </details>
        {/if}
      {/if}
    {:else if section === "usuarios"}
      {@const account = (snapshot as Staff[]).find(row => row.id === detail)}
      {#if account && !account.self}
        <h3>Contraseña</h3>
        {#if recovery}
          <p role="status">Enlace privado de un solo uso. Compártelo únicamente con el titular. Se ocultará al cerrar.</p>
          <p class="subheading">El titular necesita acceso a la vista previa de Vercel. Si Vercel pide iniciar sesión, debe hacerlo y volver a abrir el enlace original.</p>
          <label>Enlace de recuperación<input readonly value={recovery} onfocus={event => event.currentTarget.select()} /></label>
        {:else if account.suspended}
          <p class="subheading">Restaura el acceso para generar un enlace de recuperación.</p>
        {:else}
          <form method="POST" use:enhance={submit} data-review="¿Generar un enlace privado para restablecer la contraseña?">
            <input type="hidden" name="operation" value="user" />
            <input type="hidden" name="action" value="recovery" />
            <input type="hidden" name="subject" value={account.id} />
            <button disabled={busy}>Generar enlace de recuperación</button>
          </form>
        {/if}
        <hr />
        <h3>Acceso al panel</h3>
        <form method="POST" use:enhance={submit} data-review={account.suspended ? "¿Restaurar el acceso de esta cuenta?" : "¿Suspender el acceso de esta cuenta al panel?"}>
          <input type="hidden" name="operation" value="user" />
          <input type="hidden" name="action" value={account.suspended ? "restore" : "suspend"} />
          <input type="hidden" name="subject" value={account.id} />
          <button disabled={busy}>{account.suspended ? "Restaurar acceso" : "Suspender acceso"}</button>
        </form>
        {#if account.suspended}
          <form method="POST" use:enhance={submit} data-review="¿Eliminar definitivamente esta cuenta de prueba? No podrás restaurarla.">
            <input type="hidden" name="operation" value="user" />
            <input type="hidden" name="action" value="delete" />
            <input type="hidden" name="subject" value={account.id} />
            <button class="delete-account" disabled={busy}>Eliminar cuenta</button>
          </form>
        {:else}
          <p class="subheading">Para eliminar esta cuenta, suspende primero su acceso.</p>
        {/if}
      {/if}
    {:else if section === "auditoria"}
      {@const event = (snapshot as Audit[]).find(row => String(row.id) === detail)}
      {#if event?.detail && Object.keys(event.detail).length}
        <dl>
          {#each Object.entries(event.detail) as [key, value]}
            {#if detailLabel[key]}
              <dt>{detailLabel[key]}</dt>
              <dd>{typeof value === "boolean" ? (value ? "Sí" : "No") :
                ["individual", "pair", "faculty"].includes(key) ? money(Number(value)) : value}</dd>
            {/if}
          {/each}
        </dl>
      {/if}
    {:else if section === "registros" || section === "espera" || section === "asignaciones"}
      {@const row = (snapshot as Registration[]).find(row => row.folio === detail)}
      {#if row}
        {@render registrationInfo(row)}
        {#if section === "espera"}
          <p>El seguimiento solo guarda una nota. La vacante sigue libre y no se enviará un correo.</p>
          {@render action("waitlist_note", "Registrar seguimiento de vacante", row.folio, true)}
        {:else if !row.cancelled && section === "registros"}
          <details><summary>Cancelar registro</summary>
            {@render action("cancel", "Cancelar registro", row.folio, true, false,
              "¿Cancelar la inscripción de " + row.people.join(" y ") + "? Se liberará cualquier plaza y se invalidarán los códigos asociados.")}
          </details>
        {:else if !row.cancelled && section === "asignaciones" && row.status === "approved"}
          {@const needsReason = row.confirmed || (destination && !row.preferences.some(pref => pref.ids.includes(destination)))}
          <form method="POST" class="staging-action" use:enhance={submit}
            data-review={"¿Guardar " + optionLabel(destination) + "? " +
              (row.representation ? "Se liberará " + optionLabel(row.representation) + ". " : "") +
              (row.confirmed ? "La asignación seguirá confirmada." : "Quedará pendiente de aprobación.")}>
            <input type="hidden" name="operation" value="reserve" />
            <input type="hidden" name="subject" value={row.folio} />
            <label>Representación
              <select name="representation" required bind:value={destination}>
                <option value="">Selecciona una representación</option>
                {#each (assignmentStatus?.options ?? []).filter(option => option.id !== row.representation) as option (option.id)}
                  <option value={option.id}>{option.committee} · {option.name}</option>
                {/each}
              </select>
            </label>
            <label>Motivo de excepción o reasignación {needsReason ? "(obligatorio)" : "(opcional)"} <input name="reason" required={!!needsReason} maxlength="500" /></label>
            <button disabled={busy}>{row.representation ? "Reasignar" : "Reservar"}</button>
          </form>
          {#if row.representation && !row.confirmed}
            {#if destination}<p role="status">Guarda la nueva reserva o vuelve a la opción inicial para confirmar la actual.</p>{/if}
            {@render action("confirm", "Confirmar asignación", row.folio, false, true,
              "¿Confirmar la reserva actual de " + optionLabel(row.representation) + " para " + row.people.join(" y ") + "?")}
          {/if}
        {/if}
      {/if}
    {/if}
  </dialog>
{/if}

<style>
  dialog .delete-account { color: #a02235; border-color: currentColor; }
  dialog { overflow-wrap: anywhere; }
  dialog > form { margin-block: .75rem; }
  .staging-action { display: flex; flex-wrap: wrap; align-items: end; gap: .75rem; }
</style>
