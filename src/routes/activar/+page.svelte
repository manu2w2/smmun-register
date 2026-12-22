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
  {#if form?.message}<p id="activation-error" role="alert">{form.message}</p>
  {:else if ready && !token}<p role="alert">Abre el enlace privado de activación que te entregaron.</p>{/if}
  {#if ready && token && !form?.expired}
    <p>Usa al menos 12 caracteres y guarda la contraseña en tu gestor habitual.</p>
    <form method="POST" use:enhance={() => {
      pending = true;
      return async ({ update, result }) => {
        await update({ reset: false });
        pending = false;
        if (result.type === "failure" && result.data?.field) {
          document.querySelector<HTMLInputElement>(result.data.field === "confirmation" ? "input[name=confirmation]" : "input[name=password]")?.focus();
        }
      };
    }}>
      <input name="token" type="hidden" value={token} />
      <label>Contraseña <input name="password" type="password" aria-describedby={form?.field === "password" ? "activation-error" : undefined} autocomplete="new-password" minlength="12" maxlength="64" required /></label>
      <label>Repite la contraseña <input name="confirmation" type="password" aria-describedby={form?.field === "confirmation" ? "activation-error" : undefined} autocomplete="new-password" minlength="12" maxlength="64" required /></label>
      <button class="spark-button--primary" disabled={pending}>Guardar contraseña</button>
    </form>
  {/if}
</AccessCard>
