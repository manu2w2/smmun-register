<script lang="ts">
  import { onMount, tick } from "svelte";
  import { financeAction, simulatedGroup, states, type Member, type Overview } from "./faculty-mail";
  import { panelLink } from "./links";
  import type { Row } from "./tables";

  let { payment, demo = false, groupRows = [], demoMail = {} }: {
    payment?: string; demo?: boolean; groupRows?: Row[]; demoMail?: Record<string, number>;
  } = $props();

  let folio = $state("");
  let info = $state<Overview>();
  let filter = $state("");
  let query = $state("");
  let onlyPayment = $state(false);
  let loading = $state(false);
  let saving = $state(false);
  let copying = $state("");
  let error = $state("");
  let message = $state("");
  let confirmBox = $state<HTMLDialogElement>();
  let requestId = crypto.randomUUID();
  let timer: ReturnType<typeof setTimeout>;
  let disposed = false;
  const date = new Intl.DateTimeFormat("es-MX", {
    timeZone: "America/Mexico_City", dateStyle: "medium", timeStyle: "short",
  });
  const counts = $derived({
    Disponible: info?.codes.filter(c => c.status === "Disponible").length ?? 0,
    Utilizado: info?.codes.filter(c => c.status === "Utilizado").length ?? 0,
    Revocado: info?.codes.filter(c => c.status === "Revocado").length ?? 0,
  });
  const latest = $derived(info?.history[0]);
  const normalize = (s: string) => s.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const visible = $derived(info?.codes.filter(c => (!onlyPayment || c.current) &&
    (!filter || c.status === filter) && normalize(c.name).includes(normalize(query))) ?? []);
  const hold = $derived(!info?.enabled ? "Envíos desactivados para este grupo o entorno."
    : info.hold === "pending" ? "Hay un envío en curso. El reenvío se habilitará cuando termine la espera."
    : info.hold === "recent" ? "Envío reciente. Espera un minuto antes de reenviar."
    : !counts.Disponible ? "No quedan códigos disponibles."
    : info.codes.some(c => c.status === "Disponible" && !c.recoverable) ? "Hay originales no disponibles. Solicita revisión." : "");

  function target(): Record<string, string> {
    return payment ? { payment } : { folio: folio.trim() };
  }

  onMount(() => {
    if (payment) void refresh();
    return () => { disposed = true; clearTimeout(timer); };
  });

  async function refresh() {
    if (loading || disposed) return;
    clearTimeout(timer);
    loading = true;
    error = "";
    try {
      const data: Overview = demo && payment
        ? await simulatedGroup(groupRows, payment, demoMail)
        : (await financeAction("faculty_overview", target())).overview as Overview;
      if (disposed) return;
      info = data;
      if (data.hold || data.history.some(e => e.state === "accepted")) {
        timer = setTimeout(refresh, demo ? 1100 : 10000);
      }
    } catch (err) {
      error = err instanceof Error ? err.message : "No se pudo actualizar el grupo.";
      info = undefined;
    } finally {
      loading = false;
    }
  }

  async function confirmResend() {
    message = "";
    await refresh();
    await tick();
    if (info && !hold && !disposed) confirmBox?.showModal();
  }

  async function resend() {
    if (!info || saving || hold) return;
    saving = true;
    clearTimeout(timer);
    const count = counts.Disponible;
    let outcome = "";
    try {
      if (demo) {
        demoMail[info.group + "/" + count + "/" + requestId] = Date.now();
        outcome = "Reenvío simulado. No se envió ningún correo.";
      } else {
        const result = await financeAction("faculty_resend", { ...target(), requestId, count: String(count) });
        outcome = String(result.message);
      }
      requestId = crypto.randomUUID();
    } catch (err) {
      outcome = err instanceof Error ? err.message : "No se pudo confirmar el envío. Actualiza el historial.";
    } finally {
      confirmBox?.close();
      await refresh();
      message = outcome;
      saving = false;
    }
  }

  async function copy(item: Member) {
    if (copying) return;
    copying = item.id;
    message = "";
    try {
      const value = demo ? item.id : (await financeAction("faculty_copy", { ...target(), handle: item.id })).code;
      if (typeof value !== "string" || !value) throw new Error();
      await navigator.clipboard.writeText(value);
      message = "Código de " + item.name + " copiado.";
    } catch {
      message = "No se pudo copiar. Actualiza los códigos y comprueba el permiso del portapapeles.";
    } finally {
      copying = "";
    }
  }
