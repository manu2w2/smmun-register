<script lang="ts">
  import AccessCard from "../../lib/panel/AccessCard.svelte";
  import type { PageProps } from "./$types";
  let { data, form }: PageProps = $props();
</script>

<AccessCard title="Acceso al panel SMMUN">
  {#if form?.message}<p role="alert">{form.message}</p>{/if}
  {#if data.activated}<p role="status">Contraseña guardada. Ya puedes iniciar sesión.</p>{/if}
  <form method="POST">
    <label>{data.staging ? "Usuario o correo electrónico" : "Correo electrónico"} <input name="email" type={data.staging ? "text" : "email"} autocomplete="username" required maxlength="254" /></label>
    <label>Contraseña <input name="password" type="password" autocomplete="current-password" required /></label>
    <button class="spark-button--primary">Iniciar sesión</button>
  </form>
  <p>¿Olvidaste tu contraseña? Pide un enlace privado de recuperación a la persona administradora del panel.</p>
</AccessCard>
