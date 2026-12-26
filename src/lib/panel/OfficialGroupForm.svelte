<script lang="ts">
  import { enhance, type SubmitFunction } from "$app/forms";
  import { manualReceiptMaxMb } from "./manual-receipt";
  import { money, type Config } from "./staging-presentation";

  let { settings, submit, busy, requestId, operatorId }: {
    settings: Config["faculty"] | null; submit: SubmitFunction; busy: boolean; requestId: string; operatorId?: string;
  } = $props();
  let count = $state(1);
</script>

{#if settings?.unit_amount && settings.privacy_url}
  <form method="POST" enctype="multipart/form-data" use:enhance={submit}
    data-review={"¿Crear la delegación con " + count + (count === 1 ? " integrante" : " integrantes") +
      " y dejar " + money(settings.unit_amount * count) + " MXN en revisión?"}>
    <input type="hidden" name="operation" value="manual_faculty" />
    <input type="hidden" name="requestId" value={requestId} />
    <input type="hidden" name="operatorId" value={operatorId} />
    <input type="hidden" name="unitAmount" value={settings.unit_amount} />
    <h3>Institución y responsable</h3>
    <label>Institución<input name="institution" required maxlength="254" /></label>
    <div class="form-grid">
      <label>Nombre(s)<input name="firstName" required maxlength="254" /></label>
      <label>Apellidos<input name="lastName" required maxlength="254" /></label>
      <label>Correo electrónico<input type="email" name="email" required maxlength="254" /></label>
      <label>Teléfono<input type="tel" name="phone" required maxlength="254" /></label>
    </div>
    <label>Cargo<input name="position" required maxlength="254" /></label>
    <h3>Integrantes y pago</h3>
    {#each Array(count) as _, i}
      <div class="form-grid">
        <label>Nombre(s) {i + 1}<input name="memberFirstName" required maxlength="254" /></label>
        <label>Apellido(s) {i + 1}<input name="memberLastName" required maxlength="254" /></label>
      </div>
    {/each}
    <button type="button" onclick={() => count++}>Agregar integrante</button>
    <button type="button" disabled={count === 1} onclick={() => count--}>Quitar último integrante</button>
    <div class="line" aria-live="polite">
      <span>{count} × {money(settings.unit_amount)}</span>
      <strong>{money(settings.unit_amount * count)} MXN</strong>
    </div>
    <label>Comprobante · PDF, JPG, PNG o WebP · máximo {manualReceiptMaxMb} MB
      <input name="receipt" type="file" required accept="application/pdf,image/jpeg,image/png,image/webp" />
    </label>
    <a href={settings.privacy_url} target="_blank" rel="noreferrer">Consultar aviso de privacidad ↗</a>
    <label class="check"><input type="checkbox" name="consent" required /> Se confirmaron los datos y se aceptaron el reglamento y el protocolo del SMMUN.</label>
    <p class="subheading">Finanzas revisará el pago antes de emitir los códigos de inscripción.</p>
    <button class="primary" disabled={busy || !count}>Crear delegación oficial</button>
  </form>
{:else}
  <p role="alert">No se pudo obtener la tarifa o el aviso de privacidad de Faculty. Revisa la configuración y vuelve a cargar la página.</p>
{/if}
