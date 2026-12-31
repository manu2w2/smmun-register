<script lang="ts">
  import { afterNavigate, invalidateAll, replaceState } from "$app/navigation";
  import { deserialize } from "$app/forms";
  import { page } from "$app/state";
  import { onMount, tick } from "svelte";
  import { panelLink } from "./links";
  import { canBatch, catalog, mailStates, type Desk, type Operation, type Simulation } from "./assignments";
  import { auditLabel, committeeLabel, dateLabel, exportTable, paymentStatus, rankSummary, stagingTable } from "./staging-presentation";
  import Listing from "./Listing.svelte";
  import RunHistory from "./RunHistory.svelte";

  let { data, simulate }: { data: Desk; simulate?: Simulation } = $props();
  const filters = [
    ["Elegibles", "cola", "Elegible"], ["Por confirmar", "estado", "Pendiente de aprobación"],
    ["Confirmadas", "estado", "Confirmada"], ["Revisión manual", "cola", "Revisión manual"],
    ["En espera", "cola", "En espera"],
  ];
  const inventory = $derived(catalog(data));
  const groups = $derived([...inventory.groups.values()]);
  const table = $derived.by(() => {
    const result = stagingTable("asignaciones", data.rows);
    result.columns.splice(4, 0, "Comité y representación");
    result.rows.forEach((item, i) => {
      const seat = data.rows[i].representation;
      item.cells.splice(4, 0, seat ? inventory.label(seat) : "—");
    });
    return result;
  });
  const candidates = $derived(data.rows.filter(canBatch));
  const pending = $derived(candidates.filter(r => !r.checked).length);
  const run = $derived(data.runs[0]);
  const unresolved = $derived(data.rows.filter(r => !r.representation && !r.cancelled && run?.missed?.includes(r.folio)));
  let opener: HTMLElement | null = null;
  let selected = $state("");
  let queue = $state<string[]>([]);
  let reviewingMissed = $state(false);
  let editing = $state(false);
  let busy = $state(false);
  let message = $state("");
  let committee = $state("");
  let query = $state("");
  let destination = $state("");
  let reason = $state("");
  const row = $derived(data.rows.find(r => r.folio === selected));
  const available = $derived(row ? inventory.choices(row) : []);
  const choices = $derived(available.filter(o => (!committee || o.committee === committee)
    && inventory.label(o.id).toLowerCase().includes(query.trim().toLowerCase())));
  const next = $derived(queue.find(id => data.rows.some(r => r.folio === id && !r.cancelled &&
    (reviewingMissed ? !r.representation : r.representation && !r.confirmed))));
  const rank = (id: string) => (row?.preferences.findIndex(p => p.ids.includes(id)) ?? -1) + 1;
  function show(node: HTMLDialogElement) { node.showModal(); return () => node.close(); }
  function reset() {
    editing = false;
    destination = committee = query = reason = "";
  }
  function open(id: string, visible = table.rows) {
    reset();
    opener = document.activeElement instanceof HTMLButtonElement ? document.activeElement : null;
    reviewingMissed = false;
    selected = id;
    message = "";
    const index = visible.findIndex(item => item.id === id);
    queue = visible.slice(index + 1).concat(visible.slice(0, Math.max(0, index))).map(item => item.id);
  }
  function syncSelection() { open(page.url.searchParams.get("folio") ?? ""); }
  onMount(syncSelection);
  afterNavigate(syncSelection);
  function close() {
    if (busy || ((reason.trim() || destination) && !window.confirm("¿Descartar el cambio sin guardar?"))) return;
    if (page.url.searchParams.has("folio")) {
      const url = new URL(page.url.href);
      url.searchParams.delete("folio");
      replaceState(url, page.state);
    }
    const trigger = opener;
    selected = "";
    reset();
    void tick().then(() => (trigger?.isConnected ? trigger : document.getElementById("listing-search"))?.focus());
  }
  function advance() {
    if (!next) return close();
    if ((reason.trim() || destination) && !window.confirm("¿Descartar el cambio sin guardar?")) return;
    selected = next;
    if (page.url.searchParams.has("folio")) {
      const url = new URL(page.url.href);
      url.searchParams.set("folio", selected);
      replaceState(url, page.state);
    }
    queue = queue.filter(id => id !== selected);
    reset();
    message = "";
  }
  async function save(operation: Operation, advanceAfter = false) {
    if (busy) return;
    const target = row;
    const cancelling = operation === "cancel_assignment";
    const label = cancelling
      ? target?.people.join(" y ") + "\n¿Cancelar la confirmación de " + inventory.label(target?.representation ?? "")
        + "? La plaza seguirá reservada y quedará pendiente de aprobación. No se enviará ningún aviso."
      : operation === "batch"
      ? "¿Procesar " + candidates.length + " expedientes de toda la bandeja? Solo se reservarán plazas. No se enviarán correos."
      : target?.people.join(" y ") + "\n" + (operation === "confirm"
        ? "¿Confirmar " + inventory.label(target?.representation ?? "") + "?"
        : (target?.representation ? "Se liberará " + inventory.label(target.representation) + ". " : "")
          + "¿Guardar " + inventory.label(destination) + "?")
        + (operation === "confirm" || target?.confirmed ? " Se notificará a cada dirección distinta." : " Quedará pendiente de confirmación.");
    if (!window.confirm(label)) return;
    busy = true;
    message = "";
    try {
      if (simulate) simulate(operation, target, destination, reason.trim());
      else {
        const body = new FormData();
        body.set("operation", operation);
        body.set("subject", target?.folio ?? "");
        if (target?.representation) body.set("expected", target.representation);
        if (cancelling || operation === "reserve") body.set("wasConfirmed", String(!!target?.confirmed));
        if (operation === "reserve") {
          body.set("representation", destination);
          body.set("reason", reason.trim());
        }
        const response = await fetch(panelLink("asignaciones"), {
          method: "POST", body, headers: { accept: "application/json", "x-sveltekit-action": "true" },
        });
        const result = deserialize(await response.text());
        await invalidateAll();
        if (result.type !== "success") {
          reset();
          message = result.type === "failure" ? String(result.data?.message) : "Revisa tu sesión y vuelve a abrir la ficha.";
          return;
        }
      }
      reset();
      await tick();
      if (advanceAfter) advance();
      message = cancelling ? "La representación queda pendiente de aprobación." : operation === "batch" ? "Lote procesado." : operation === "confirm"
        ? "Asignación confirmada para " + target?.people.join(" y ") + "." : target?.confirmed
          ? "Representación actualizada. La asignación sigue confirmada." : "Reserva guardada. Falta confirmar la asignación.";
    } catch {
      message = "No se pudo verificar el resultado. Actualiza la bandeja antes de reintentar.";
    } finally {
      busy = false;
    }
  }
