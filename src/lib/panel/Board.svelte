<script lang="ts">
  import { onMount } from "svelte";
  import { afterNavigate } from "$app/navigation";
  import { page } from "$app/state";
  import { resolve } from "$app/paths";
  import { tableFor } from "./tables";
  import {
    financial,
    roles,
    type Role,
    type Section,
  } from "./model";
  import Finance from "./Finance.svelte";
  import Detail from "./Detail.svelte";
  import Listing from "./Listing.svelte";
  let { section, role }: { section: Section; role: Role } = $props();
  const table = $derived(tableFor(section));
  import AssignmentDesk from "./AssignmentDesk.svelte";
  import { demoDesk, simulate } from "./demo-assignments.svelte";
  let detail = $state(""),
    release = $state("");
  let scenarioPayment = $state("");
  function syncDetail() {
    const params = page.url.searchParams;
    scenarioPayment = params.get("pago") || "";
    release = params.get("liberada") || "";
    detail = section === "finanzas" ? "" : params.get("folio") || "";
  }
  onMount(syncDetail);
  afterNavigate(syncDetail);
  const record = $derived(table.rows.find(row => row.id === detail)?.record);
  const denied = $derived(section === "usuarios" && financial(role));
  let exportRows = $state(0);
  const matrix = [
    ["Consultar y modificar registros", true, true],
    ["Consultar comprobantes", true, true],
    ["Aprobar pagos y gestionar espera", false, true],
    ["Ejecutar lotes, reasignar y aprobar asignaciones", true, true],
    ["Configurar tarifas", true, true],
    ["Abrir y cerrar recepción", true, false],
    ["Administrar usuarios", true, false],
    ["Consultar auditoría", true, true],
  ] as const;
</script>

{#snippet listing()}
  <Listing
    {section}
    title={{
      registros: "Expedientes", delegaciones: "Grupos institucionales", finanzas: "Revisión de pagos", emergencias: "Emergencias",
      asignaciones: "Bandeja de asignaciones", espera: "Orden de inscripción", catalogo: "Representaciones",
      configuracion: "Controles de la edición", usuarios: "Equipo organizador", auditoria: "Historial de cambios", resumen: "",
    }[section]}
    {table}
    onSelect={(id) => (detail = id)}
    onExport={(rows) => { exportRows = rows.length; detail = "Exportar"; }}
  >
    {#snippet tools()}
      {#if section === "registros"}
        <button class="primary" onclick={() => (detail = "Alta manual")}>Alta manual</button>
      {/if}
    {/snippet}
  </Listing>
{/snippet}

{#if section === "finanzas"}
  <Finance {table} demo canFinance={role === "Finanzas"} hasReceipt={() => true}
    hasPlacement={id => demoDesk().rows.some(row => row.folio === id && !!row.representation)} onRecord={(id) => detail = id} />
  {#if record}
    <Detail section={record.section} id={record.folio} {role} columns={tableFor(record.section).columns}
      rows={0} close={() => detail = ""} />
  {/if}
{:else if section === "asignaciones"}
  <AssignmentDesk data={demoDesk()} {simulate} />
{:else if denied}<section class="card">
    <h2>Acceso restringido</h2>
    <p>
      La administración de usuarios corresponde a Tecnología y Secretaría
      General.
    </p>
  </section>
{:else}
  {#if section === "catalogo"}<div class="card">
      <header>
        <div>
          <h2>Sincronización del catálogo</h2>
          <p>
            Edición Our Spark 2027 · datos de muestra · sin ejecuciones en esta
            vista.
          </p>
        </div>
        <a href={resolve("catalogo/")}>Abrir consulta autenticada ↗</a>
      </header>
    </div>
  {:else if section === "espera" && release}<p class="notice">
      Escenario de cancelación · {release} quedaría libre. Revisa la compatibilidad
      en cada expediente.
    </p>
  {:else if section === "usuarios"}<details class="card">
      <summary>Matriz de permisos</summary>
      <div class="scroll">
        <table>
          <thead
            ><tr
              ><th>Acción</th>{#each roles as r (r)}<th>{r}</th>{/each}</tr
            ></thead
          ><tbody
            >{#each matrix as m (m[0])}<tr
                ><td>{m[0]}</td>{#each roles as r (r)}<td
                    >{(financial(r) ? m[2] : m[1]) ? "Sí" : "No"}</td
                  >{/each}</tr
              >{/each}</tbody
          >
        </table>
      </div>
    </details>{/if}
  {@render listing()}
  {#if detail && (table.rows.some((r) => r.id === detail) || detail === "Exportar" || (section === "registros" && detail === "Alta manual"))}{#key detail}<Detail
        {section}
        id={detail}
        {role}
        columns={table.columns}
        rows={exportRows}
        {release}
        {scenarioPayment}
        close={() => (detail = "")}
      />{/key}{/if}
{/if}
