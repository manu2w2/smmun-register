<script lang="ts">
  import { configRows, exportTable, type Config } from "./staging-presentation";
  import type { Table } from "./tables";

  let { config, table, onSelect, canOpen = true }: { canOpen?: boolean; config: Config; table: Table; onSelect: (id: string) => void } = $props();
  const entries = $derived(configRows(config));
  const groups = [
    { key: "Recepción", title: "Recepción de registros", icon: "M4 4h16v16H4zM4 13h5l1 3h4l1-3h5" },
    { key: "Tarifa", title: "Tarifas · MXN", icon: "M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0M15 9h-4a1.5 1.5 0 0 0 0 3h2a1.5 1.5 0 0 1 0 3H9M12 7v2m0 6v2" },
    { key: "Edición", title: "Fecha y documentos", icon: "M5 3h10l4 4v14H5zM14 3v5h5M8 12h8M8 16h6" },
  ];
  const date = new Intl.DateTimeFormat("es-MX", { dateStyle: "long", timeZone: "UTC" });
</script>

<div class="settings">
  {#each groups as group (group.key)}
    <section class="card">
      <header>
        <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round">
          <path d={group.icon} />
        </svg>
        <h2>{group.title}</h2>
      </header>
      {#each entries.filter(entry => entry.section === group.key) as entry (entry.id)}
        {@const locked = (!canOpen && group.key === "Recepción") || entry.id === "starts" || (group.key === "Edición" && !entry.url)}
        <button type="button" disabled={locked} aria-haspopup={locked ? undefined : "dialog"} onclick={() => onSelect(entry.id)}>
          <span>{entry.id === "official" ? "Oficial por persona" : entry.title}</span>
          {#if group.key === "Recepción"}
            <span class="pill" class:good={entry.value === "Abierto"}>{entry.value}</span>
          {:else if entry.id === "starts"}
            <strong>{entry.value ? date.format(new Date(entry.value)) : "Por definir"}</strong>
          {:else}
            <strong>{locked ? "Sin documento" : entry.value}</strong>
          {/if}
          <span aria-hidden="true">{locked ? "" : "›"}</span>
        </button>
      {/each}
    </section>
  {/each}
</div>
<button class="textbtn" type="button" onclick={() => exportTable("configuracion", table.columns, table.rows)}>Exportar configuración CSV</button>

<style>
  .settings { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 22rem), 1fr)); gap: 16px; margin-block: 18px; }
  @container application (min-width: 761px) and (max-width: 1350px) {
    .settings section:last-child { grid-column: 1 / -1; }
  }
  .settings section { margin: 0; padding: 0; }
  .settings header { justify-content: flex-start; padding: 18px; color: var(--brand-blue); }
  .settings h2 { font-size: 18px; color: var(--color-text); }
  .settings button {
    width: 100%; display: grid; grid-template-columns: minmax(0, 1fr) auto 12px; gap: 10px;
    align-items: center; min-height: 60px; text-align: left; white-space: normal; overflow-wrap: anywhere;
    padding: 12px 16px; background: none; border: 0; border-top: 1px solid var(--color-border);
    border-radius: 0; color: var(--color-text); box-shadow: none;
  }
  .settings button:last-child { border-radius: 0 0 var(--radius-lg) var(--radius-lg); }
  .settings button:enabled:hover { background: var(--color-surface-elevated); }
  .settings button:disabled { opacity: 1; cursor: default; }
  .settings button > span:last-child { color: var(--brand-blue); font-size: 22px; line-height: 1; }
  strong { color: var(--brand-blue); font-variant-numeric: tabular-nums; text-align: right; }
  button:disabled strong { color: var(--color-text-secondary); }
  @container application (max-width: 460px) {
    .settings button { grid-template-columns: 1fr auto; gap: 4px; justify-items: start; }
    .settings button > span:last-child { grid-area: 1 / 2 / 3; }
  }
</style>
