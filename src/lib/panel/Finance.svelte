<script lang="ts">
  import { onMount, tick } from "svelte";
  import { replaceState, afterNavigate } from "$app/navigation";
  import { page } from "$app/state";
  import { exportTable } from "./staging-presentation";
  import type { Row, Table } from "./tables";
  import { review, loadCodes, receiptUrl } from "./finance";

  let { table, demo, canFinance, onRecord, hasReceipt }: {
    table: Table;
    demo: boolean;
    canFinance: boolean;
    onRecord: (id: string) => void;
    hasReceipt: (id: string) => boolean;
  } = $props();

  const pending = "En revisión";
  const approved = "Aprobado";
  const refunded = "Reembolsado";
  const tabs = [pending, approved, ""];
  const labels = { approve: "Confirmar aprobación", refund: "Registrar reembolso", correction: "Guardar corrección" };
  const results = { approve: "Pago aprobado", refund: "Reembolso registrado", correction: "Corrección registrada. El pago sigue en revisión." };
  type Action = keyof typeof labels;

  let query = $state("");
  let concept = $state("");
  let status = $state(pending);
  let selected = $state("");
  let expanded = $state(false);
  let action = $state<Action | null>(null);
  let reason = $state("");
  let busy = $state(false);
  let failure = $state("");
  let result = $state("");
  let retry = $state(0);
  let retryCodes = $state(0);
  let scrollY = 0;
  let remaining = $state<string[]>([]);
  let demoStates = $state<Record<string, string>>({});
  let search: HTMLInputElement;
  let heading = $state<HTMLHeadingElement>();
  let form = $state<HTMLFormElement>();

  const normalize = (value: string) => value.toLocaleLowerCase("es").normalize("NFD").replace(/[\u0301\u0308]/g, "");
  const rows = $derived(table.rows.map(row => {
    const state = demo && demoStates[row.id];
    if (!state) return row;
    const cells = [...row.cells];
    cells[4] = state;
    return { ...row, tags: { ...row.tags, estado: state }, cells };
  }));
  const concepts = $derived([...new Set(rows.map(row => row.tags.tipo))]);
  const term = $derived(normalize(query.trim()));
  const visible = $derived(rows.filter(row => (!status || row.tags.estado === status)
    && (!concept || row.tags.tipo === concept)
    && (!term || normalize([row.record?.name, row.id, row.record?.folio, row.search].join(" ")).includes(term))));
  const payment = $derived(rows.find(row => row.id === selected));
  const next = $derived.by(() => {
    if (!result) return;
    const ids = new Set(visible.map(row => row.id));
    return remaining.find(id => ids.has(id));
  });

  function syncSelection() {
    const params = page.url.searchParams;
    selected = params.get("folio") ?? "";
    const filter = params.get("estado");
    status = filter === refunded ? "" : filter ?? (payment?.tags.estado === approved ? approved : payment?.tags.estado === refunded ? "" : pending);
    concept = params.get("tipo") ?? "";
    query = "";
    reset();
  }
  // The demo mounts asynchronously, sometimes after the first navigation.
  onMount(syncSelection);
  afterNavigate(syncSelection);

  function reset() {
    remaining = [];
    action = null;
    reason = failure = result = "";
    retry = retryCodes = 0;
    expanded = false;
  }

  function syncUrl() {
    const url = new URL(page.url.href);
    if (selected) url.searchParams.set("folio", selected);
    else url.searchParams.delete("folio");
    if (status === pending) url.searchParams.delete("estado");
    else url.searchParams.set("estado", status);
    if (concept) url.searchParams.set("tipo", concept);
    else url.searchParams.delete("tipo");
    replaceState(url, page.state);
  }

  async function open(id: string) {
    if (busy || (reason.trim() && !confirm("¿Descartar el motivo sin guardar?"))) return;
    if (!selected) scrollY = window.scrollY;
    reset();
    selected = id;
    syncUrl();
    await tick();
    heading?.focus({ preventScroll: true });
    heading?.closest("article")?.scrollIntoView({ block: "nearest" });
    document.getElementById("queue-" + id)?.scrollIntoView({ block: "nearest" });
  }

  async function close(restore = true) {
    if (busy || (reason.trim() && !confirm("¿Descartar el motivo sin guardar?"))) return;
    const id = selected;
    selected = "";
    reset();
    syncUrl();
    if (restore) {
      await tick();
      window.scrollTo(0, scrollY);
      (document.getElementById("open-" + id) ?? search).focus({ preventScroll: true });
    }
  }

  async function begin(value: Action) {
    action = value;
    await tick();
    form?.querySelector<HTMLElement>("textarea,button")?.focus();
  }

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (!payment || !action || busy || !canFinance || (action !== "approve" && !reason.trim())) return;
    const target = payment;
    const operation = action;
    const position = visible.indexOf(target);
    remaining = position < 0 ? [] : visible.slice(position + 1).map(row => row.id);
    failure = "";
    busy = true;
    try {
      await review(target, operation, reason.trim(), demo);
      if (demo && operation !== "correction") demoStates[target.id] = operation === "approve" ? approved : refunded;
      if (selected === target.id) {
        result = results[operation];
        action = null;
        reason = "";
        await tick();
        heading?.focus();
      }
    } catch (error) {
      if (selected === target.id) failure = error instanceof Error ? error.message : "No se pudo guardar el pago.";
    } finally {
      busy = false;
    }
  }
