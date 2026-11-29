<script lang="ts">
  import { asset } from "$app/paths";
  const logos = {
    primary: { path: "brand/logos/primary.png", width: 1900, height: 1729 },
    purple: { path: "brand/logos/purple.png", width: 782, height: 710 },
  } as const;
  let { decorative = false, variant = "primary" }: {
    decorative?: boolean;
    variant?: keyof typeof logos;
  } = $props();
  const logo = $derived(logos[variant]);
</script>

<img
  src={asset(logo.path)}
  width={logo.width}
  height={logo.height}
  alt={decorative ? "" : "SMMUN"}
/>

<style>
  img {
    display: block;
    width: var(--logo-width, 4rem);
    max-width: 100%;
    height: auto;
  }
</style>
