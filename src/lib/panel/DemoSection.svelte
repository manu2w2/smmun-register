<script lang="ts">
  import type { Role, Section } from "./navigation";
  import { payments, periods, events } from "./model";
  import { demoStates } from "./demo-payments.svelte";
  import { demoDesk } from "./demo-assignments.svelte";
  import { catalog, canBatch } from "./assignments";
  const desk = $derived(demoDesk());
  const summary = $derived({
    people: desk.rows.filter(row => !row.cancelled).reduce((total, row) => total + row.people.length, 0),
    payments: payments.filter(row => (demoStates[row.id] ?? row.state) === "En revisión").length,
    proposals: desk.rows.filter(row => row.representation && !row.confirmed).length,
    waiting: desk.rows.filter(row => row.waitlisted && !row.representation).length,
    pending: desk.rows.filter(row => canBatch(row) && !row.checked).length,
    committees: [...catalog(desk).groups.values()],
    periods,
    events,
  });
  import Overview from "./Overview.svelte";
  import Board from "./Board.svelte";

  let { section, role, title }: {
    section: Section;
    role: Role;
    title: string;
  } = $props();
</script>

{#if section === "resumen"}
  <Overview {summary} />
{:else}
  {#if section !== "finanzas"}<div class="pageheading"><h1>{title}</h1></div>{/if}
  {#key section + role}<Board {section} {role} />{/key}
{/if}
