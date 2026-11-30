<script lang="ts">
  import type { OverviewData } from "./staging-presentation";
  import { panelLink } from "./links";
  let { summary }: { summary: OverviewData } = $props();
  const metrics = $derived([
    { name: "Personas inscritas", value: summary.people, link: panelLink("registros", { actividad: "Activa" }), caption: "Inscripciones activas" },
    { name: "Pagos en revisión", value: summary.payments, link: panelLink("finanzas", { estado: "En revisión" }), caption: "Revisar comprobantes" },
    { name: "Propuestas por aprobar", value: summary.proposals, link: panelLink("asignaciones", { estado: "Pendiente de aprobación" }), caption: "Revisar asignaciones" },
    { name: "En lista de espera", value: summary.waiting, link: panelLink("espera"), caption: "Consultar solicitudes" },
  ]);
</script>

<section class="hero">
  <div>
    <span class="kicker">SMMUN 2027</span>
    <h1>Resumen operativo</h1>
    <p>Registro y asignaciones del comité organizador.</p>
  </div>
</section>
<div class="metrics">
  {#each metrics as m}<a class="metric" href={m.link}
      ><span>{m.name}</span><strong>{m.value}</strong><small
        >{m.caption} ↗</small
      ></a
    >{/each}
</div>
<div class="overview-grid">
  <section class="card">
    <header>
      <h2>Ocupación por comité</h2>
      <a href={panelLink("asignaciones")}>Ver asignaciones →</a>
    </header>
    <p class="muted">Representaciones con reserva o confirmación</p>
    {#each summary.committees as o (o.name)}{@const percent = Math.round((o.reserved + o.occupied) * 100 / o.total)}
      <div class="meter">
        <div><strong>{o.name}</strong><span>{percent} %</span></div>
        <progress value={percent} max="100" aria-label={o.name}></progress><small
          >{o.reserved + o.occupied} de {o.total} representaciones · {o.people}/45
          personas</small
        >
      </div>{:else}<p class="muted">Aún no hay representaciones cargadas.</p>{/each}
  </section>
  <section class="card">
    <header><h2>Recepción</h2></header>
    {#each summary.periods as p (p.name)}<div class="line">
        <strong>{p.name}</strong><span class:good={p.open} class="pill"
          >{p.open === null ? "Sin configurar" : p.open ? "Abierto" : "Cerrado"}</span
        >
      </div>{/each}
    <a href={panelLink("configuracion")}>Ver configuración →</a>
    <hr />
    <h3>Siguiente lote</h3>
    <strong class="count">{summary.pending} <small>/ 10</small></strong>
    <p class="muted">Inscripciones nuevas elegibles</p>
    <a href={panelLink("asignaciones")}>Revisar pendientes →</a>
  </section>
</div>
<section class="card">
  <header>
    <h2>Actividad reciente</h2>
    <a href={panelLink("auditoria")}>Ver auditoría →</a>
  </header>
  {#each summary.events as e (e.id)}<div class="line">
      <div><strong>{e.action}</strong><small>{e.owner} · {e.actor}</small></div>
      <time>{e.date}</time>
    </div>{:else}<p class="muted">Sin actividad registrada.</p>{/each}
</section>
