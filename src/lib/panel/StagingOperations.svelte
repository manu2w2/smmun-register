<script lang="ts">
  import { onMount, tick } from "svelte";
  import { enhance, type SubmitFunction } from "$app/forms";
  import { afterNavigate, invalidateAll } from "$app/navigation";
  import { navigating, page } from "$app/state";
  import OfficialGroupForm from "./OfficialGroupForm.svelte";
  import RunHistory from "./RunHistory.svelte";
  import RegistrationSettings from "./RegistrationSettings.svelte";
  import SettingsMenu from "./SettingsMenu.svelte";
  import Finance from "./Finance.svelte";
  import Listing from "./Listing.svelte";
  import Overview from "./Overview.svelte";
  import StagingManualEntry from "./StagingManualEntry.svelte";
  import {
    assignmentLabel, auditLabel, committeeLabel, configRows, dateLabel, exportTable, money, paymentStatus, periodLabels, pesosToCents,
    roleNames, stagingTable, titleFor, type AssignmentStatus, type Audit, type Catalog, type Config, type Group,
    type OverviewSnapshot, type PaymentLists, type Registration, type Staff,
  } from "./staging-presentation";
  import { reserveManualSubmission } from "./manual-submission";
  import type { Section } from "./navigation";

  let { permissions, section, editionName, recoveryOnly, snapshot, assignments, manualSettings, people, requestId, operatorId, notice, clearNotice }: {
    permissions: { administration: boolean; finance: boolean; cleanup?: {
      edition: string; registrations: number; groups: number; payments: number;
    } | null };
    section: Section; editionName: string; recoveryOnly: boolean; snapshot: unknown; assignments: unknown;
    manualSettings: unknown; people: number; requestId: string; operatorId?: string; notice?: HTMLParagraphElement;
    clearNotice: () => void;
  } = $props();
  const table = $derived(stagingTable(section, recoveryOnly ? [] : snapshot));
  import AssignmentDesk from "./AssignmentDesk.svelte";
  import type { Desk } from "./assignments";
  const assignmentStatus = $derived(assignments as AssignmentStatus | null);
  const summary = $derived((section === "resumen" ? snapshot : null) as OverviewSnapshot | null);
  const optionsById = $derived(new Map(assignmentStatus?.options.map(option => [option.id, option])));
  const missingRepresentation = "Representación fuera del catálogo";
  function optionLabel(id: string) {
    const option = optionsById.get(id);
    return option ? committeeLabel(option.committee) + " · " + option.name : missingRepresentation;
  }
  const catalog = $derived(section === "catalogo" ? snapshot as Catalog : null);
  const paymentLists = $derived(section === "finanzas" ? snapshot as PaymentLists : null);
  let dialog = $state<HTMLDialogElement>();
  let detail = $state("");
  let message = $state("");
  let recovery = $state("");
  let busy = $state(false);
  const manualStorage = $derived("manual/" + operatorId + "/" + section);
  let pending = $state("");
  let manualKey = $derived(requestId);
  let settings = $derived(manualSettings);
  const creatingGroup = $derived(section === "delegaciones" && detail === "official");
  const needsSettings = $derived.by(() => {
    if (detail === "manual") return Array.isArray(settings) && settings.some(({ status }) =>
      !status || status.versionsReady === false ||
      (status.open && (!status.privacyUrl || (status.paymentRequired && status.amount == null))));
    const faculty = settings as Config["faculty"] | null;
    return creatingGroup && (!faculty?.consentReady || !faculty.unit_amount || !faculty.privacy_url);
  });

  $effect(() => {
    const name = manualStorage;
    pending = "";
    if (section !== "registros" && section !== "delegaciones") return;
    function restorePending(event?: PageTransitionEvent) {
      try {
        const stored = sessionStorage.getItem(name) ?? "";
        if (event && stored) clearNotice();
        if (event && pending && pending !== stored) {
          if (detail === "manual" || creatingGroup) close();
          manualKey = crypto.randomUUID();
        }
        pending = stored;
      } catch { /* Conserva la referencia en memoria si el navegador bloquea la lectura. */ }
    }
    restorePending();
    window.addEventListener("pageshow", restorePending);
    return () => window.removeEventListener("pageshow", restorePending);
  });

  let refreshing = $state(false);
  let dirty = $state(false);
  let participant = $state(0);
  const detailLabel: Record<string, string> = {
    reason: "Motivo", previous_representation: "Representación anterior", representation: "Representación",
    open: "Recepción abierta", state: "Estado de recepción", participant: "Participante", individual: "Individual",
    pair: "Codelegación", faculty: "Faculty por persona",
  };
  const selected = $derived(table.rows.find(row => row.id === detail));

  const showDetail = $derived(!recoveryOnly && (!!selected || creatingGroup ||
    detail === "account" || (detail === "cleanup" && section === "usuarios" && !!permissions.cleanup) ||
    (detail === "manual" && !!manualSettings)));
  const payment = $derived(paymentLists && [...paymentLists.faculty, ...paymentLists.participants].find(row => row.folio === detail));
  const title = $derived(payment ? payment.ownerName || (payment.group ? "Pago colectivo" : "Pago individual") : selected?.cells[0]);

  afterNavigate(() => {
    const params = page.url.searchParams;
    if (section === "finanzas" || section === "asignaciones") { close(); return; }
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
    recovery = "";
    dirty = false;
    participant = 0;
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
    const manual = operation === "manual" || operation === "manual_faculty";
    const storage = manualStorage;
    const reference = String(formData.get("requestId"));
    if (manual) clearNotice();
    if (manual && !formData.has("lookup")) {
      if (pending) { cancel(); return; }
      try {
        const existing = reserveManualSubmission(sessionStorage, storage, reference);
        if (existing) {
          pending = existing;
          message = "Consulta el estado del alta anterior antes de enviar otra.";
          dialog?.scrollTo(0, 0);
          cancel();
          return;
        }
        pending = reference;
      } catch {
        message = "No se envió el alta. Para guardar la referencia de recuperación, permite el almacenamiento del sitio o libera espacio y vuelve a intentarlo.";
        dialog?.scrollTo(0, 0);
        cancel();
        return;
      }
    }
    busy = true;
    message = "";
    return async ({ result, update }) => {
      try {
        if (manual || operation === "manual_settings") {
          const current = () => storage === manualStorage && (!manual || pending === reference);
          const forgetReference = () => {
            try {
              if (sessionStorage.getItem(storage) === reference) sessionStorage.removeItem(storage);
            } catch { /* Almacenamiento bloqueado. */ }
          };
          if (!formElement.isConnected || !current()) return;
          if (result.type === "redirect") return await update();
          if (result.type === "failure" && result.data?.accountChanged) {
            close();
            if (manual && !formData.has("lookup")) forgetReference();
            await update();
            await invalidateAll();
            return;
          }
          if (operation === "manual_settings") {
            if (result.type === "success" && result.data && "manualSettings" in result.data) {
              settings = result.data.manualSettings;
              message = needsSettings ? "Aún faltan requisitos. Revisa los avisos del formulario."
                : "Requisitos actualizados. Revisa los datos antes de confirmar.";
            } else {
              message = "No se pudieron actualizar los requisitos. Vuelve a intentarlo.";
            }
            dialog?.scrollTo(0, 0);
            return;
          }
          if (result.type === "success") {
            // Refresh may redirect to sign-in or unmount the panel before the folio appears.
            await update();
            if (!formElement.isConnected || !current()) return;
            close();
            await tick();
            await new Promise(requestAnimationFrame);
            if (!current() || navigating.to || document.visibilityState !== "visible" ||
                !notice?.isConnected || !result.data?.message || notice.textContent !== result.data.message) return;
            notice.scrollIntoView({ block: "nearest" });
          } else if (result.type !== "failure" || result.data?.rejected !== true) {
            message = result.type === "failure" && typeof result.data?.message === "string"
              ? result.data.message : "No se pudo confirmar el alta. Consulta el estado antes de volver a enviarla.";
            dialog?.scrollTo(0, 0);
            return;
          }
          forgetReference();
          pending = "";
          manualKey = crypto.randomUUID();
          if (result.type === "success") return;
          if (result.data && "manualSettings" in result.data) settings = result.data.manualSettings;
        }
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

{#snippet lookup()}
  <form method="POST" use:enhance={submit}>
    <input type="hidden" name="operation" value={section === "registros" ? "manual" : "manual_faculty"} />
    <input type="hidden" name="requestId" value={pending} />
    <input type="hidden" name="operatorId" value={operatorId} />
    <input type="hidden" name="lookup" value="true" />
    Alta pendiente de confirmación.
    <button type="submit" disabled={busy}>Consultar estado</button>
  </form>
{/snippet}

{#if !showDetail && (section === "registros" || section === "delegaciones")}
  {#if message}<p class="notice" role="alert">{message}</p>{/if}
  {#if pending}{@render lookup()}{/if}
{/if}

{#snippet action(operation: string, label: string, subject = "", reason = false, primary = false, review = "")}
  <form method="POST" class="staging-action" use:enhance={submit} data-review={review}>
    <input type="hidden" name="operation" value={operation} />
    <input type="hidden" name="subject" value={subject} />
    {#if reason}<label>Motivo <input name="reason" required maxlength="500" /></label>{/if}
    <button class:primary disabled={busy}>{label}</button>
  </form>
{/snippet}

{#snippet registrationInfo(row: Registration)}
    <p>{row.people.join(" · ")} · {dateLabel(row.received)}</p>
    {@const assignedOption = row.representation ? optionsById.get(row.representation) : undefined}
    <p>
      {assignmentLabel(row)}
      {#if assignedOption} · {committeeLabel(assignedOption.committee)} · {assignedOption.name}
      {:else if row.representation && assignmentStatus} · {missingRepresentation}{/if}
    </p>
    <details>
      <summary>Preferencias declaradas</summary>
      {#if row.preferences.length}
        {#if !assignmentStatus}<p role="status">No se pudieron consultar los nombres de las representaciones.</p>{/if}
        <ol>
          {#each row.preferences as preference (preference.committee)}
            <li>
              <strong>{committeeLabel(preference.committee)}</strong>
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
    {#each group.requests ?? [] as request (request.id)}
      <p>{request.kind === "initial" ? "Alta" : "Ampliación"} · {paymentStatus[request.payment_status]} · {request.roster.join(", ")}</p>
    {/each}
{/snippet}

{#snippet listing()}
  <Listing {section} title={titleFor[section]} {table} onSelect={open} csv
    onExport={(rows) => exportTable(section, table.columns, rows)}>
    {#snippet tools()}
      {#if section === "registros" && manualSettings}
        <button class="primary" type="button" onclick={() => open("manual")}>Alta manual</button>
      {:else if section === "delegaciones"}
        <button class="primary" type="button" onclick={() => open("official")}>Crear delegación oficial</button>
      {:else if section === "usuarios"}
        {#if permissions.cleanup}
          <button type="button" onclick={() => open("cleanup")}>Limpiar registros</button>
        {/if}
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
{:else if section === "finanzas" && paymentLists}
  {@const receipts = new Set([...paymentLists.faculty, ...paymentLists.participants].filter(p => p.receipt).map(p => p.folio))}
  <Finance {table} demo={false} canFinance={permissions.finance} hasReceipt={id => receipts.has(id)}
    hasPlacement={id => paymentLists?.participants.some(p => p.folio === id && !!p.registration?.representation) ?? false} onRecord={open} />
{:else if section === "configuracion"}
  <SettingsMenu canOpen={permissions.administration} config={snapshot as Config} {table} onSelect={open} />
{:else if section === "asignaciones"}
  <AssignmentDesk data={assignments as Desk} />
{:else if !recoveryOnly}
  {#if catalog}
    <section class="card">
      <header>
        <div>
          <h2>Sincronización del catálogo</h2>
          <p>Edición {editionName} · {catalog.schedule?.active ? "Programada cada 20 minutos" :
            catalog.schedule ? "Programación pausada" : "Sincronización manual"}</p>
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
  {@render listing()}
{/if}

{#if showDetail}
  <dialog bind:this={dialog} use:showDialog onclose={close} oncancel={requestClose}
    oninput={() => dirty = true} aria-labelledby="staging-detail">
    <div class="dialog-head">
      <h2 id="staging-detail">{title ?? ({ cleanup: "Limpiar registros", official: "Crear delegación oficial", manual: "Alta manual", account: "Crear cuenta" }[detail] ?? "")}</h2>
      <button type="button" class="iconbtn" disabled={busy} onclick={requestClose} aria-label="Cerrar detalle">×</button>
    </div>
    {#if message}<p class="notice" role="alert">{message}</p>{/if}
    {#if busy}<p class="panel-loading" role="status">Procesando solicitud…</p>{/if}
    {#if payment}
      <p class="subheading">Expediente · Folio {payment.group ?? payment.folio}</p>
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
                {#each registration.people as name, index (index)}<option value={index}>{name}</option>{/each}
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
    {#if payment}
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
      <button type="button" onclick={close}>Volver al pago</button>
    {:else if selected && section !== "configuracion"}
      <dl>
        {#each table.columns.slice(1) as column, i (column)}
          <dt>{column}</dt><dd>{selected.cells[i + 1]}</dd>
        {/each}
      </dl>
    {/if}
    {#if !pending && (detail === "manual" || creatingGroup)}
      <form method="POST" use:enhance={submit}>
        <input type="hidden" name="operation" value="manual_settings" />
        <input type="hidden" name="operatorId" value={operatorId} />
        <button type="submit" disabled={busy}>Actualizar requisitos</button>
      </form>
    {/if}
    {#if creatingGroup}
      {#if pending}{@render lookup()}{/if}
      <div hidden={!!pending}><OfficialGroupForm settings={settings as Config["faculty"] | null} {submit} {busy} {operatorId} requestId={manualKey} /></div>
    {:else if detail === "manual"}
      {#if pending}{@render lookup()}{/if}
      <div hidden={!!pending}>{#key people}<StagingManualEntry {settings} count={people} {operatorId} requestId={manualKey} {submit} {busy} />{/key}</div>
    {:else if detail === "cleanup" && permissions.cleanup}
      {@const preview = permissions.cleanup}
      <p><strong>Esta acción es irreversible.</strong> Se eliminarán {preview.registrations} registros,
        {preview.groups} delegaciones oficiales y {preview.payments} solicitudes de pago de faculty.</p>
      <p>También se eliminarán asignaciones, códigos, pagos, historial de los expedientes y correos pendientes.
        Los comprobantes se retirarán por lotes cuando tengan más de una hora. Los correos enviados no se pueden retirar.</p>
      <p>Se conservan el catálogo, las tarifas, las cuentas y la configuración. Cierra ambos formularios antes de continuar.</p>
      <form method="POST" use:enhance={submit} data-review="¿Eliminar definitivamente todos los registros de esta edición?">
        <input type="hidden" name="operation" value="clear_registrations" />
        <input type="hidden" name="operatorId" value={operatorId} />
        <input type="hidden" name="preview" value={JSON.stringify(preview)} />
        <label>Escribe <strong>BORRAR {preview.edition}</strong> para confirmar
          <input name="confirmation" required autocomplete="off" spellcheck="false" />
        </label>
        <button type="submit" disabled={busy}>Eliminar registros definitivamente</button>
      </form>
    {:else if detail === "account"}
      <form method="POST" use:enhance={submit}>
        <input type="hidden" name="operation" value="user" />
        <input type="hidden" name="action" value="create" />
        <label>Correo electrónico <input name="alias" type="email" maxlength="254" required /></label>
        <label>Rol
          <select name="role">{#each Object.entries(roleNames) as [id, name] (id)}<option value={id}>{name}</option>{/each}</select>
        </label>
        <button class="primary" disabled={busy}>Crear cuenta</button>
      </form>
    {:else if section === "configuracion"}
      {@const config = snapshot as Config}
      {@const setting = configRows(config).find(row => row.id === detail)}
      {#if setting?.section === "Tarifa"}
        <form method="POST" use:enhance={submit} data-review="¿Guardar estos cambios en pesos mexicanos?">
          <input type="hidden" name="operation" value="tariffs" />
          <input type="hidden" name="operatorId" value={operatorId} />
          <input type="hidden" name="expected" value={config.revision} />
          <p>Escribe las tarifas en pesos mexicanos. Por ejemplo, 250.50. Se revisarán juntas antes de guardar.</p>
          {#each Object.entries({ individual: config.delegations.individual_amount, pair: config.delegations.pair_amount, faculty: config.faculty.unit_amount }) as [key, amount] (key)}
            <label>{detailLabel[key]} (MXN)
              <input name={key + "_mxn"} inputmode="decimal" value={amount === null ? "" : (amount / 100).toFixed(2)} required />
            </label>
          {/each}
          <button class="primary" disabled={busy}>Guardar tarifas</button>
        </form>
      {:else if setting}
        <RegistrationSettings {config} {operatorId} setting={setting.id} editable={permissions.administration} {busy} {submit} />
      {/if}
    {:else if section === "delegaciones"}
      {@const group = (snapshot as Group[]).find(row => row.folio === detail)}
      {#if group}
        {@render groupInfo(group)}
        {#if permissions.finance && !group.cancelled_at}
          <details><summary>Cancelar delegación oficial</summary>
            <p>Se cancelarán las inscripciones del grupo, se liberarán sus plazas y se invalidarán los códigos.</p>
            {@render action("faculty_cancel", "Cancelar delegación oficial", group.folio, true, false,
              "¿Cancelar " + group.contact.institution + "? Personas inscritas: " + group.registered + ". Códigos emitidos: " + group.codes_issued + ". Se liberarán las plazas.")}
          </details>
        {/if}
      {/if}
    {:else if section === "usuarios"}
      {@const account = (snapshot as Staff[]).find(row => row.id === detail)}
      {#if account?.canRecover}
        <h3>Contraseña</h3>
        {#if recovery}
          <p role="status">Enlace privado de un solo uso. Compártelo únicamente con el titular. Se ocultará al cerrar.</p>
          <label>Enlace de recuperación<input readonly value={recovery} onfocus={event => event.currentTarget.select()} /></label>
        {:else}
          <form method="POST" use:enhance={submit} data-review="¿Generar un enlace privado para restablecer la contraseña?">
            <input type="hidden" name="operation" value="user" />
            <input type="hidden" name="action" value="recovery" />
            <input type="hidden" name="subject" value={account.id} />
            <button disabled={busy}>Generar enlace para restablecer contraseña</button>
          </form>
        {/if}
      {/if}
      {#if account?.canManage && !account.self}
        {#if account.canRecover}<hr />{/if}
        <h3>Acceso al panel</h3>
        <form method="POST" use:enhance={submit} data-review={account.suspended ? "¿Restaurar el acceso de esta cuenta?" : "¿Suspender el acceso de esta cuenta al panel?"}>
          <input type="hidden" name="operation" value="user" />
          <input type="hidden" name="action" value={account.suspended ? "restore" : "suspend"} />
          <input type="hidden" name="subject" value={account.id} />
          <button disabled={busy}>{account.suspended ? "Restaurar acceso" : "Suspender acceso"}</button>
        </form>
        {#if account.suspended}
          <form method="POST" use:enhance={submit} data-review="¿Eliminar definitivamente esta cuenta? No podrás restaurarla.">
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
          {#each Object.entries(event.detail) as [key, value] (key)}
            {#if detailLabel[key]}
              <dt>{detailLabel[key]}</dt>
              <dd>{typeof value === "boolean" ? (value ? "Sí" : "No") :
                key === "state" ? periodLabels[value as keyof typeof periodLabels] :
                ["individual", "pair", "faculty"].includes(key) ? money(Number(value)) : value}</dd>
            {/if}
          {/each}
        </dl>
      {/if}
    {:else if section === "registros" || section === "espera"}
      {@const row = (snapshot as Registration[]).find(row => row.folio === detail)}
      {#if row}
        {@render registrationInfo(row)}
        {#if section === "espera"}
          <p>El seguimiento solo guarda una nota. La vacante sigue libre y no se enviará un correo.</p>
          {@render action("waitlist_note", "Registrar seguimiento de vacante", row.folio, true)}
        {:else if permissions.finance && !row.cancelled && section === "registros"}
          <details><summary>Cancelar registro</summary>
            {@render action("cancel", "Cancelar registro", row.folio, true, false,
              "¿Cancelar la inscripción de " + row.people.join(" y ") + "? Se liberará cualquier plaza y se invalidarán los códigos asociados.")}
          </details>
        {/if}
        {#if section === "registros" && permissions.administration}
          <details>
            <summary>Más opciones</summary>
            <form method="POST" use:enhance={submit} data-review={"¿Eliminar definitivamente el registro completo de " + row.people.join(" y ") + "? Esta acción es irreversible."}>
              <input type="hidden" name="operation" value="delete_registration" />
              <input type="hidden" name="subject" value={row.folio} />
              <p>Se eliminarán los datos de inscripción, el estado del pago y la asignación. Se invalidarán los códigos asociados. No se hará un reembolso.</p>
              <label>Escribe el folio <strong>{row.folio}</strong> para confirmar
                <input name="confirmation" required autocomplete="off" pattern={row.folio} />
              </label>
              <button disabled={busy} type="submit">Eliminar registro completo</button>
            </form>
          </details>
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
