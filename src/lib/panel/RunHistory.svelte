<script lang="ts">
  import { dateLabel, rankSummary, type Catalog, type AssignmentStatus, type Committee } from "./staging-presentation";

  let { catalog, assignments, committees = [] }: {
    catalog?: Catalog; assignments?: AssignmentStatus; committees?: Committee[];
  } = $props();
  const labels: Record<string, string> = { success: "Correcta", review: "Requiere revisión", error: "Fallida", running: "En ejecución" };
</script>

{#if assignments}
  <details class="disclosure">
    <summary>Ocupación por comité</summary>
    <div class="occupancy">
      {#each committees as item (item.name)}
        <article>
          <header><strong>{item.name}</strong><span class="pill">{item.free} libres</span></header>
          <progress aria-label={item.name + " · plazas no libres"} value={item.total - item.free} max={item.total || 1}></progress>
          <div>{item.reserved} reservadas · {item.occupied} ocupadas</div>
          <small>{item.people} personas con plaza</small>
        </article>
      {:else}<p>Sin comités disponibles.</p>{/each}
    </div>
  </details>
{/if}
{#if catalog}
  {@const latest = catalog.runs[0]}
  {#if latest}
    <div role="status">
      <strong>Última {latest.mode === "apply" ? "aplicación" : "vista previa"} · {labels[latest.status] ?? latest.status}</strong>
      <time datetime={latest.started_at}>{dateLabel(latest.started_at)}</time>
      {#if latest.altas !== null}
        <p>{latest.altas} altas · {latest.cambios} cambios · {latest.iguales} iguales · {latest.ausentes} ausentes</p>
      {/if}
    </div>
  {:else}<p role="status">Sin ejecuciones registradas.</p>{/if}
{/if}
<details class="disclosure">
  <summary>{catalog ? "Últimas ejecuciones" : "Historial de lotes"}</summary>
  <div class="history">
    {#if catalog}
      {#each catalog.runs as run (run.id)}
        <article>
          <div class="run">
            <strong>{run.mode === "apply" ? "Aplicación" : "Vista previa"}</strong>
            <time datetime={run.started_at}>{dateLabel(run.started_at)}</time>
            <span class="pill" class:good={run.status === "success"} class:pending={run.status !== "success"}>{labels[run.status] ?? run.status}</span>
          </div>
          {#if run.altas !== null}
            <div class="stats">
              <span><b>{run.altas}</b> altas</span><span><b>{run.cambios}</b> cambios</span>
              <span><b>{run.iguales}</b> iguales</span><span><b>{run.ausentes}</b> ausentes</span>
            </div>
          {/if}
        </article>
      {:else}<p>Sin ejecuciones registradas.</p>{/each}
    {:else}
      {#each assignments?.runs ?? [] as run (run.id)}
        <article>
          <strong>Lote {run.id}</strong>
          <time datetime={run.ran_at}>{dateLabel(run.ran_at)}</time>
          <div class="stats">
            <span><b>{run.examined}</b> revisados</span><span><b>{run.placed}</b> propuestas</span>
          </div>
          {#if run.ranks}<span>{rankSummary(run.ranks)}</span>{/if}
        </article>
      {:else}<p>Sin lotes registrados.</p>{/each}
    {/if}
  </div>
</details>

<style>
  .occupancy, .history { font-size: 14px; font-variant-numeric: tabular-nums; color: var(--color-text-secondary); }
  .occupancy { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr)); gap: 14px 24px; margin-top: 14px; }
  .occupancy header { flex-wrap: wrap; gap: 4px; }
  progress { width: 100%; height: 9px; accent-color: var(--brand-blue); }
  strong, b { color: var(--color-text); }
  .history { max-height: 22rem; overflow: auto; }
  .history article, .run { display: flex; gap: 6px 12px; align-items: center; flex-wrap: wrap; }
  .history article { padding-block: 14px; justify-content: space-between; border-bottom: 1px solid var(--color-border); }
  .history article:last-child { border: 0; padding-bottom: 0; }
  .history p { margin-top: 14px; }
  .stats { display: grid; grid-template-columns: repeat(auto-fit,minmax(min(100%, 5.25rem), 1fr)); flex: 1 1 20rem; gap: 6px; max-width: 26rem; }
  @container application (max-width: 520px) {
    .stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  .stats span { font-size: 13px; }
</style>
