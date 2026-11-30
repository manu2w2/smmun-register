<script lang="ts">
  import { untrack, type Snippet } from "svelte";
  import { page } from "$app/state";
  import type { Row, Table } from "./tables";

  let { title, table, onSelect, onExport, tools }: {
    title: string;
    table: Table;
    onSelect: (id: string) => void;
    onExport: (rows: Row[]) => void;
    tools?: Snippet;
  } = $props();
  let query = $state("");
  let filters = $state<Record<string, string>>({});
  $effect(() => {
    const params = page.url.searchParams;
    filters = Object.fromEntries(untrack(() => Object.keys(table.filters)).map(key => [key, params.get(key) ?? ""]));
  });
  const options = $derived(Object.entries(table.filters).map(([key, label]) => ({
    key, label, values: [...new Set(table.rows.map(row => row.tags[key]).filter(Boolean))],
  })));
  const rows = $derived(table.rows.filter(row =>
    Object.entries(filters).every(([key, value]) => !value || row.tags[key] === value) &&
    [row.search ?? "", ...row.cells].join(" ").toLocaleLowerCase("es").includes(query.trim().toLocaleLowerCase("es")),
  ));
</script>

<section class="card listing">
  <header>
    <h2>{title}</h2>
    <div class="tools">
      {@render tools?.()}
      <button type="button" onclick={() => onExport(rows)}>Exportar</button>
    </div>
  </header>
  <div class="filters">
    <label>Buscar
      <input type="search" placeholder="Buscar en la bandeja…" bind:value={query} />
    </label>
    {#each options as { key, label, values } (key)}
      <label>{label}
        <select bind:value={filters[key]}>
          <option value="">Todos</option>
          {#each values as value}<option>{value}</option>{/each}
        </select>
      </label>
    {/each}
  </div>
  <small aria-live="polite">{rows.length} {rows.length === 1 ? "resultado" : "resultados"}</small>
  {#if rows.length}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex (el contenedor permite desplazar la tabla con el teclado) -->
    <div class="scroll" role="region" aria-label={title} tabindex="0">
      <table>
        <thead><tr>{#each table.columns as column}<th scope="col">{column}</th>{/each}</tr></thead>
        <tbody>
          {#each rows as row (row.id)}
            <tr>
              {#each row.cells as value, i}
                <td>
                  {#if i === 0}
                    {@const compactFolio = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(value)}
                    <button class="textbtn" type="button" title={compactFolio ? value : undefined}
                      aria-label={compactFolio ? value : undefined} onclick={() => onSelect(row.id)}>
                      {compactFolio ? value.slice(0, 13) + "…" : value}
                    </button>
                  {:else if ["Estado", "Pago", "Asignación"].includes(table.columns[i])}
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
    {#if query || Object.values(filters).some(Boolean)}
      <p>Prueba con otro folio o cambia los filtros.</p>
      <button type="button" onclick={() => { query = ""; filters = {}; }}>Restablecer filtros</button>
    {/if}
  {/if}
</section>
