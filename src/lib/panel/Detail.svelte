<script lang="ts">
  import { onMount, tick } from "svelte";
  import {
    registrations,
    payments,
    paymentFor,
    assignment,
    modality,
    compatible,
    group,
    groups,
    groupName,
    roster,
    officialMembers,
    money,
    eligible,
    roles,
    staff,
    events,
    seats,
    seatState,
    financial,
    periods,
    type Section,
    type Role,
  } from "./model";
  import { panelLink } from "./links";
  import ManualEntry from "./ManualEntry.svelte";
  let {
    section,
    id,
    role,
    columns,
    rows,
    release = "",
    scenarioPayment = "",
    close,
  }: {
    section: Section;
    id: string;
    role: Role;
    columns: string[];
    rows: number;
    release?: string;
    scenarioPayment?: string;
    close: () => void;
  } = $props();
  let dialog: HTMLDialogElement, heading: HTMLHeadingElement, discard: HTMLDialogElement;
  let changed = $state(false);

  function requestClose(event: Event) {
    event.preventDefault();
    if (changed && !result) discard.showModal();
    else close();
  }
  onMount(() => {
    const opener = document.activeElement as HTMLElement;
    dialog.showModal();
    return () => {
      dialog?.close();
      opener?.focus();
    };
  });
  const reg = $derived(registrations.find((r) => r.id === id));
  const originalPayment = $derived(reg ? paymentFor(reg) : undefined);
  const pay = $derived(payments.find((p) => p.id === id));
  const member = $derived(staff.find((s) => s.id === id));
  const event = $derived(events.find((e) => e.id === id));
  const rep = $derived(seats.find((s) => s.id === id));
  const isGroup = $derived(groups.includes(id));
  const previewPaid = $derived(
    !!scenarioPayment &&
      section === "asignaciones" &&
      payments.some(
        (p) =>
          p.id === scenarioPayment &&
          p.owner === id &&
          p.state === "En revisión",
      ),
  );
  const approved = $derived(
    reg && (previewPaid || paymentFor(reg)?.state === "Aprobado"),
  );
  const destinations = $derived(
    reg ? compatible(reg, section === "espera" ? release : undefined) : [],
  );
  const canFinance = $derived(financial(role));
  let action = $state(""),
    result = $state(""),
    error = $state(""),
    next = $state(""),
    nextLabel = $state("");
  let school = $state(""),
    partner = $state("");
  let proposed = $state("");
  let selected = $state(""),
    reason = $state(""),
    field = $state("");
  const special = $derived(
    ["Alta manual", "Exportar", "Asignar registros pendientes"].includes(id),
  );
  const period = $derived(periods.find((p) => p.name === id));
  const tariff = $derived(
    ["Individual", "Codelegación", "Oficial"].includes(id),
  );
  const actions = $derived.by(() => {
    if (special) return [id];
    if (section === "registros" && reg && reg.status !== "Cancelado")
      return [
        "Editar registro",
        "Cancelar registro",
        ...(reg.members.length === 2
          ? ["Baja de integrante", "Sustituir integrante"]
          : []),
      ];
    if (section === "finanzas" && pay && canFinance)
      return pay.state === "En revisión"
        ? ["Aprobar pago", "Solicitar corrección"]
        : pay.state === "Aprobado"
          ? ["Registrar reembolso"]
          : [];
    if (
      section === "asignaciones" &&
      reg &&
      approved &&
      reg.status !== "Cancelado"
    )
      return [
        ...((reg.seat || proposed) && !reg.confirmed
          ? ["Confirmar asignación"]
          : []),
        ...(destinations.length ? ["Reasignar representación"] : []),
      ];
    if (section === "espera" && reg && canFinance)
      return [
        "Preparar aviso de vacante",
        ...(approved ? ["Reasignar representación"] : []),
      ];
    if (section === "delegaciones" && id === group)
      return ["Sustituir integrante oficial", "Cancelar DO"];
    if (section === "configuracion" && (!period || !canFinance))
      return ["Editar configuración"];
    if (section === "usuarios" && !canFinance) return ["Cambiar rol"];
    return [];
  });
  async function start(value: string) {
    changed = false;
    action = value;
    selected = "";
    reason = "";
    field = "";
    result = "";
    error = "";
    if (value === "Editar registro" && reg) {
      field = reg.members[0];
      school = reg.school;
      partner = reg.members[1] || "";
    }
    await tick();
    dialog.scrollTop = 0;
    heading.focus();
  }
  function link(
    section: Section,
    label: string,
    params: Record<string, string>,
  ) {
    next = panelLink(section, params);
    nextLabel = label;
  }
  async function submit(e: SubmitEvent) {
    e.preventDefault();
    error = "";
    next = "";
    if (!actions.includes(action)) return;
    const data = new FormData(e.currentTarget as HTMLFormElement);
    let message = "";
    if (action === "Alta manual") {
      if (data.get("codigo0") && data.get("codigo0") === data.get("codigo1")) {
        error = "Cada integrante necesita un código distinto de la misma DO.";
        return;
      }
      message =
        "Se recibiría una inscripción " +
        data.get("modalidad") +
        " de " +
        data.get("persona0") +
        " con sus preferencias. " +
        (data.has("codigo0")
          ? "Los códigos acreditarían el pago colectivo."
          : "El comprobante quedaría en revisión.") +
        " La asignación seguiría pendiente.";
    } else if (action === "Exportar")
      message =
        field +
        " · " +
        rows +
        " filas. Columnas incluidas: " +
        columns.join(", ") +
        ".";
    else if (action === "Asignar registros pendientes") {
      message =
        "Se evaluarían " +
        eligible.length +
        " inscripciones elegibles: " +
        eligible.map((r) => r.id).join(", ") +
        ". Cada propuesta reservaría una representación y requeriría aprobación.";
      link("asignaciones", "Revisar una propuesta de muestra", {
        folio: "DEL-0001",
      });
    } else if (action === "Aprobar pago" && pay) {
      message =
        pay.id +
        " pasaría a Aprobado. " +
        (pay.owner === group
          ? "Se generarían " +
            pay.people +
            " códigos para los nuevos integrantes y se prepararía un correo al faculty."
          : "La inscripción quedaría elegible para revisión de asignación.");
      link(
        pay.owner === group ? "delegaciones" : "asignaciones",
        pay.owner === group
          ? "Ver DO y códigos"
          : "Ver expediente de asignación",
        { folio: pay.owner, pago: pay.id },
      );
    } else if (action === "Solicitar corrección")
      message =
        "El pago seguiría En revisión. El correo al responsable solicitaría esta corrección: " +
        reason;
    else if (action === "Registrar reembolso")
      message =
        "El pago pasaría a Reembolsado. Quedaría registrada la devolución realizada fuera del sistema. Motivo: " +
        reason;
    else if (action === "Editar registro")
      message =
        "El expediente mostraría a " +
        field +
        (partner ? " y " + partner : "") +
        " de " +
        school +
        ". Las preferencias originales se conservarían.";
    else if (action === "Cancelar registro" && reg) {
      message =
        reg.id +
        " pasaría a Cancelado. " +
        (reg.seat ? "Se liberaría " + reg.seat + ". " : "") +
        (reg.official ? "Se invalidarían sus códigos oficiales. " : "") +
        "Se registraría el motivo: " +
        reason;
      link(
        "espera",
        "Revisar lista de espera",
        reg.seat ? { liberada: reg.seat } : {},
      );
    } else if (action === "Cancelar DO") {
      message =
        "Se cancelarían las inscripciones " +
        registrations
          .filter((r) => r.official)
          .map((r) => r.id)
          .join(", ") +
        ". Se liberarían sus representaciones y se invalidarían los " +
        roster.length +
        " códigos, incluidos los disponibles. Los pagos conservarían su historial.";
      link("espera", "Revisar lista de espera", {
        liberada: registrations[0].seat!,
      });
    } else if (
      action.startsWith("Sustituir") ||
      action === "Baja de integrante"
    ) {
      message =
        action === "Baja de integrante"
          ? selected +
            " saldría de la codelegación. La otra persona conservaría su representación como individual, sin devolución parcial."
          : selected +
            " sería sustituido por " +
            field +
            (reg?.official || isGroup ? " dentro de " + group : "") +
            ". Se conservaría el historial.";
    } else if (action === "Confirmar asignación" && reg) {
      message =
        reg.id +
        " quedaría confirmada en " +
        (proposed || reg.seat) +
        ". La representación pasaría a ocupada y se prepararía un correo por cada dirección distinta de los participantes.";
    } else if (action === "Reasignar representación" && reg) {
      if (!approved || !destinations.some((s) => s.id === selected)) {
        error =
          "Se requiere pago aprobado y una representación compatible libre.";
        return;
      }
      if (
        (reg.confirmed || !reg.preferences.includes(selected)) &&
        !reason.trim()
      ) {
        error = "Indica la justificación del cambio.";
        return;
      }
      proposed = selected;
      message =
        reg.id +
        " pasaría a " +
        selected +
        ". " +
        (reg.confirmed
          ? "Se conservaría la confirmación y se notificaría el cambio solicitado."
          : "La representación quedaría reservada, pendiente de aprobación.") +
        (reg.seat ? " Se liberaría " + reg.seat + "." : "");
    } else if (action === "Preparar aviso de vacante")
      message =
        "Se contactaría al responsable por " +
        selected +
        " con plazo hasta " +
        field +
        ". La vacante seguiría libre. " +
        (approved
          ? "Pago ya acreditado."
          : "Finanzas solicitaría el pago antes de reservar.");
    else if (action === "Cambiar rol") {
      if (member?.role === role && financial(field as Role)) {
        error = "No puedes concederte autorización para aprobar pagos.";
        return;
      }
      message =
        member?.name + " pasaría de " + member?.role + " a " + field + ".";
    } else if (action === "Editar configuración") {
      message = period
        ? id +
          " pasaría a " +
          (period.open ? "cerrado" : "abierto") +
          " para la recepción pública."
        : id +
          " se actualizaría a " +
          field +
          ". " +
          (tariff
            ? "Solo afectaría nuevos pagos. Los expedientes existentes conservarían su tarifa."
            : "Se aplicaría a la edición Our Spark.");
    }
    result = message;
    await tick();
    heading.focus();
  }
