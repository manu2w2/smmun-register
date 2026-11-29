<script lang="ts">
  import { onMount } from "svelte";
  import { page } from "$app/state";
  import { resolve } from "$app/paths";
  import { tableFor } from "./tables";
  import {
    financial,
    eligible,
    committees,
    occupancy,
    roles,
    type Role,
    type Section,
  } from "./model";
  import Detail from "./Detail.svelte";
  let { section, role }: { section: Section; role: Role } = $props();
  const table = $derived(tableFor(section));
  let query = $state(""),
    filters = $state<Record<string, string>>({}),
    detail = $state(""),
    release = $state("");
  let scenarioPayment = $state("");
  let mounted = $state(false);
  onMount(() => {
    mounted = true;
  });
  $effect(() => {
    if (!mounted) return;
    const params = page.url.searchParams;
    filters = Object.fromEntries(
      Object.keys(table.filters).map((k) => [k, params.get(k) || ""]),
    );
    query = "";
    scenarioPayment = params.get("pago") || "";
    release = params.get("liberada") || "";
    detail = params.get("folio") || "";
  });
  const denied = $derived(section === "usuarios" && financial(role));
  const rows = $derived(
    table.rows.filter(
      (r) =>
        Object.entries(filters).every(([k, v]) => !v || r.tags[k] === v) &&
        [r.search || "", ...r.cells]
          .join(" ")
          .toLocaleLowerCase("es")
          .includes(query.trim().toLocaleLowerCase("es")),
    ),
  );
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

{#if denied}<section class="card">
    <h2>Acceso restringido</h2>
    <p>
      La administración de usuarios corresponde a Tecnología y Secretaría
      General.
    </p>
  </section>
{:else}
  {#if section === "asignaciones"}<div class="card">
      <header>
        <div>
          <h2>Próximo lote</h2>
          <p>{eligible.length} de 10 inscripciones nuevas elegibles</p>
        </div>
        <button
          class="primary"
          onclick={() => (detail = "Asignar registros pendientes")}
          >Asignar registros pendientes</button
        >
      </header>
      <details>
        <summary>Ocupación e historial de ejecuciones</summary
        >{#each committees as c}{@const o = occupancy(c)}
          <p>
            <strong>{c}</strong> · {o.free} libres · {o.reserved} reservadas · {o.occupied}
            ocupadas · {o.percent} % · {o.people}/45 personas
          </p>{/each}
        <p>Lote L-001 · manual · propuesta DEL-0001.</p>
        <p>
          Lote L-002 · automático · DEL-0031 sin solución. Sus opciones ya
          estaban reservadas u ocupadas.
        </p>
      </details>
    </div>
  {:else if section === "catalogo"}<div class="card">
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
              ><th>Acción</th>{#each roles as r}<th>{r}</th>{/each}</tr
            ></thead
          ><tbody
            >{#each matrix as m}<tr
                ><td>{m[0]}</td>{#each roles as r}<td
                    >{(financial(r) ? m[2] : m[1]) ? "Sí" : "No"}</td
                  >{/each}</tr
              >{/each}</tbody
          >
        </table>
      </div>
    </details>{/if}
  <section class="card listing">
    <header>
      <h2>
        {{
          registros: "Expedientes",
          delegaciones: "Grupos institucionales",
          finanzas: "Revisión de pagos",
          asignaciones: "Bandeja de asignaciones",
          espera: "Orden de inscripción",
          catalogo: "Representaciones",
          configuracion: "Controles de la edición",
          usuarios: "Equipo organizador",
          auditoria: "Historial de cambios",
          resumen: "",
        }[section]}
      </h2>
      <div class="tools">
        {#if section === "registros"}<button
            class="primary"
            onclick={() => (detail = "Alta manual")}>Alta manual</button
          >{/if}<button onclick={() => (detail = "Exportar")}>Exportar</button>
      </div>
    </header>
    <div class="filters">
      <label
        >Buscar<input
          type="search"
          placeholder="Buscar en la bandeja…"
          bind:value={query}
        /></label
      >{#each Object.entries(table.filters) as [k, label]}<label
          >{label}<select aria-label={label} bind:value={filters[k]}
            ><option value="">Todos</option
            >{#each [...new Set(table.rows.map((r) => r.tags[k]))] as opt}<option
                >{opt}</option
              >{/each}</select
          ></label
        >{/each}
    </div>
    <small aria-live="polite">{rows.length} resultados</small>
    {#if rows.length}<div class="scroll">
        <table>
          <thead
            ><tr
              >{#each table.columns as c}<th>{c}</th>{/each}</tr
            ></thead
          ><tbody
            >{#each rows as r}<tr
                >{#each r.cells as v, i}<td
                    >{#if i === 0}<button
                        class="textbtn"
                        onclick={() => (detail = r.id)}>{v}</button
                      >{:else if table.columns[i] === "Estado" || table.columns[i] === "Pago" || table.columns[i] === "Asignación"}<span
                        class="pill"
                        class:pending={["En revisión", "Pendiente de aprobación", "Reservada"].includes(v)}
                        class:good={[
                          "Aprobado",
                          "Confirmada",
                          "Libre",
                          "Activa",
                        ].includes(v)}>{v}</span
                      >{:else}{v}{/if}</td
                  >{/each}</tr
              >{/each}</tbody
          >
        </table>
      </div>
    {:else}<h3>Sin resultados</h3>
      <p>Prueba con otro folio o cambia los filtros.</p>
      <button
        onclick={() => {
          query = "";
          filters = {};
        }}>Restablecer filtros</button
      >{/if}
  </section>
  {#if detail && (table.rows.some((r) => r.id === detail) || detail === "Exportar" || (section === "registros" && detail === "Alta manual") || (section === "asignaciones" && detail === "Asignar registros pendientes"))}{#key detail}<Detail
        {section}
        id={detail}
        {role}
        columns={table.columns}
        rows={rows.length}
        {release}
        {scenarioPayment}
        close={() => (detail = "")}
      />{/key}{/if}
{/if}
