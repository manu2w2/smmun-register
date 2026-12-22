<script lang="ts">
  import { invalidateAll } from "$app/navigation";
  import { resolve } from "$app/paths";
  import {
    committeeFilterValue, emergencyCell, emergencyColumns, filterEmergencyRows, unassignedCommittee, type EmergencyRow,
  } from "./emergency-report";

  let { rows }: { rows: EmergencyRow[] | null } = $props();
  let committee = $state("");
  let delegation = $state("");
  let loading = $state(false);
  const byLabel = new Intl.Collator("es-MX", { numeric: true });
  const committees = $derived([...new Set((rows ?? []).map(row => row.committee))]
    .sort((a, b) => byLabel.compare(a ?? unassignedCommittee, b ?? unassignedCommittee)));
  const delegations = $derived([...new Set((rows ?? []).map(row => row.delegation))].sort(byLabel.compare));
  const visible = $derived(filterEmergencyRows(rows ?? [], committee, delegation));
  const query = $derived(new URLSearchParams({ comite: committee, delegacion: delegation }).toString());
  const download = $derived(resolve("/panel/emergencias/excel") + "?" + query);

  async function retry() {
    loading = true;
    try {
      await invalidateAll();
    } finally {
      loading = false;
    }
  }
</script>

<div class="pageheading"><h1>Emergencias</h1></div>
<section class="card listing emergency" aria-label="Reporte de emergencias">
  {#if rows === null}
    {#if loading}<p class="panel-loading" role="status">Cargando contactos de emergencia…</p>
    {:else}<p role="alert">No se pudo cargar el reporte de emergencias.</p>{/if}
    <button type="button" class="spark-button--secondary" disabled={loading} onclick={retry}>Reintentar consulta</button>
  {:else}
    <div class="filters">
      <label>Comité
        <select bind:value={committee}>
          <option value="">Todos los comités</option>
          {#each committees as option (option)}
            <option value={committeeFilterValue(option)}>{option ?? unassignedCommittee}</option>
          {/each}
        </select>
      </label>
      <label>Delegación
        <select bind:value={delegation}>
          <option value="">Todas las delegaciones</option>
          {#each delegations as option (option)}<option value={option}>{option}</option>{/each}
        </select>
      </label>
      <div class="download">
        {#if visible.length}
          <a class="spark-button--secondary" href={download} download data-sveltekit-preload-data="false">Descargar Excel</a>
        {:else}
          <button type="button" class="spark-button--secondary" disabled>Descargar Excel</button>
        {/if}
      </div>
    </div>
    <p role="status">{visible.length} {visible.length === 1 ? "participante" : "participantes"}</p>
    {#if visible.length}
      <!-- svelte-ignore a11y_no_noninteractive_tabindex: permite desplazar la tabla con el teclado -->
      <div class="report-scroll" role="region" aria-label="Tabla de contactos de emergencia, desplazable horizontalmente" tabindex="0">
        <table>
          <thead><tr>{#each emergencyColumns as [field, label] (field)}<th scope="col">{label}</th>{/each}</tr></thead>
          <tbody>
            {#each visible as row}
              <tr>
                {#each emergencyColumns as [field] (field)}
                  {#if field === "name"}<th scope="row">{row.name || "—"}</th>
                  {:else}<td>{emergencyCell(row, field) || "—"}</td>{/if}
                {/each}
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {:else}
      <p>{rows.length ? "Ningún participante coincide con los filtros." : "Todavía no hay participantes registrados."}</p>
    {/if}
  {/if}
</section>

<style>
  .emergency { padding-block: 1rem; }
  .emergency > button { margin-inline: 1rem; }
  .download { margin-inline-start: auto; }
  .download a { display: inline-flex; align-items: center; min-height: 38px; }
  .report-scroll { max-height: 65vh; overflow: auto; }
  .report-scroll th, .report-scroll td { min-width: 10rem; vertical-align: top; white-space: pre-line; }
  .report-scroll tbody th { position: static; background: transparent; color: inherit; }
  .report-scroll :is(th, td):nth-child(n+7):nth-child(-n+9) { min-width: 15rem; }
  @media (max-width: 650px) {
    .download { margin-inline-start: 0; width: 100%; }
  }
</style>
