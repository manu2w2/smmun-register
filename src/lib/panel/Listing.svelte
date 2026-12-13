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
  import { panelLink } from "./links";
  import type { Section } from "./navigation";
  import type { Row, Table } from "./tables";

  let { section, title, table, onSelect, onExport, tools, csv = false }: {
    csv?: boolean;
    section: Section;
    title: string;
    table: Table;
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
    searchInput.focus();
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
  const compact = $derived(["registros", "finanzas", "asignaciones", "espera", "catalogo", "delegaciones", "auditoria"].includes(section));
  const people = $derived(rows.reduce((total, row) => total + (row.personCount ?? 0), 0));
</script>

{#snippet recordLink(row: Row, value: string)}
  {#if row.record}
    <a href={panelLink(row.record.section, { folio: row.record.folio })} data-sveltekit-reload="false"
      onclick={() => (selectedId = row.id)}>{row.record.name ?? value}</a>
  {:else}{value}{/if}
{/snippet}

<section class="card listing">
  <header>
    <h2>{title}</h2>
    <div class="tools">
      {@render tools?.()}
      <button type="button" disabled={!rows.length} onclick={() => onExport(rows)}>
        Exportar {rows.length} {rows.length === 1 ? "fila" : "filas"}{csv ? " en CSV" : ""}
      </button>
    </div>
  </header>
  <div class="filters">
    <label>Buscar
      <input bind:this={searchInput} type="search" autocomplete="off" placeholder="Buscar en la bandeja…" bind:value={query} />
    </label>
    {#each options as { key, label, values } (key)}
      <label>{section === "registros" && key === "estado" ? "Estado del registro" : label}
        <select bind:value={filters[key]}>
          <option value="">Todos</option>
          {#each values as value (value)}<option>{value}</option>{/each}
        </select>
      </label>
    {/each}
  </div>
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
  {#if filtered}
    <button class="textbtn reset-filters" type="button" onclick={resetFilters}>Restablecer filtros</button>
  {/if}
  {#if rows.length}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex (el contenedor permite desplazar la tabla con el teclado) -->
    <div class="scroll" role="region" aria-label={title} tabindex="0">
      <table class:compact-table={compact}>
        <thead>
          <tr>
            {#each table.columns as column, i (column)}
              <th scope="col" class:secondary-column={compact && i > 0 && i < table.columns.length - 1}>{column}</th>
            {/each}
          </tr>
        </thead>
        <tbody>
          {#each rows as row (row.id)}
            <tr>
              {#each row.cells as value, i (table.columns[i])}
                <td class:secondary-column={compact && i > 0 && i < table.columns.length - 1}>
                  {#if i === 0}
                    {@const compactFolio = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(value)}
                    <button id={"open-" + row.id} class="textbtn" type="button" title={compactFolio ? value : undefined}
                      aria-label={compactFolio ? value : undefined} onclick={() => { selectedId = row.id; onSelect(row.id); }}>
                      {compactFolio ? value.slice(0, 13) + "…" : value}
                    </button>
                    {#if compact}<small class="mobile-context">{@render recordLink(row, row.cells[section === "auditoria" ? 3 : 1])}</small>{/if}
                  {:else if i === 1 && row.record}
                    {@render recordLink(row, value)}
                  {:else if ["Estado", "Pago", "Asignación", "Registro"].includes(table.columns[i])}
                    <span class="pill" class:pending={["En revisión", "Pendiente de aprobación", "Reservada"].includes(value)}
                      class:good={["Aprobado", "Confirmada", "Libre", "Activa"].includes(value)}>{value}</span>
                  {:else}{value}{/if}
                </td>
              {/each}
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {:else}
    <h3>Sin resultados</h3>
    {#if filtered}
      <p>Prueba con otro folio o cambia los filtros.</p>
    {/if}
  {/if}
</section>
