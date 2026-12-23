<script lang="ts">
  import { enhance, type SubmitFunction } from "$app/forms";
  import { untrack } from "svelte";
  import { fields, levels } from "../../../supabase/functions/delegation-registration/validation.ts";
  import { manualReceiptMaxBytes, manualReceiptMaxMb, manualReceiptSizeError } from "./manual-receipt";
  type Status = {
    startsOn: string; amount: number | null; hasCapacity: boolean; open: boolean;
    rulesVersion: string; privacyVersion: string; consentVersion: string;
    medicalConsent: string; guardianConsent: string;
    options: { id: string; committee: string; name: string }[];
  };
  let { settings, count: initialCount, requestId, submit }: { settings: unknown; count: number; requestId: string; submit: SubmitFunction } = $props();
  const modes = $derived(settings as (Status | null)[]);
  let count = $state(untrack(() => modes[initialCount - 1] ? initialCount : modes[0] ? 1 : 2));
  const status = $derived(modes[count - 1]!);
  const committees = $derived([...new Set(status.options.map(option => option.committee))]);
  let selected = $state<string[]>([]);
  let official = $state(false);
  let responsible = $state(0);
  let confirmation: HTMLDialogElement;
  let pendingCount = $state<number | null>(null);

  function changeMode(select: HTMLSelectElement) {
    const next = Number(select.value);
    if (next === count) return;
    if (selected.some(Boolean)) {
      select.value = String(count);
      pendingCount = next;
      confirmation.showModal();
      return;
    }
    applyMode(next);
  }

  function applyMode(next: number) {
    selected = [];
    responsible = 0;
    count = next;
  }

  function checkReceiptSize(input: HTMLInputElement) {
    const size = input.files?.[0]?.size ?? 0;
    const oversized = size > manualReceiptMaxBytes;
    input.setCustomValidity(oversized ? manualReceiptSizeError : "");
    if (oversized) input.reportValidity();
  }
</script>