</script>

{#snippet tag(row: Row)}
  <span class="tag" class:ok={row.tags.estado === approved} class:wait={row.tags.estado === pending}>{row.tags.estado}</span>
{/snippet}

<div class="finance">
  <div class="bar spread">
    <h1>Finanzas</h1>
    {#if selected}
      <button class="link" disabled={busy} onclick={() => close()}>
        <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 4h13M5 10h13M5 16h13M1 4h1M1 10h1M1 16h1"/></svg>
        Ver bandeja completa
      </button>
    {:else}
      <button class="link" disabled={!visible.length} onclick={() => exportTable("finanzas", table.columns, visible, demo)}>Exportar CSV</button>
    {/if}
  </div>
  <div class="tabs" role="group" aria-label="Estado del pago">
    {#each tabs as key (key)}
      <button disabled={busy || !!action} aria-pressed={status === key} onclick={() => {
        status = key;
        query = concept = "";
        close(false);
      }}>
        {key === approved ? "Aprobados" : key || "Todos"}
        <span>{key ? rows.filter(row => row.tags.estado === key).length : rows.length}</span>
      </button>
    {/each}
  </div>
  <div class="searchbar">
    <label>
      <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8" cy="8" r="6.5"/><path d="m13 13 5 5"/></svg>
      <input type="search" bind:this={search} disabled={busy || !!action} value={query} aria-label="Buscar por nombre, institución o folio"
        placeholder="Buscar por nombre o folio…" oninput={e => { query = e.currentTarget.value; if (selected) close(false); }} />
    </label>
    <select aria-label="Concepto" value={concept} disabled={busy || !!action} onchange={e => { concept = e.currentTarget.value; close(false); }}>
      <option value="">Todos los conceptos</option>
      {#each concepts as kind (kind)}<option value={kind}>{kind}</option>{/each}
    </select>
  </div>

  {#if !payment}
    {#if selected}
      <p role="alert">El pago solicitado no está disponible.</p>
    {:else if visible.length}
      <div class="box">
        <table aria-label="Bandeja de pagos">
          <thead><tr><th>Responsable</th><th>Concepto</th><th class="amount">Esperado · MXN</th><th>Estado</th><th>Pago</th></tr></thead>
          <tbody>
            {#each visible as row (row.id)}
              <tr>
                <td><strong>{row.cells[6]}</strong></td><td>{row.tags.tipo}</td>
                <td class="amount">{row.amount}</td><td>{@render tag(row)}</td>
                <td><button id={"open-" + row.id} class="link" onclick={() => open(row.id)} aria-label={"Abrir pago de " + row.cells[6]}>
                  {row.tags.estado === pending ? "Revisar" : "Consultar"}
                  <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m7 4 6 6-6 6"/></svg>
                </button></td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {:else}
      <div class="empty box" role="status">
        {#if query || concept}
          Sin coincidencias.
          <button class="link" onclick={() => { query = concept = ""; syncUrl(); search.focus(); }}>Limpiar filtros</button>
        {:else}
          {status === pending ? "No hay pagos en revisión." : status === approved ? "Aún no hay pagos aprobados." : "Aún no hay pagos."}
        {/if}
      </div>
    {/if}
  {:else}
    {@const owner = payment.cells[6]}
    {@const collective = payment.record?.section === "delegaciones"}
    <div class:split={!expanded}>
      {#if !expanded}
        <div class="queue box">
          <div class="strip spread"><span>Responsable</span><span>Esperado · MXN</span></div>
          {#each visible as row (row.id)}
            <button id={"queue-" + row.id} disabled={busy} aria-current={row.id === selected ? "true" : undefined} onclick={() => open(row.id)}>
              <span>{row.cells[6]}<small>{row.tags.tipo}</small></span>
              <span class="amount">{row.amount}<small class:ok={row.tags.estado === approved} class:wait={row.tags.estado === pending}>{row.tags.estado}</small></span>
            </button>
          {:else}
            <p class="empty">No hay más pagos en esta vista.</p>
          {/each}
        </div>
      {/if}
      <article class="box" class:expanded aria-label="Detalle del pago">
        <div class="pad">
          <div class="spread topbar">
            <span>Pago · {payment.id}</span>
            <div class="tools">
              <button class="link expand" aria-expanded={expanded} onclick={() => expanded = !expanded}>
                <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2 12v6h6m-6 0 6-6m4-10h6v6m0-6-6 6"/></svg>
                {expanded ? "Reducir ficha" : "Ampliar ficha"}
              </button>
              <button class="close" aria-label="Cerrar ficha" disabled={busy} onclick={() => close()}>×</button>
            </div>
          </div>
          <div class="spread">
            <h2 bind:this={heading} tabindex="-1">{owner}</h2>
            {@render tag(payment)}
          </div>
          <div class="spread facts">
            <div>{payment.tags.tipo} · {payment.cells[3]} {payment.cells[3] === "1" ? "persona" : "personas"}
              <button class="link" disabled={busy} onclick={() => onRecord(selected)}>Ver expediente ↗</button>
            </div>
            <div class="amount">Importe esperado<strong>{payment.amount} MXN</strong></div>
          </div>
        </div>
        {#if result}
          <div class="success pad" role="status">{result}</div>
        {:else}
          <div class="proof">
            <div class="spread">
              <strong>Comprobante</strong>
              {#if demo}<small>Vista previa · PDF</small>
              {:else if hasReceipt(selected)}
                <div class="tools">
                  <button class="link" onclick={() => retry++}>Reintentar</button>
                  <a href={receiptUrl(payment, true)} download data-sveltekit-reload>Descargar comprobante</a>
                </div>
              {/if}
            </div>
            {#if demo}
              <div class="paper">
                <b>✓　Transferencia de prueba</b>
                <strong>{payment.amount} MXN</strong>
                <dl>
                  <dt>Ordenante</dt><dd>{owner}</dd>
                  <dt>Destino</dt><dd>SMMUN 2027</dd>
                  <dt>Fecha</dt><dd>12 dic 2026</dd>
                  <dt>Referencia</dt><dd>DEMO-{payment.id}</dd>
                </dl>
              </div>
            {:else if hasReceipt(selected)}
              {#key selected + ":" + retry}
                <iframe title={"Comprobante de " + owner} src={receiptUrl(payment, false)}></iframe>
              {/key}
            {:else}
              <p class="empty">No hay comprobante adjunto.</p>
            {/if}
          </div>
        {/if}

        {#if canFinance && collective && (payment.tags.estado === approved || payment.tags.estado === refunded)}
          <div class="pad codes">
            <h3>Códigos de este pago</h3>
            {#key selected + payment.tags.estado + retryCodes}
              {#await loadCodes(payment, demo)}
                <p role="status">Consultando códigos…</p>
              {:then codes}
                {#each codes as item (item)}
                  <div class="spread">
                    <strong>{item.name}</strong><small>{item.status}</small>
                    <code>{item.code ?? "Original no disponible"}</code>
                  </div>
                {:else}
                  <p>Sin códigos asociados a este pago.</p>
                {/each}
              {:catch}
                <p role="alert">No se pudieron consultar los códigos.</p>
                <button onclick={() => retryCodes++}>Reintentar</button>
              {/await}
            {/key}
          </div>
        {/if}

        {#if result || !canFinance || payment.tags.estado === refunded}
          <div class="foot">
            <button onclick={() => close()}>Volver a la bandeja</button>
            {#if result && next}<button class="go" onclick={() => next && open(next)}>Siguiente pago →</button>{/if}
          </div>
        {:else if action}
          <form bind:this={form} onsubmit={save} class="pad">
            {#if action === "approve"}
              <strong>¿Aprobar el pago de {owner} por {payment.amount} MXN?</strong>
              <p>{collective ? "Se emitirán los códigos de este pago. El ensayo no envía correos." : "La asignación seguirá siendo independiente del pago."}</p>
            {:else}
              <label>{action === "correction" ? "Motivo de corrección" : "Motivo del reembolso"}
                <textarea bind:value={reason} disabled={busy} required maxlength="500" rows="2"></textarea>
              </label>
              {#if action === "refund"}
                <label><input type="checkbox" required disabled={busy} /> Confirmo que Finanzas ya realizó la devolución de {payment.amount} MXN.</label>
                {#if collective}<p>Se invalidarán los códigos de este pago.</p>{/if}
              {:else}
                <p>El pago seguirá en revisión.</p>
              {/if}
            {/if}
            {#if failure}<p role="alert">{failure}</p>{/if}
            <div class="foot">
              <button type="button" disabled={busy} onclick={() => { action = null; reason = failure = ""; }}>Cancelar</button>
              <button class="go" disabled={busy || (action !== "approve" && !reason.trim())}>{busy ? "Guardando…" : labels[action]}</button>
            </div>
          </form>
        {:else}
          <div class="foot">
            {#if payment.tags.estado === pending}
              <button onclick={() => begin("correction")}>Registrar corrección</button>
              <button class="go" onclick={() => begin("approve")}>
                <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m3 10 5 5 9-10"/></svg>
                Aprobar pago
              </button>
            {:else if payment.tags.estado === approved}
              <button onclick={() => begin("refund")}>Registrar reembolso</button>
            {/if}
          </div>
        {/if}
      </article>
    </div>
  {/if}
</div>

<style>
  .finance {
    --ink: var(--brand-indigo);
    --blue: #00608a;
    --line: #dce3f0;
    --sub: #555f78;
    container-type: inline-size;
    font-size: 14px;
    font-weight: 500;
    line-height: 1.42;
    font-variant-numeric: lining-nums tabular-nums;
    overflow-wrap: anywhere;
    color: var(--ink);
    color-scheme: light;
  }
  .finance h1 { font-size: 29px; font-weight: 800; letter-spacing: -.03em; }
  .finance h2 { font-size: 21px; font-weight: 750; letter-spacing: -.02em; }
  .finance h3 { font-size: 16px; }
  .finance button:disabled { cursor: default; opacity:.65; }
  .finance small { color: var(--sub); font-size: 13px; font-weight: 500; }
  .spread,.tools,.searchbar,.tabs,.foot { display:flex; flex-wrap:wrap; align-items:center; gap:10px; }
  .spread { justify-content: space-between; }
  .bar { margin-bottom: 7px; }
  .finance button, .finance a { font-size: 13px; font-weight: 700; color: var(--blue); }
  .finance button { padding: 7px 10px; border: 1px solid #bdc9dc; min-height: 34px; background: white; border-radius: 7px; gap: 7px; }
  .finance .link { padding: 4px 2px; border: none; background: transparent; }
  .finance .go { background: var(--brand-yellow); color: var(--ink); padding: 10px 16px; border-color: #9a710030; }
  .finance button:hover:not(:disabled) { background: #eaf2f9; }
  .finance .go:hover:not(:disabled) { background: #f1b822; }
  .finance :focus-visible { outline: 3px solid var(--blue); outline-offset: -3px; }
  .finance svg { width: 16px; height:16px; stroke:currentColor; stroke-width:1.4; fill:none; }
  .tabs { gap: clamp(8px,2cqw,24px); border-bottom:1px solid var(--line); }
  .finance .tabs button { border: none; border-bottom:3px solid transparent; border-radius:0; color:var(--sub); font-size:14px; padding:8px 2px 10px; background: transparent; }
  .finance .tabs button[aria-pressed=true] { color:var(--blue); border-color:var(--blue); }
  .tabs span { background:#eef1f6; padding:1px 7px; font-size:12px; border-radius:10px; }
  [aria-pressed=true] span { background:#def1f9; }
  .searchbar { padding: 10px 0; }
  .searchbar label { flex: 1; min-width:min(220px,100%); position:relative; }
  .searchbar svg { position:absolute; left:12px; top:12px; color:var(--sub); }
  .finance :is(input[type=search], select, textarea) { border:1px solid #b5c1d4; background:white; color:var(--ink); padding:8px 10px; border-radius:7px; min-height:40px; }
  .finance input[type=search] { width:100%; padding-left:38px; }
  .finance textarea { display:block; width:100%; margin:6px 0; }
  .split { display:grid; grid-template-columns:minmax(0,35fr) minmax(0,65fr); gap:16px; align-items:start; }
  .box { min-width:0; overflow:clip; border:1px solid var(--line); border-radius:10px; background:white; }
  .finance :is(th,td) { padding: 9px 14px; vertical-align:middle; border-bottom:none; }
  .finance th,.strip { background:#f5f7fb; color:var(--sub); font-size:13px; font-weight:700; }
  .finance td { height:56px; border-top:1px solid var(--line); }
  tr { position:relative; }
  tr:hover td { background:#f3f9fc; }
  td .link::after { content:""; position:absolute; inset:0; }
  .strip { padding:10px 14px; font-size:12px; }
  .queue { max-height: max(380px, calc(100dvh - 210px)); overflow-y:auto; }
  .queue button { width:100%; display:grid; grid-template-columns:minmax(0,1fr) max-content; align-items:start; border:none; border-radius:0; min-height:56px; text-align:left; padding:8px 13px; border-top:1px solid var(--line); font-size:15px; gap:8px; color:var(--ink); }
  .queue button[aria-current] { background:#eaf6fc; box-shadow:inset 3px 0 var(--blue); }
  .finance .amount { text-align:right; }
  .queue .amount { white-space:nowrap; }
  .tag { font-size:12px; padding:4px 9px; border-radius:6px; font-weight:700; background:#eff1f6; color:var(--sub); white-space:nowrap; }
  .tag::before { content:""; display:inline-block; width:6px; height:6px; background:currentColor; border-radius:50%; vertical-align:middle; margin-right:6px; }
  .tag.ok { background:#e4f6ed; }
  .tag.wait { background:#fff4d6; }
  .finance .ok,.success,.paper b { color:#11634c; }
  .finance .wait { color:#805006; }
  article { border-color:#c4d0e0; box-shadow:0 4px 14px #190f5b0a; }
  .pad { padding:13px 16px; }
  .topbar { margin-bottom:6px; gap:5px; }
  .topbar span { color:var(--sub); text-transform:uppercase; letter-spacing:1px; font-weight:700; font-size:11px; }
  .topbar button { min-height:30px; padding:4px 7px; }
  .facts { margin-top:5px; color:var(--sub); }
  .facts button { margin-left:7px; }
  .facts strong { font-size:20px; display:block; color:var(--ink); }
  .proof { background:#eef2f8; border-block:1px solid var(--line); padding:9px 15px 13px; font-size:13px; }
  .paper { margin:8px auto 0; background:white; max-width:440px; padding:12px 20px; border-radius:4px; box-shadow:0 2px 6px #19264d16; color:#273554; text-align:center; font-size:14px; }
  .paper strong { font-size:25px; display:block; margin:5px 0 10px; }
  .paper dl { margin:0; background:transparent; padding:0; border-radius:0; display:grid; grid-template-columns:auto minmax(0,1fr); gap:4px 14px; text-align:left; border-top:1px dashed #c7cfdf; padding-top:9px; }
  dt { color:var(--sub); }
  dd { margin:0; text-align:right; font-weight:650; }
  .expanded .paper { max-width:540px; padding:32px; font-size:17px; }
  iframe { width:100%; height:clamp(250px,45vh,550px); border:0; margin-top:8px; }
  .expanded iframe { height:75vh; }
  .success { background:#f0faf6; font-weight:700; }
  .codes .spread { padding:9px 0; gap:4px; border-bottom:1px solid var(--line); }
  code { flex-basis:100%; user-select:all; }
  .foot { padding:10px 16px; justify-content:flex-end; }
  form .foot { padding:10px 0 0; }
  .empty { text-align:center; color:var(--sub); padding:32px 16px; }
  @container (max-width: 760px) {
    .split { display:block; }
    .queue,.finance .expand { display:none; }
    .finance button { min-height:44px; }
    .finance :is(th,td) { padding:8px; }
  }
  @container (max-width: 600px) {
    .finance table,.finance tbody { display:block; }
    thead { position:absolute; clip-path:inset(100%); }
    tr { display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:center; border-bottom:1px solid var(--line); padding:8px; }
    .finance td { height:auto; border:0; padding:4px; }
    td:first-child { grid-column:1/-1; }
    td:last-child { justify-self:end; }
    .finance .tabs button { font-size:13px; gap:3px; }
    .tabs span { padding:1px 4px; }
    .searchbar select { width:100%; }
    .facts .amount { text-align:left; }
  }
</style>
