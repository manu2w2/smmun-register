<script module lang="ts">
  // Solo en memoria durante una consulta relacionada. Nunca guardar nombres en la URL.
  let previousList: {
    url: string; query: string; filters: Record<string, string>; rowId: string; scrollY: number;
  } | undefined;

  function searchable(value: string) {
    return value.toLocaleLowerCase("es").normalize("NFD").replace(/[\u0301\u0308]/g, "");
  }
</script>

<script lang="ts">
  import { tick, untrack, type Snippet } from "svelte";
  import { beforeNavigate, goto } from "$app/navigation";
  import { page } from "$app/state";
  import type { Section } from "./navigation";
  import type { Row, Table } from "./tables";

  let { section, title, table, onSelect, onRecord, onExport, tools, csv = false }: {
    csv?: boolean;
    section: Section;
    title: string;
    table: Table;
    onRecord?: (id: string) => void;
    onSelect: (id: string) => void;
    onExport: (rows: Row[]) => void;
    tools?: Snippet;
  } = $props();
  let query = $state("");
  let searchInput: HTMLInputElement;
  let selectedId = "";
  let filters = $state<Record<string, string>>({});
  beforeNavigate(({ type, willUnload }) => {
    if (type === "link" && !willUnload) {
      previousList = { url: page.url.href, query, filters: { ...filters }, rowId: selectedId, scrollY: window.scrollY };
    }
  });
  $effect(() => {
    const url = page.url;
    const saved = previousList?.url === url.href ? previousList : undefined;
    query = saved?.query ?? "";
    filters = saved?.filters ?? Object.fromEntries(untrack(() => Object.keys(table.filters)).map(key => [key, url.searchParams.get(key) ?? ""]));
    if (saved) {
      previousList = undefined;
      void tick().then(() => {
        window.scrollTo(0, saved.scrollY);
        const target = document.getElementById("open-" + saved.rowId);
        (target ?? searchInput).focus({ preventScroll: true });
      });
    }
  });
  async function resetFilters() {
    query = "";
    filters = {};
    const url = new URL(page.url.href);
    for (const key of Object.keys(table.filters)) url.searchParams.delete(key);
    if (url.href !== page.url.href) await goto(url, { replace: true, reset: false });
    // Al limpiar la cola, Asignaciones vuelve a montar la lista después del bloque de lote.
    document.getElementById("listing-search")?.focus();
  }
  const filtered = $derived(query !== "" || Object.values(filters).some(Boolean));
  const term = $derived(searchable(query.trim()));
  const options = $derived(Object.entries(table.filters).map(([key, label]) => ({
    key, label, values: [...new Set([...table.rows.map(row => row.tags[key]), filters[key]].filter(Boolean))],
  })));
  const rows = $derived(table.rows.filter(row =>
    Object.entries(filters).every(([key, value]) => !value || row.tags[key] === value) &&
    (!term || searchable([row.search ?? "", ...row.cells].join(" ")).includes(term)),
  ));
  const finance = $derived(section === "finanzas");
  const compact = $derived(["registros", "finanzas", "asignaciones", "espera", "catalogo", "delegaciones", "auditoria"].includes(section));
  const people = $derived(rows.reduce((total, row) => total + (row.personCount ?? 0), 0));
</script>

