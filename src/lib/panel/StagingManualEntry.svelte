<script lang="ts">
  import { enhance, type SubmitFunction } from "$app/forms";
  import { experiences, fields, levels } from "../../../supabase/functions/delegation-registration/validation.ts";
  import { manualReceiptMaxBytes, manualReceiptMaxMb, manualReceiptSizeError } from "./manual-receipt";
  type Status = {
    startsOn: string; amount: number | null; hasCapacity: boolean; open: boolean;
    rulesVersion: string; privacyVersion: string; consentVersion: string;
    medicalConsent: string; guardianConsent: string;
    options: { id: string; committee: string; name: string }[];
  };
  let { settings, count, requestId, submit }: { settings: unknown; count: number; requestId: string; submit: SubmitFunction } = $props();
  const status = $derived(settings as Status);
  const committees = $derived([...new Set(status.options.map(option => option.committee))]);
  let selected = $state<string[]>([]);
  let official = $state(false);

  function checkReceiptSize(input: HTMLInputElement) {
    const size = input.files?.[0]?.size ?? 0;
    const oversized = size > manualReceiptMaxBytes;
    input.setCustomValidity(oversized ? manualReceiptSizeError : "");
    if (oversized) input.reportValidity();
  }
</script>

<div>
  <p>Usa datos ficticios para el alta manual.</p>
  <form method="GET">
    <input type="hidden" name="alta" value="1" />
    <label>Participantes
      <select name="personas" value={count}><option value={1}>Individual</option><option value={2}>Codelegación</option></select>
    </label>
    <button class="spark-button--secondary">Cargar modalidad</button>
  </form>
  <form method="POST" enctype="multipart/form-data" use:enhance={submit}>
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
    <div class="people">
      {#each Array(count) as _, i}
        <fieldset>
          <legend>Participante {i + 1}</legend>
          {#each Object.entries(fields) as [field, label]}
            <label>{label}
              {#if field === "level" || field === "experience"}
                <select name={field + i} required>
                  <option value="">Elegir</option>
                  {#each field === "level" ? levels : experiences as value}<option>{value}</option>{/each}
                </select>
              {:else}
                <input name={field + i} required maxlength="1000"
                  type={field === "birthDate" ? "date" : field === "email" ? "email" : field.toLowerCase().endsWith("phone") ? "tel" : "text"} />
              {/if}
            </label>
          {/each}
          <label>Otro nivel, si aplica <input name={"otherLevel" + i} maxlength="1000" /></label>
          {#if official}<label>Código oficial <input name={"code" + i} required maxlength="128" /></label>{/if}
        </fieldset>
      {/each}
    </div>
    <label>Responsable
      <select name="responsible">{#each Array(count) as _, i}<option value={i}>Participante {i + 1}</option>{/each}</select>
    </label>
    {#if !official && status.hasCapacity}
      <label>Comprobante ficticio
        <input type="file" name="receipt" required accept="application/pdf,image/jpeg,image/png,image/webp"
          aria-describedby="manual-receipt-limit" onchange={(event) => checkReceiptSize(event.currentTarget)} />
      </label>
      <p id="manual-receipt-limit">PDF, JPEG, PNG o WebP de hasta {manualReceiptMaxMb} MB.</p>
    {/if}
    {#if !status.hasCapacity}<p>La solicitud entrará en lista de espera.</p>{/if}
    <fieldset>
      <legend>Preferencias en orden</legend>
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
            {#each options.slice(0, 3) as _, rank}
              <label>Representación {rank + 1}
                <select name={"option" + i} required>
                  <option value="">Elegir representación</option>
                  {#each options as option (option.id)}<option value={option.id}>{option.name}</option>{/each}
                </select>
              </label>
            {/each}
          {/key}
        {/if}
      {/each}
    </fieldset>
    <label><input type="checkbox" name="rules" required /> Aceptación del reglamento registrada</label>
    <label><input type="checkbox" name="privacy" required /> Aceptación del aviso registrada</label>
    <label><input type="checkbox" name="accuracy" required /> Datos de prueba revisados</label>
    <label><input type="checkbox" name="medicalConsent" required /> {status.medicalConsent}</label>
    <label><input type="checkbox" name="guardian" /> {status.guardianConsent}</label>
    <button class="spark-button--primary">Guardar registro manual</button>
  </form>
</div>

<style>
  fieldset, form { margin-block: 1rem; }
  .people { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr)); gap: 1rem; }
  label { display: block; margin-block: .5rem; }
  input:not([type="checkbox"]), select { display: block; max-width: 100%; }
</style>
