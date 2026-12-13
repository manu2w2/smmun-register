<script lang="ts">
  import type { OverviewData } from "./staging-presentation";
  import { panelLink } from "./links";

  let { summary, waitingLabel = "En lista de espera" }: { summary: OverviewData; waitingLabel?: string } = $props();
  const number = new Intl.NumberFormat("es-MX");
  const metrics = $derived([
    { name: "Pagos en revisión", value: summary.payments, link: panelLink("finanzas", { estado: "En revisión" }) },
    { name: "Propuestas por aprobar", value: summary.proposals, link: panelLink("asignaciones", { estado: "Pendiente de aprobación" }) },
    { name: waitingLabel, value: summary.waiting, link: panelLink("espera") },
  ]);
</script>

<div class="overview-heading">
  <h1>Resumen de la edición</h1>
</div>

<div class="overview-grid">
  <section class="card overview-total">
    <h2>Personas en registros activos</h2>
    <strong class="count">{number.format(summary.people)}</strong>
    <a href={panelLink("registros", { actividad: "Activa" })}>Ver expedientes activos <span aria-hidden="true">→</span></a>
  </section>

  <section class="card overview-reception">
    <header><h2>Recepción</h2></header>
    {#each summary.periods as period (period.name)}
      <div class="line">
        <strong>{period.name}</strong>
        <span class={["pill", { good: period.open }]}>{period.open === null ? "Sin configurar" : period.open ? "Abierto" : "Cerrado"}</span>
      </div>
    {/each}
    <a href={panelLink("configuracion")}>Ver configuración <span aria-hidden="true">→</span></a>
  </section>

  <section class="card overview-occupancy">
    <header>
      <h2>Ocupación por comité</h2>
      <a href={panelLink("asignaciones")}>Ver asignaciones <span aria-hidden="true">→</span></a>
    </header>
    <p class="muted">Representaciones reservadas, ocupadas o no disponibles</p>
    {#if summary.committees.length}
      <div class="overview-meters">
        {#each summary.committees as committee (committee.name)}
          {@const used = committee.total - committee.free}
          {@const percent = committee.total ? Math.round(used * 100 / committee.total) : 0}
          <div class="meter">
            <div><strong>{committee.name}</strong><span aria-hidden="true">{percent} %</span></div>
            <progress value={percent} max="100" aria-label={committee.name + ": representaciones no libres"}></progress>
            <small>{used} de {committee.total} representaciones</small>
          </div>
        {/each}
      </div>
    {:else}
      <p class="muted">Aún no hay representaciones cargadas.</p>
    {/if}
  </section>
</div>

<section class="overview-followup">
  <h2>Pendientes operativos</h2>
  <div class="metrics">
    {#each metrics as metric (metric.name)}
      <a class="metric" href={metric.link}>
        <span>{metric.name}</span>
        <strong>{number.format(metric.value)}</strong>
        <span class="metric-arrow" aria-hidden="true">→</span>
      </a>
    {/each}
  </div>
</section>

<section class="card">
  <header>
    <div>
      <h2>Próximo lote</h2>
      <p class="muted">{summary.pending} de 10 inscripciones nuevas elegibles</p>
    </div>
    <a href={panelLink("asignaciones", { cola: "Elegible" })}>Ver registros elegibles <span aria-hidden="true">→</span></a>
  </header>
</section>

<section class="card">
  <header>
    <h2>Actividad reciente</h2>
    <a href={panelLink("auditoria")}>Ver auditoría <span aria-hidden="true">→</span></a>
  </header>
  {#each summary.events as event (event.id)}
    <div class="line">
      <div><strong>{event.action}</strong><small>{event.owner} · {event.actor}</small></div>
      <time>{event.date}</time>
    </div>
  {:else}
    <p class="muted">Sin actividad registrada.</p>
  {/each}
</section>
