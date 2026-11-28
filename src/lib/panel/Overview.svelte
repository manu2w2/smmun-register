<script lang="ts">
  import {
    registrations,
    payments,
    occupancy,
    committees,
    periods,
    eligible,
    events,
  } from "./model";
  import { panelLink } from "./links";
  const metrics = [
    {
      name: "Personas inscritas",
      value: registrations
        .filter((r) => r.status !== "Cancelado")
        .reduce((n, r) => n + r.members.length, 0),
      link: panelLink("registros", { actividad: "Activa" }),
      caption: "Inscripciones activas",
    },
    {
      name: "Pagos en revisión",
      value: payments.filter((p) => p.state === "En revisión").length,
      link: panelLink("finanzas", { estado: "En revisión" }),
      caption: "Revisar comprobantes",
    },
    {
      name: "Propuestas por aprobar",
      value: registrations.filter((r) => r.seat && !r.confirmed).length,
      link: panelLink("asignaciones", { estado: "Pendiente de aprobación" }),
      caption: "Revisar asignaciones",
    },
    {
      name: "En lista de espera",
      value: registrations.filter((r) => r.waiting).length,
      link: panelLink("espera"),
      caption: "Consultar solicitudes",
    },
  ];
</script>

<section class="hero">
  <div>
    <span class="kicker">SMMUN 2027</span>
    <h1>Resumen operativo</h1>
    <p>Registro y asignaciones del comité organizador.</p>
  </div>
  <div class="orbit" aria-hidden="true"><i></i><b>✦</b></div>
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
    {#each committees as c}{@const o = occupancy(c)}
      <div class="meter">
        <div><strong>{c}</strong><span>{o.percent} %</span></div>
        <progress value={o.percent} max="100" aria-label={c}></progress><small
          >{o.total - o.free} de {o.total} representaciones · {o.people}/45
          personas</small
        >
      </div>{/each}
  </section>
  <section class="card">
    <header><h2>Recepción</h2></header>
    {#each periods as p}<div class="line">
        <strong>{p.name}</strong><span class:good={p.open} class="pill"
          >{p.open ? "Abierto" : "Cerrado"}</span
        >
      </div>{/each}
    <a href={panelLink("configuracion")}>Ver configuración →</a>
    <hr />
    <h3>Siguiente lote</h3>
    <strong class="count">{eligible.length} <small>/ 10</small></strong>
    <p class="muted">Inscripciones nuevas elegibles</p>
    <a href={panelLink("asignaciones")}>Revisar pendientes →</a>
  </section>
</div>
<section class="card">
  <header>
    <h2>Actividad reciente</h2>
    <a href={panelLink("auditoria")}>Ver auditoría →</a>
  </header>
  {#each events as e}<div class="line">
      <div><strong>{e.action}</strong><small>{e.owner} · {e.actor}</small></div>
      <time>{e.date}</time>
    </div>{/each}
</section>