</script>

<dialog bind:this={dialog} oncancel={requestClose} aria-labelledby="detail-title">
  <div class="dialog-head">
    <span class="kicker">OUR SPARK · VISTA PREVIA</span><button
      class="iconbtn"
      aria-label="Cerrar detalle"
      onclick={requestClose}>×</button
    >
  </div>
  <h2 id="detail-title" bind:this={heading} tabindex="-1">
    {result ? "Vista previa del resultado" : action && !special ? action + " · " + id : id}
  </h2>
  {#if result}<p class="notice">{id} · {result}</p>
    {#if action === "Reasignar representación" && !reg?.confirmed}<button
        onclick={() => start("Confirmar asignación")}
        >Revisar confirmación de {id}</button
      >{/if}{#if next}<a class="button" href={next} onclick={close}
        >{nextLabel} →</a
      >{/if}<button onclick={close}>Volver a la bandeja</button>
  {:else if action || special}
    {#if !action}<p>
        {id === "Exportar"
          ? "Revisa el formato y las columnas permitidas para la selección actual."
          : id === "Alta manual"
            ? "Crear un expediente ficticio desde el comité organizador."
            : "Procesar pendientes elegibles sin esperar el lote de diez."}
      </p>
      <button onclick={() => start(id)}>Continuar</button>
    {:else}<form onsubmit={submit} oninput={() => (changed = true)}>
        {#if action === "Aprobar pago" && pay}
          <p class="notice">
            {pay.owner} · {pay.type} · {money(pay.amount)} MXN
            {#if pay.owner === group}
              <br />Se generarían {pay.people} códigos. La asignación seguiría pendiente.
            {:else}
              <br />La inscripción pasaría a revisión de asignación.
            {/if}
          </p>
        {:else if action === "Cancelar DO"}
          <p class="notice">
            Se cancelarían {registrations.filter((r) => r.official).map((r) => r.id).join(", ")},
            se liberarían sus plazas y se invalidarían {roster.length} códigos.
            Se conservaría el historial de pagos.
          </p>
        {:else if action === "Cancelar registro" && reg}
          <p class="notice">
            Se cancelaría la inscripción de {reg.members.join(" y ")}.
            {#if reg.seat}Se liberaría {reg.seat}.{/if}
            {#if reg.official}Se invalidarían sus códigos oficiales.{/if}
          </p>
        {:else if action === "Baja de integrante"}
          <p class="notice">La otra persona conservaría la representación como individual, sin devolución parcial.</p>
        {:else if action === "Confirmar asignación" && reg}
          <p class="notice">Se confirmaría {proposed || reg.seat} para {reg.members.join(" y ")}. La plaza pasaría a ocupada.</p>
        {:else if action === "Reasignar representación" && reg?.seat}
          <p class="notice">Se liberaría la plaza actual de {reg.seat} al reasignar.</p>
        {/if}
        {#if action === "Alta manual"}<ManualEntry />
        {:else if action === "Exportar"}<label
            >Formato<select required bind:value={field}
              ><option value="">Seleccionar</option
              >{#each ["CSV", "Excel", "Google Sheets"] as f (f)}<option>{f}</option
                >{/each}</select
            ></label
          >
        {:else if action === "Reasignar representación" || action === "Preparar aviso de vacante"}
          <label
            >Vacante compatible<select required bind:value={selected}
              ><option value="">Seleccionar</option
              >{#each destinations as s (s.id)}<option>{s.id}</option>{/each}</select
            ></label
          >
          {#if action === "Preparar aviso de vacante"}<label
              >Plazo de respuesta<input
                type="datetime-local"
                required
                bind:value={field}
              /></label
            >
          {:else}{#if reg?.confirmed}<label class="check"
                ><input type="checkbox" required /> Solicitud recibida por correo
                de la persona participante</label
              >{/if}
            {#if reg?.confirmed || (selected && !reg?.preferences.includes(selected))}<label
                >Justificación de la excepción<textarea
                  required
                  bind:value={reason}
                ></textarea></label
              >{/if}{/if}
        {:else if action === "Cambiar rol"}<label
            >Nuevo rol<select required bind:value={field}
              ><option value="">Seleccionar</option
              >{#each roles.filter((x) => x !== member?.role) as r (r)}<option
                  >{r}</option
                >{/each}</select
            ></label
          >
        {:else if action === "Editar configuración"}{#if period}<p>
              {period.open ? "Cerrar" : "Abrir"} la recepción de {id.toLowerCase()}.
            </p>{:else}<label
              >{tariff ? "Importe por persona (MXN)" : id}<input
                required
                type={tariff
                  ? "number"
                  : id === "Inicio del modelo"
                    ? "date"
                    : id === "Requisitos"
                      ? "text"
                      : "url"}
                min="0.01"
                step="0.01"
                oninput={(e) => (field = e.currentTarget.value)}
              /></label
            >{/if}
        {:else if action === "Editar registro"}
          <p>Se conservarán el pago, las preferencias y la asignación.</p>
          <label
            >Responsable<input required bind:value={field} /></label
          >{#if reg?.members.length === 2}<label
              >Segundo integrante<input required bind:value={partner} /></label
            >{/if}<label
            >Institución<input required bind:value={school} /></label
          >
        {:else if action.startsWith("Sustituir") || action === "Baja de integrante"}<label
            >Integrante<select required bind:value={selected}
              ><option value="">Seleccionar</option
              >{#each isGroup ? roster.slice(5) : reg?.members || [] as n, i (i)}<option
                  >{n}</option
                >{/each}</select
            ></label
          >
          {#if action !== "Baja de integrante"}<label
              >Nombre de reemplazo<input required bind:value={field} /></label
            >{#if isGroup || reg?.official}<label class="check"
                ><input type="checkbox" required /> Pertenece a la misma DO</label
              >{/if}{/if}
        {:else if ["Solicitar corrección", "Registrar reembolso", "Cancelar registro", "Cancelar DO"].includes(action)}<label
            >Motivo<textarea required bind:value={reason}></textarea></label
          >
          {#if action === "Registrar reembolso"}<label class="check"
              ><input required type="checkbox" /> Finanzas ya realizó la devolución</label
            >{/if}
        {:else}<p>
            {id} · {action === "Asignar registros pendientes"
              ? eligible.length + " inscripciones elegibles"
              : action}
          </p>{/if}
        {#if error}<p role="alert">{error}</p>{/if}
        <footer>
          <button class="primary">Ver resultado</button><button
            type="button"
            onclick={requestClose}>Cerrar</button
          >
        </footer>
      </form>{/if}
  {:else}
    {#if reg}
      {#if previewPaid}<p class="notice">
          Escenario de {scenarioPayment} · pago aprobado en vista previa.
        </p>{/if}
      <h3>{reg.members.join(" y ")}</h3>
      {#if actions.includes("Editar registro")}
        <button class="primary" onclick={() => start("Editar registro")}>Editar registro</button>
      {/if}
      <p>
        {reg.school} · {modality(reg)} · {reg.official
          ? group
          : "Independiente"}
      </p>
      <dl>
        <dt>Responsable</dt>
        <dd>{reg.members[0]}</dd>
        <dt>Registro</dt>
        <dd>{reg.status}</dd>
        <dt>Pago</dt>
        <dd>
          {previewPaid
            ? "Aprobado (vista previa)"
            : paymentFor(reg)?.state || "Sin pago"}
        </dd>
        <dt>Asignación</dt>
        <dd>{assignment(reg)} {reg.seat || ""}</dd>
      </dl>
      {#if originalPayment}<a
          data-sveltekit-reload="false"
          href={panelLink("finanzas", { folio: originalPayment.id })}
          onclick={close}>Consultar {originalPayment.id} →</a
        >{/if}
      <details>
      <summary>Preferencias originales ({reg.preferences.length})</summary>
      {#if reg.preferences.length}<ol>
          {#each reg.preferences as pref (pref)}<li>{pref}</li>{/each}
        </ol>{:else}<p>Sin preferencias. Requiere asignación manual.</p>{/if}
      </details>
      {#if section === "espera"}<p>
          {destinations.length} vacantes compatibles · Recepción {reg.date.replace(
            "T",
            " ",
          )}
        </p>{:else if section === "asignaciones" && !approved}<p class="notice">
          Se requiere pago aprobado para reservar una representación.
        </p>{/if}
      <details>
        <summary>Historial y acceso a datos</summary>
        <p>
          Recibido el {reg.date.replace("T", " ")}. Datos médicos y de
          emergencia restringidos.
        </p>
        {#each events.filter((e) => e.owner === id) as e (e.id)}<p>
            {e.date} · {e.action}
          </p>{/each}
      </details>
    {:else if pay}<h3>{pay.type} · {pay.state}</h3>
      <dl>
        <dt>Expediente</dt>
        <dd>{pay.owner}</dd>
        <dt>Importe esperado</dt>
        <dd>{money(pay.amount)}</dd>
        <dt>Tarifa de muestra</dt>
        <dd>{money(pay.amount / pay.people)} × {pay.people} personas</dd>
      </dl>
      <details>
        <summary>Consultar comprobante ficticio</summary>
        <p>Recibo de muestra · {pay.id} · {money(pay.amount)} MXN</p>
      </details>
      {#if !canFinance}<p class="notice">
          Revisión de solo lectura para {role}.
        </p>{/if}
    {:else if isGroup}<h3>{groupName(id)}</h3>
      {#if id === group}{#each payments.filter((p) => p.owner === id && p.id === scenarioPayment && p.state === "En revisión") as p (p.id)}<p
            class="notice"
          >
            Escenario de {p.id} · la ampliación añadiría {p.people} integrantes pagados
            y {p.people} códigos disponibles.
          </p>{/each}
        <p>Faculty FAC-0001 · Eva Monte</p>
        <p>
          {roster.length} integrantes pagados · {officialMembers.length} inscritos
          · {roster.length - officialMembers.length} códigos disponibles
        </p>
        <h3>Pago inicial y ampliaciones</h3>
        {#each payments.filter((p) => p.owner === id) as p (p.id)}<p>
            <a data-sveltekit-reload="false" href={panelLink("finanzas", { folio: p.id })} onclick={close}
              >{p.id} · {p.type}</a
            >
            · {p.state} · {p.people} personas
          </p>{/each}
        <details>
          <summary>Integrantes y uso de códigos</summary
          >{#each roster as name, i (i)}<div class="line">
              {name}<small
                >{officialMembers.includes(name)
                  ? "Usado · inscrito"
                  : "Disponible"}</small
              >
            </div>{/each}
        </details>
        <p>
          El faculty puede solicitar el reenvío de códigos por correo.
        </p>{:else}<p>
          DO cancelada. Códigos invalidados y plazas liberadas.
        </p>{/if}
    {:else if event}<p>{event.date} · {event.actor}</p>
      <h3>{event.action}</h3>
      <dl>
        <dt>Antes</dt>
        <dd>{event.before}</dd>
        <dt>Después</dt>
        <dd>{event.after}</dd>
        <dt>Motivo</dt>
        <dd>{event.reason}</dd>
      </dl>
      <a
        href={panelLink(
          groups.includes(event.owner) ? "delegaciones" : "registros",
          { folio: event.owner },
        )}
        onclick={close}>Abrir {event.owner} →</a
      >
    {:else if rep}<p>
        {rep.type} · {seatState(rep.id)} · {rep.pair ? "Admite" : "Sin"} codelegación
      </p>
    {:else if member}<p>{member.name} · {member.role}</p>
    {:else}<p>
        {period
          ? period.open
            ? "Recepción abierta"
            : "Recepción cerrada"
          : "Pendiente de configurar"}
      </p>{/if}
    {#if actions.length}<footer>
        {#each actions.filter((a) => a !== "Editar registro" && !a.startsWith("Cancelar") && !a.startsWith("Baja")) as a (a)}
          <button onclick={() => start(a)}>{a}</button>
        {/each}
      </footer>{/if}
    {#if actions.includes("Cancelar registro") || actions.includes("Cancelar DO")}
      <details>
        <summary>Bajas y cancelaciones</summary>
        <footer>
          {#each actions.filter((a) => a.startsWith("Cancelar") || a.startsWith("Baja")) as a (a)}
            <button onclick={() => start(a)}>{a}</button>
          {/each}
        </footer>
      </details>
    {/if}
  {/if}
</dialog>

<dialog bind:this={discard} aria-labelledby="discard-title">
  <h2 id="discard-title">¿Descartar los cambios?</h2>
  <p>Si sales ahora perderás los datos que escribiste en {id}.</p>
  <footer>
    <button class="primary" onclick={() => discard.close()}>Seguir editando</button>
    <button onclick={() => { discard.close(); close(); }}>Descartar y salir</button>
  </footer>
</dialog>