</script>

<section class="group-mail" aria-label="Códigos y envíos">
  {#if !payment}
    <form onsubmit={event => { event.preventDefault(); void refresh(); }}>
      <label>Folio del grupo
        <input required maxlength="36" autocomplete="off" disabled={loading || saving} bind:value={folio}
          oninput={() => { clearTimeout(timer); info = undefined; message = error = query = filter = ""; requestId = crypto.randomUUID(); }} />
      </label>
      <button disabled={loading || saving}>Consultar grupo</button>
    </form>
  {/if}
  {#if error}
    <p role="alert">{error}</p><button onclick={refresh}>Reintentar</button>
  {:else if !info}
    {#if loading}<p role="status">Consultando códigos y envíos…</p>{/if}
  {:else}
    <header>
      <div><h3>{payment ? "Códigos del grupo" : info.name}</h3><small>{info.group}</small></div>
      <button onclick={refresh} disabled={loading || saving}>{loading ? "Actualizando…" : "Actualizar"}</button>
    </header>
    <dl>
      {#each [["Pagados", info.codes.length], ["Disponibles", counts.Disponible], ["Utilizados", counts.Utilizado], ["Revocados", counts.Revocado]] as metric (metric[0])}
        <div><dt>{metric[0]}</dt><dd>{metric[1]}</dd></div>
      {/each}
    </dl>
    <div class="delivery">
      <div>
        <strong>{demo ? "Correo simulado" : "Correo del grupo"}</strong>
        <span class="badge" class:ok={latest?.state === "delivered"} class:bad={latest && ["failed","bounced","blocked","review"].includes(latest.state)}>
          {latest ? states[latest.state] : "Sin envíos"}
        </span>
        <p>{info.recipient}</p>
        {#if latest}<small>{latest.kind === "approval" ? "Aprobación" : "Reenvío"} · {latest.count} códigos · {date.format(new Date(latest.time))}</small>{/if}
      </div>
      <button class="primary-action" onclick={confirmResend} disabled={!!hold || saving || loading}>
        {saving ? "Solicitando…" : "Reenviar códigos"}
      </button>
      {#if hold}<small class="hold">{hold}</small>{/if}
    </div>
    <div class="feedback" role="status">{message}</div>
    <details>
      <summary>Historial de envíos ({info.history.length})</summary>
      {#each info.history as entry (entry.id)}
        <div class="event">
          <div><strong>{entry.kind === "resend" ? "Reenvío del grupo" : entry.current ? "Aprobación de este pago" : "Aprobación"}</strong>
            · {entry.count} códigos
            <small>{date.format(new Date(entry.time))} · {entry.actor}</small>
          </div>
          <span class="badge">{states[entry.state]}</span>
        </div>
      {:else}<p>Este grupo aún no tiene envíos registrados.</p>{/each}
    </details>
    <div class="filters">
      <input type="search" placeholder="Buscar integrante" aria-label="Buscar integrante" bind:value={query} />
      <select aria-label="Estado del código" bind:value={filter}>
        <option value="">Todos los estados</option>
        {#each Object.keys(counts) as state (state)}<option>{state}</option>{/each}
      </select>
      {#if payment}<label><input type="checkbox" bind:checked={onlyPayment} /> Solo este pago</label>{/if}
    </div>
    <div class="members">
      <table aria-label="Códigos del grupo">
        <thead><tr><th>Integrante</th><th>Código</th><th>Estado</th><th>Acción</th></tr></thead>
        <tbody>
          {#each visible as item (item.id)}
            <tr>
              <td>{item.name}{#if item.current}<small>Este pago</small>{/if}</td>
              <td>{item.recoverable ? "••••••" : "Sin original"}</td>
              <td><span class="badge" class:ok={item.status === "Disponible"}>{item.status}</span></td>
              <td>
                {#if item.status === "Disponible" && item.recoverable}
                  <button aria-label={"Copiar código de " + item.name} disabled={!!copying} onclick={() => copy(item)}>
                    {copying === item.id ? "Copiando…" : "Copiar"}
                  </button>
                {:else if item.status === "Utilizado" && item.registration}
                  <a href={panelLink("registros", { folio: item.registration })}>Ver registro</a>
                {:else}—{/if}
              </td>
            </tr>
          {:else}<tr><td colspan="4">No hay integrantes con estos filtros.</td></tr>{/each}
        </tbody>
      </table>
    </div>
    <dialog bind:this={confirmBox} aria-labelledby="confirm-title" oncancel={e => { if (saving) e.preventDefault(); }}>
      <h3 id="confirm-title">Reenviar códigos · {info.name}</h3>
      <p>Se enviarán <strong>{counts.Disponible} códigos disponibles</strong> a <strong>{info.recipient}</strong>, incluidas las ampliaciones. Se conservan los códigos originales.</p>
      <p>{latest ? "Última solicitud · " + date.format(new Date(latest.time)) : "Sin envíos anteriores"}</p>
      {#if demo}<p>Simulación sin envío real.</p>{/if}
      <footer>
        <button disabled={saving} onclick={() => confirmBox?.close()}>Cancelar</button>
        <button disabled={saving} class="primary-action" onclick={resend}>Confirmar reenvío</button>
      </footer>
    </dialog>
  {/if}
</section>

<style>
  .group-mail { container-type:inline-size; padding:16px; color:#190f5b; background:white; overflow-wrap:anywhere; font-size:14px; }
  h3, p, dd { margin:0; }
  h3 { font-size:17px; }
  header, form, footer, .delivery, .event, .filters { display:flex; align-items:center; flex-wrap:wrap; justify-content:space-between; gap:10px; }
  form { margin-bottom:12px; align-items:end; }
  form label, .filters input[type=search] { flex:1; min-width:min(190px,100%); }
  form input { display:block; width:100%; }
  small, dt { color:#555f78; font-size:12px; }
  .group-mail dl { display:grid; grid-template-columns:repeat(4,1fr); margin:14px 0; gap:8px; padding:0; background:transparent; }
  dl div { padding:10px; border-left:3px solid #00608a; background:#f3f7fb; }
  dl div:nth-child(2) { border-color:#11815d; }
  dd { font-size:22px; font-weight:750; }
  .delivery { padding:12px; background:#eef6fc; border-radius:8px; }
  .delivery p { margin-top:4px; }
  .hold { width:100%; }
  .feedback:not(:empty) { margin-top:10px; font-weight:650; }
  .group-mail button, .group-mail a, summary { color:#00608a; font-weight:700; font-size:13px; cursor:pointer; }
  .group-mail button, input:not([type=checkbox]), select { padding:8px 10px; background:white; border:1px solid #b6c5d8; border-radius:7px; min-height:38px; max-width:100%; }
  input, select { color:#190f5b; }
  .group-mail button.primary-action { background:#fdca40; border-color:#e9b435; color:#190f5b; }
  .group-mail button:disabled { opacity:.6; cursor:default; }
  .group-mail button:hover:not(:disabled) { box-shadow:inset 0 0 0 1px #00608a; }
  .group-mail :focus-visible { outline:3px solid #00608a; outline-offset:-2px; }
  summary { padding:12px 0; }
  .event { padding:8px 0; border-top:1px solid #dce3f0; }
  .filters { margin:8px 0 12px; }
  .badge { display:inline-block; padding:3px 7px; border-radius:6px; font-size:12px; background:#e3ebf6; color:#315577; font-weight:700; }
  .ok { color:#11634c; background:#def5ea; }
  .bad { color:#902b27; background:#ffe5e1; }
  .members { max-height:390px; overflow:auto; }
  table { width:100%; border-collapse:collapse; text-align:left; }
  th, td { padding:8px; border-bottom:1px solid #dce3f0; }
  th { position:sticky; top:0; background:#f3f7fb; font-size:12px; }
  td:last-child, th:last-child { text-align:right; }
  .group-mail dialog { max-width:min(430px,90vw); border:0; background:white; color:#190f5b; border-radius:12px; padding:22px; }
  dialog::backdrop { background:#100d31a6; }
  dialog p { margin:14px 0; }
  footer { justify-content:flex-end; }
  @container (max-width: 450px) {
    .group-mail dl { grid-template-columns:1fr 1fr; }
    .group-mail button { min-height:44px; }
    table, tbody { display:block; }
    thead { position:absolute; clip-path:inset(100%); }
    tr { display:grid; grid-template-columns:1fr auto; align-items:center; padding:6px 0; border-bottom:1px solid #dce3f0; }
    td { border:0; padding:4px; }
    td:nth-child(2) { text-align:right; }
  }
</style>