</script>

<nav aria-label="Filtrar asignaciones">
  {#each filters as [name, key, value] (name)}
    <a class="card" href={panelLink("asignaciones", { [key]: value })} data-sveltekit-reload="false">
      {name}<strong>{table.rows.filter(item => item.tags[key] === value).length}</strong>
    </a>
  {/each}
</nav>
<section class="card">
  <header>
    <div><h2>Próximo lote</h2>
      <p>{pending} de 10 nuevos para el lote automático · {candidates.length} para revisión por lote manual</p>
      {#if simulate}<small>Simulación por orden de preferencia. Sin envíos reales.</small>{/if}
    </div>
    <button class="primary" disabled={busy || !candidates.length} onclick={() => save("batch")}>Asignar registros pendientes</button>
  </header>
  {#if !row && message}<p role="status">{message}</p>{/if}
  {#if run}
    <p class="summary"><strong>Lote {run.id}</strong> · {run.examined} revisados · {run.placed} {run.placed === 1 ? "propuesta" : "propuestas"}
      {#if run.ranks} · {rankSummary(run.ranks)}{/if}
      · {run.examined - run.placed} sin plaza
      {#if unresolved.length}
        <button class="textbtn" onclick={() => {
          open(unresolved[0].folio);
          reviewingMissed = true;
          queue = unresolved.slice(1).map(r => r.folio);
        }}>Revisar sin plaza ({unresolved.length})</button>
      {/if}
    </p>
  {/if}
  <RunHistory assignments={{pending, options: data.options, runs: data.runs}} committees={groups} />
</section>
<Listing section="asignaciones" title="Bandeja de asignaciones" {table} onSelect={open} csv
  onExport={rows => exportTable("asignaciones", table.columns, rows)} />

{#if row}
  {#key row.folio}
    {@const current = inventory.seats.get(row.representation ?? "")}
    {@const needsReason = row.confirmed || !rank(destination)}
    <dialog {@attach show} aria-labelledby="assignment-heading" oncancel={event => { event.preventDefault(); close(); }}>
      <header>
        <h2 id="assignment-heading">{row.people.join(" y ")}</h2>
        <button disabled={busy} onclick={close}>Cerrar</button>
      </header>
      <small>{row.folio} · {row.people.length === 2 ? "Codelegación" : "Individual"} · Pago {paymentStatus[row.status ?? ""] ?? "no registrado"}</small>
      {#if message}<p role="status" class="notice">{message}</p>{/if}
      <div class="summary">
        <strong>{row.cancelled ? "Registro cancelado" : row.confirmed ? "Confirmada" : row.representation ? "Pendiente de aprobación" : "Sin asignar"}</strong>
        {#if current}
          <h3>{committeeLabel(current.committee)} · {current.name}</h3>
          {inventory.groups.get(current.committee.toLowerCase())?.people} / 45 personas ·
          {rank(current.id) ? "Preferencia " + rank(current.id) : "Fuera de preferencias"}
        {/if}
      </div>
      {#if !row.cancelled && row.status === "approved"}
        {#if editing || !row.representation}
          <form onsubmit={event => {event.preventDefault(); void save("reserve");}}>
            <label>Comité
              <select bind:value={committee} onchange={() => destination = ""}>
                <option value="">Todos con cupo compatible</option>
                {#each [...new Set(available.map(o => o.committee))] as name (name)}
                  <option value={name}>{committeeLabel(name)} · {inventory.groups.get(name.toLowerCase())?.people} / 45</option>
                {/each}
              </select>
            </label>
            <label>Buscar representación
              <input type="search" bind:value={query} oninput={() => destination = ""} />
            </label>
            <label>Representación · {choices.length} disponibles
              <select required bind:value={destination}>
                <option value="">Selecciona una plaza libre</option>
                {#each choices as o (o.id)}
                  <option value={o.id}>{inventory.label(o.id)}{(o.capacity ?? 1) > 1 ? ` (${inventory.remaining(o.id)}/${o.capacity} plazas libres)` : ""} · {rank(o.id) ? "Preferencia " + rank(o.id) : "Fuera de preferencias"}</option>
                {/each}
              </select>
            </label>
            {#if !choices.length}<p>Sin plazas compatibles. Revisa el comité, la búsqueda y el cupo.</p>{/if}
            {#if destination}
              <label>Motivo {needsReason ? "(obligatorio)" : "(opcional)"}
                <input required={!!needsReason} maxlength="500" bind:value={reason} />
              </label>
            {/if}
            <div class="actions">
              <button class="primary" disabled={busy || !destination || (needsReason && !reason.trim())}>
                {row.confirmed ? "Guardar cambio y notificar" : "Reservar"}
              </button>
              {#if reviewingMissed && next}<button disabled={busy} type="button" onclick={advance}>Revisar después</button>{/if}
              {#if editing}<button disabled={busy} type="button" onclick={reset}>Cancelar cambio</button>{/if}
            </div>
          </form>
        {:else}
          <div class="actions">
            {#if !row.confirmed}
              <button disabled={busy} class="primary" onclick={() => save("confirm")}>Confirmar asignación</button>
              {#if next}<button disabled={busy} onclick={() => save("confirm", true)}>Confirmar y siguiente</button>{/if}
              <button disabled={busy} onclick={advance}>Revisar después</button>
            {/if}
            <button disabled={busy} onclick={() => editing = true}>Cambiar representación</button>
            {#if row.confirmed}
              <button disabled={busy} onclick={() => save("cancel_assignment")}>Cancelar asignación</button>
            {/if}
          </div>
        {/if}
      {:else if !row.cancelled}<p>Finanzas debe aprobar el pago antes de reservar una plaza.</p>{/if}
      <h3>Preferencias originales</h3>
      {#each row.preferences as pref, i (pref.committee)}
        <strong>{i + 1}. {committeeLabel(pref.committee)}</strong>
        {#each pref.ids as id (id)}
          <div class="line">{inventory.seats.get(id)?.name ?? "Fuera del catálogo"}<span class="pill">{inventory.availability(row, id)}</span></div>
        {/each}
      {:else}<p>Sin preferencias registradas.</p>{/each}
      <h3>Correos de asignación</h3>
      {#each data.mail.filter(item => item.folio === selected) as job, i (i)}
        <p>{job.recipient} · <strong>{mailStates[job.state]}</strong><br />
          <small>{inventory.label(job.seat)} · {dateLabel(job.at)}</small></p>
      {:else}<p>{row.confirmed ? "Sin envíos registrados." : "La reserva no envía correos. Al confirmar se avisa a cada dirección distinta."}</p>{/each}
      {#if !simulate}<button disabled={busy} onclick={() => invalidateAll()}>Actualizar estado</button>{/if}
      <details><summary>Historial de cambios</summary>
        {#each data.changes.filter(item => item.folio === selected) as change, i (i)}
          <p>{dateLabel(change.at)} · {auditLabel(change.action)}
            {#if change.previous && change.previous !== change.seat}{inventory.label(change.previous)} → {/if}
            {inventory.label(change.seat)} {change.reason ?? ""}</p>
        {:else}<p>Sin cambios manuales.</p>{/each}
      </details>
    </dialog>
  {/key}
{/if}

<style>
  nav, .actions, .line { display:flex; gap:.6rem; flex-wrap:wrap; align-items:center; }
  nav a.card { flex:1 1 8rem; padding:.85rem 1rem; text-decoration:none; color:inherit; font-size:.9rem; }
  nav a:hover, nav a:focus-visible { border-color:var(--brand-blue); }
  nav strong { display:block; font-size:1.55rem; font-variant-numeric:tabular-nums; }
  .line { justify-content:space-between; margin:.35rem 0; }
  .summary { padding:.85rem; margin-block:1rem; border-left:3px solid var(--brand-blue); background:color-mix(in srgb,var(--brand-blue) 7%,transparent); }
  dialog { overflow-wrap:anywhere; }
  dialog h3, details { margin:1rem 0 .5rem; }
  .summary h3 { margin:.25rem 0; }
  form, label { display:grid; gap:.55rem; min-width:0; }
  select, input { width:100%; min-width:0; }
  dialog p { margin-block:.6rem; }
</style>
