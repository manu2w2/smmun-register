<script lang="ts">
  import type { Role, Section } from "./navigation";
  import Overview from "./Overview.svelte";
  import Board from "./Board.svelte";

  let { section, role, title, description }: {
    section: Section;
    role: Role;
    title: string;
    description: string;
  } = $props();
</script>

{#if section === "resumen"}
  <Overview />
{:else}
  <div class="pageheading"><h1>{title}</h1><p>{description}</p></div>
  {#key section + role}<Board {section} {role} />{/key}
{/if}
