<script lang="ts">
  import { onMount } from "svelte";
  import { enhance } from "$app/forms";
  import AccessCard from "../../lib/panel/AccessCard.svelte";
  import type { PageProps } from "./$types";

  let { form }: PageProps = $props();
  let ready = $state(false);
  let token = $state("");
  let pending = $state(false);
  onMount(() => {
    token = new URLSearchParams(location.hash.slice(1)).get("token") ?? "";
    history.replaceState(history.state, "", location.pathname);
    ready = true;
  });
</script>

<AccessCard title="Establecer contraseña">
  {#if form?.message}<p role="alert">{form.message}</p>
  {:else if ready && !token}<p role="alert">Abre el enlace privado de activación que te entregaron.</p>{/if}
  {#if ready && token && !form?.expired}
    <p>Usa al menos 12 caracteres y guarda la contraseña en tu gestor habitual.</p>
    <form method="POST" use:enhance={() => {
      pending = true;
      return async ({ update }) => {
        await update({ reset: false });
        pending = false;
      };
    }}>
      <input name="token" type="hidden" value={token} />
      <label>Contraseña <input name="password" type="password" autocomplete="new-password" minlength="12" maxlength="64" required /></label>
      <label>Repite la contraseña <input name="confirmation" type="password" autocomplete="new-password" minlength="12" maxlength="64" required /></label>
      <button class="spark-button--primary" disabled={pending}>Guardar contraseña</button>
    </form>
  {/if}
</AccessCard>
