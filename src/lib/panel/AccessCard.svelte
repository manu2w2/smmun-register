<script lang="ts">
  import type { Snippet } from "svelte";
  import BrandLogo from "../brand/BrandLogo.svelte";

  let { title, children }: { title: string; children: Snippet } = $props();
</script>

<svelte:head><title>{title} · SMMUN 2027</title></svelte:head>
<main class="entry spark-light">
  <section class="spark-card" aria-labelledby="access-title">
    <header><BrandLogo variant="purple" decorative /><h1 id="access-title">{title}</h1></header>
    {@render children()}
  </section>
</main>

<style>
  .entry {
    display: grid;
    min-height: 100svh;
    place-items: center;
    padding: var(--space-5);
    background: var(--color-background);
  }
  section { width: min(100%, 29rem); box-shadow: var(--shadow-soft); }
  header { --logo-width: 4rem; display: flex; gap: var(--space-4); align-items: center; }
  h1 { font-size: clamp(1.55rem, 5vw, 2rem); margin: 0; }
  section :global(form) { display: grid; gap: var(--space-4); margin-top: var(--space-5); }
  section :global(label) { display: grid; gap: var(--space-2); font-weight: 650; }
  section :global(input) { width: 100%; }
</style>