<div>
  <p>Verifica los datos del participante antes de guardar el alta.</p>
  <form method="POST" enctype="multipart/form-data" use:enhance={submit}
    data-review={"¿Registrar la solicitud de " + count + (count === 1 ? " persona" : " personas") + (status.hasCapacity ? "? La asignación quedará pendiente." : " en lista de espera?")}>
    <h3>1. Modalidad</h3>
    <label>Participantes
      <select value={String(count)} onchange={e => changeMode(e.currentTarget)}>
        <option value="1" disabled={!modes[0]}>Individual</option>
        <option value="2" disabled={!modes[1]}>Codelegación</option>
      </select>
    </label>
    {#if modes.includes(null)}<p role="status">No se pudo cargar una modalidad. Vuelve a intentar más tarde.</p>{/if}
    <input type="hidden" name="operation" value="manual" />
    <input type="hidden" name="requestId" value={requestId} />
    <input type="hidden" name="count" value={count} />
    <input type="hidden" name="startsOn" value={status.startsOn} />
    <input type="hidden" name="amount" value={status.amount ?? ""} />
    <input type="hidden" name="waitlisted" value={!status.hasCapacity} />
    <input type="hidden" name="rulesVersion" value={status.rulesVersion} />
    <input type="hidden" name="privacyVersion" value={status.privacyVersion} />
    <input type="hidden" name="consentVersion" value={status.consentVersion} />
    <label><input type="checkbox" bind:checked={official} /> Delegación oficial</label>
    <h3>2. Datos de participantes</h3>
    <div class="people">
      {#each [0,1] as i}
        <fieldset hidden={i >= count} disabled={i >= count}>
          <legend>Participante {i + 1}</legend>
          {#each Object.entries(fields) as [field, label]}
            <label>{label}
              {#if field === "level"}
                <select name={field + i} required>
                  <option value="">Elegir</option>
                  {#each levels as value}<option>{value}</option>{/each}
                </select>
              {:else}
                <input name={field + i} required maxlength="1000"
                  type={field === "birthDate" ? "date" : field === "email" ? "email" : field.toLowerCase().endsWith("phone") ? "tel" : "text"} />
              {/if}
            </label>
          {/each}
          <label>Otro nivel, si aplica <input name={"otherLevel" + i} maxlength="1000" /></label>
          <div hidden={!official}><label>Código oficial <input name={"code" + i} required disabled={!official} maxlength="128" /></label></div>
        </fieldset>
      {/each}
    </div>
    <label>Responsable
      <select name="responsible" bind:value={responsible}>{#each Array(count) as _, i}<option value={i}>Participante {i + 1}</option>{/each}</select>
    </label>
    <div hidden={official || !status.hasCapacity}>
      <label>Comprobante de pago
        <input type="file" name="receipt" required disabled={official || !status.hasCapacity} accept="application/pdf,image/jpeg,image/png,image/webp"
          aria-describedby="manual-receipt-limit" onchange={(event) => checkReceiptSize(event.currentTarget)} />
      </label>
      <p id="manual-receipt-limit">PDF, JPEG, PNG o WebP de hasta {manualReceiptMaxMb} MB.</p>
    </div>
    {#if !status.hasCapacity}<p>La solicitud entrará en lista de espera.</p>{/if}
    <fieldset>
      <legend>3. Preferencias en orden</legend>
      {#each committees.slice(0, 3) as _, i}
        <label>Comité {i + 1}
          <select name={"committee" + i} bind:value={selected[i]} required>
            <option value="">Elegir comité</option>
            {#each committees as committee}
              <option value={committee} disabled={selected.some((item, index) => index !== i && item === committee)}>{committee}</option>
            {/each}
          </select>
        </label>
        {#if selected[i]}
          {@const options = status.options.filter(option => option.committee === selected[i])}
          {#key selected[i]}
            {@const isCourt = selected[i] === "Corte IDH"}
            {#each options.slice(0, isCourt ? 1 : 3) as _, rank (rank)}
              <label>{isCourt ? "Rol" : `Representación ${rank + 1}`}
                <select name={"option" + i} required>
                  <option value="">{isCourt ? "Elegir rol" : "Elegir representación"}</option>
                  {#each options as option (option.id)}<option value={option.id}>{option.name}</option>{/each}
                </select>
              </label>
            {/each}
          {/key}
        {/if}
      {/each}
    </fieldset>
    <h3>4. Revisión y consentimientos</h3>
    <label><input type="checkbox" name="rules" required /> Aceptación del reglamento registrada</label>
    <label><input type="checkbox" name="privacy" required /> Aceptación del aviso registrada</label>
    <label><input type="checkbox" name="accuracy" required /> Confirmo que revisé los datos</label>
    <label><input type="checkbox" name="medicalConsent" required /> {status.medicalConsent}</label>
    <label><input type="checkbox" name="guardian" /> {status.guardianConsent}</label>
    <button class="spark-button--primary">Guardar registro manual</button>
  </form>
  <dialog bind:this={confirmation} aria-labelledby="mode-title" aria-describedby="mode-description"
    onclose={() => pendingCount = null}>
    <h3 id="mode-title">¿Cambiar a {pendingCount === 2 ? "Codelegación" : "Individual"}?</h3>
    <p id="mode-description">Se reiniciarán las preferencias y el responsable volverá a ser el primer participante. Se conservarán los datos de los participantes.</p>
    <div class="mode-actions">
      <button type="button" class="spark-button--secondary" onclick={() => confirmation.close()}>Cancelar</button>
      <button type="button" class="spark-button--primary" onclick={() => {
        if (pendingCount !== null) applyMode(pendingCount);
        confirmation.close();
      }}>Aceptar</button>
    </div>
  </dialog>
</div>

<style>
  .mode-actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: .75rem; }
  fieldset, form { margin-block: 1rem; }
  .people { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr)); gap: 1rem; }
  label { display: block; margin-block: .5rem; }
  input:not([type="checkbox"]), select { display: block; max-width: 100%; }
</style>