{#snippet status(value: string)}
  <span class="pill" class:pending={["En revisión", "Pendiente de aprobación", "Reservada"].includes(value)}
    class:good={["Aprobado", "Confirmada", "Libre", "Activa"].includes(value)}>{value}</span>
{/snippet}

<section class="card listing" aria-label={title}>
  <header>
    <small aria-live="polite">
      {rows.length}
      {#if section === "registros"}
        {rows.length === 1 ? "expediente" : "expedientes"} · {people} {people === 1 ? "persona" : "personas"}
      {:else if section === "finanzas"}
        {rows.length === 1 ? "pago" : "pagos"}
      {:else if section === "asignaciones" && filters.estado === "Pendiente de aprobación"}
        {rows.length === 1 ? "propuesta por aprobar" : "propuestas por aprobar"}
      {:else if section === "asignaciones" && filters.cola === "Elegible"}
        {rows.length === 1 ? "registro elegible" : "registros elegibles"}
      {:else}
        {rows.length === 1 ? "resultado" : "resultados"}
      {/if}
    </small>
    <div class="tools">
      {@render tools?.()}
      <button type="button" class="export" disabled={!rows.length} onclick={() => onExport(rows)}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5" />
        </svg>
        {csv ? "Exportar CSV" : "Exportar"}
      </button>
    </div>
  </header>
  <div class="filters">
    <label>Buscar
      <input id="listing-search" bind:this={searchInput} type="search" autocomplete="off"
        placeholder={finance ? "Nombre, institución o folio" : "Buscar en la bandeja…"} bind:value={query} />
    </label>
    {#each options as { key, label, values } (key)}
      <label>{section === "registros" && key === "estado" ? "Estado del registro" : label}
        <select class:active-filter={filters[key]} bind:value={filters[key]}>
          <option value="">Todos</option>
          {#each values as value (value)}<option>{value}</option>{/each}
        </select>
      </label>
    {/each}
    {#if filtered}
      <button class="textbtn reset-filters" type="button" onclick={resetFilters}>Limpiar filtros</button>
    {/if}
  </div>
  {#if rows.length}
    <div class="scroll">
      <table class:compact-table={compact} aria-label={title}>
        <thead>
          <tr>
            {#if finance}
              <th scope="col">Responsable o institución</th>
              <th scope="col" class="secondary-column">Concepto</th>
              <th scope="col" class="secondary-column amount">Esperado · MXN</th>
              <th scope="col" class="secondary-column">Estado</th>
              <th scope="col" class="review">Pago</th>
            {:else}
              {#each table.columns as column, i (column)}
                <th scope="col" class:secondary-column={compact && i > 0 && i < table.columns.length - 1}>{column}</th>
              {/each}
            {/if}
          </tr>
        </thead>
        <tbody>
          {#each rows as row (row.id)}
            <tr>
              {#if finance && row.record}
                {@const action = row.tags.estado === "En revisión" ? "Revisar" : "Ver pago"}
                <td class="owner open-cell">
                  <button class="textbtn cell-button" type="button" aria-haspopup="dialog"
                    onclick={() => { selectedId = row.id; (onRecord ?? onSelect)(row.id); }}>
                    {row.record.name || row.record.folio}
                  </button>
                  <small class="mobile-context">{row.tags.tipo} · {row.amount} MXN</small>
                </td>
                <td class="secondary-column">{row.tags.tipo}</td>
                <td class="secondary-column amount">{row.amount}</td>
                <td class="secondary-column">{@render status(row.tags.estado)}</td>
                <td class="review">
                  <div class="mobile-context">{@render status(row.tags.estado)}</div>
                  <button id={"open-" + row.id} type="button" aria-label={action + " · " + (row.record.name || row.id) + " · " + row.amount}
                    onclick={() => { selectedId = row.id; onSelect(row.id); }}>{action}</button>
                </td>
              {:else}
                {#each row.cells as value, i (table.columns[i])}
                  {@const identity = ["registros", "asignaciones", "espera", "delegaciones"].includes(section)}
                  <td class:open-cell={identity && i < 2} class:secondary-column={compact && i > 0 && i < table.columns.length - 1}>
                    {#if i === 0 || (identity && i === 1)}
                      {@const compactFolio = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(value)}
                      <button id={i === 0 ? "open-" + row.id : undefined} class="textbtn" class:cell-button={identity} aria-haspopup="dialog" type="button" title={compactFolio ? value : undefined}
                        aria-label={compactFolio ? value : undefined} onclick={() => { selectedId = row.id; onSelect(row.id); }}>
                        {compactFolio ? value.slice(0, 13) + "…" : value}
                      </button>
                      {#if compact && i === 0}<small class="mobile-context">{row.cells[section === "auditoria" ? 3 : 1]}</small>{/if}
                    {:else if ["Estado", "Pago", "Asignación", "Registro"].includes(table.columns[i])}
                      {@render status(value)}
                    {:else}{value}{/if}
                  </td>
                {/each}
              {/if}
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {:else}
    {#if filtered}
      <h3>Sin coincidencias</h3>
      <p>Prueba con otro nombre o folio, o limpia los filtros.</p>
    {:else}
      <h3>{section === "delegaciones" ? "Aún no hay delegaciones oficiales registradas" : "Todavía no hay datos en esta sección"}</h3>
    {/if}
  {/if}
</section>
