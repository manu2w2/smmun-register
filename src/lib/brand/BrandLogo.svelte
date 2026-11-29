<script lang="ts">
  import { asset } from "$app/paths";
  let { decorative = false }: { decorative?: boolean } = $props();
</script>

<img
  src={asset("brand/logos/primary.png")}
  width="1900"
  height="1729"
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
