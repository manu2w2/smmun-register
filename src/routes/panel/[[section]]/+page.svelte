<script lang="ts">
  import { onMount } from "svelte";
  import { invalidateAll } from "$app/navigation";
  import type { PageProps } from "./$types";
  import { sections, roles, type Role } from "../../../lib/panel/navigation";
  import { panelLink } from "../../../lib/panel/links";
  import Catalog from "../../../lib/panel/Catalog.svelte";
  import BrandLogo from "../../../lib/brand/BrandLogo.svelte";

  import "../../../lib/panel/panel.css";
  import StagingOperations from "../../../lib/panel/StagingOperations.svelte";
  let { data, form }: PageProps = $props();
  let role = $state<Role>("Tecnología"),
    menu = $state(false);
  onMount(() => {
    if (!data.demo) return;
    const saved = sessionStorage.getItem("smmun-demo-role");
    if (roles.includes(saved as Role)) role = saved as Role;
  });
  function changeRole(e: Event) {
    role = (e.currentTarget as HTMLSelectElement).value as Role;
    sessionStorage.setItem("smmun-demo-role", role);
  }
  const icons = {
    resumen: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
    registros: "M5 4h14v16H5z M8 9h8 M8 13h8",
    delegaciones: "M3 9l9-6 9 6 M4 10h16 M6 10v9 M12 10v9 M18 10v9 M3 20h18",
    finanzas: "M3 6h18v13H3z M3 10h18 M6 15h4",
    asignaciones: "M4 5h6v5H4z M14 14h6v5h-6z M7 10v6h7",
    espera: "M12 3a9 9 0 1 0 .1 0 M12 7v5l3 2",
    catalogo: "M3 5l9-2 9 2v14l-9 2-9-2z M12 3v18",
    configuracion: "M3 7h18 M3 17h18 M8 4v6 M16 14v6",
    usuarios: "M12 4a4 4 0 1 0 .1 0 M4 21v-2a8 8 0 0 1 16 0v2",
    auditoria: "M4 5h16v15H4z M8 9h8 M8 13h6",
  };
  const descriptions: Record<string, string> = {

    delegaciones: "Instituciones, pagos colectivos y avance de inscripción.",
    finanzas: "Comprobantes, correcciones y pagos de la edición.",


    catalogo: "Representaciones y disponibilidad por comité.",
    configuracion: "Recepción, tarifas y documentos de Our Spark.",
    usuarios: "Personal autorizado y permisos por rol.",
    auditoria: "Trazabilidad de las operaciones del comité organizador.",
  };
</script>

<svelte:head><title>{data.title} · Panel SMMUN 2027</title></svelte:head>
<div class="console" data-sveltekit-reload>
  <a class="skip" href="#contenido">Saltar al contenido</a>
  <aside>
    <div class="brand">
      <BrandLogo decorative />
      <div>SMMUN<small>OUR SPARK · 2027</small></div>
    </div>
    <button
      class="menu"
      aria-expanded={menu}
      aria-controls="navigation"
      onclick={() => (menu = !menu)}>Menú <span class="menu-chevron" aria-hidden="true"></span></button
    >
    <nav id="navigation" class:expanded={menu} aria-label="Panel de control">
      {#each sections as [slug, label, group], i (slug)}
        {#if sections[i - 1]?.[2] !== group}<p class="navgroup">{group}</p>{/if}
        <a
          href={panelLink(slug)}
          aria-current={data.section === slug ? "page" : undefined}
          onclick={() => (menu = false)}
          ><svg aria-hidden="true" viewBox="0 0 24 24"
            ><path d={icons[slug]} /></svg
          >{label}</a
        >{/each}
    </nav>
    <small class="aside-footer">Comité organizador</small>
  </aside>
  <div class="work">
    <div class="top">
      <div class="edition">
        <span class="kicker">Our Spark · 2027</span>
        {#if data.demo || data.live || data.liveError}
          <small class="edition-status">{data.demo ? "Datos ficticios" : "Edición de prueba"}</small>
        {/if}
      </div>
      {#if data.demo}<label
        >Rol de prueba <select value={role} onchange={changeRole}
          >{#each roles as r (r)}<option>{r}</option>{/each}</select
        ></label>{:else}
        <div class="tools">
          <span>{data.role}</span>
          <form method="POST" action="/acceso/salir"><button class="spark-button--secondary">Cerrar sesión</button></form>
        </div>
      {/if}
    </div>
    <main id="contenido" tabindex="-1">
      {#if import.meta.env.DEV && data.demo}
        {#await import("../../../lib/panel/DemoSection.svelte")}
          <p class="panel-loading" role="status">Cargando {data.title}…</p>
        {:then { default: DemoSection }}
          <DemoSection section={data.section} {role} title={data.title} description={descriptions[data.section]} />
        {:catch}
          <p role="alert">No se pudo cargar esta sección.</p>
          <button onclick={() => location.reload()}>Volver a intentar</button>
        {/await}
      {:else if data.live || data.liveError}
        {#if data.section !== "resumen" || data.liveError}
          <div class="pageheading"><h1>{data.title}</h1>{#if descriptions[data.section]}<p>{descriptions[data.section]}</p>{/if}</div>
        {/if}
        {#if form?.message}<p class="notice" role="status">{form.message}</p>{/if}
        {#if form?.codes?.length}
          <h2>Códigos para este pago</h2>
          <p>Cópialos ahora para el ensayo. Se muestran una vez.</p>
          <ul>{#each form.codes as item}<li>{item.name} · <code>{item.code}</code></li>{/each}</ul>
        {/if}
        {#if form?.credentials}
          <p>Cuenta y contraseña temporal. Se muestran una vez.</p>
          <p><code>{form.credentials.email}</code> · <code>{form.credentials.password}</code></p>
        {/if}
        {#if data.liveError}
          <section class="card">
            <p role="alert">No se pudo cargar esta parte del panel.</p>
            <button type="button" onclick={() => invalidateAll()}>Reintentar consulta</button>
          </section>
        {:else}<StagingOperations section={data.section} snapshot={data.live} assignments={data.assignments}
          overview={data.overview} manualSettings={data.manualSettings} people={data.people} requestId={data.requestId} />{/if}
      {:else if data.section === "catalogo"}
        <Catalog sharedSession />
      {:else}
        <div class="pageheading"><h1>{data.title}</h1>
          {#if data.section === "resumen"}
            <p>Consulta las representaciones y su disponibilidad para la edición.</p>
            <a href={panelLink("catalogo")}>Abrir catálogo</a>
          {:else}<p>Esta sección está pendiente de habilitación.</p>{/if}
        </div>
      {/if}
    </main>
  </div>
</div>
