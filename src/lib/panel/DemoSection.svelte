<script lang="ts">
  import type { Role, Section } from "./navigation";
  import { registrations, payments, occupancy, committees, periods, eligible, events } from "./model";
  const summary = {
    people: registrations.filter(row => row.status !== "Cancelado").reduce((total, row) => total + row.members.length, 0),
    payments: payments.filter(row => row.state === "En revisión").length,
    proposals: registrations.filter(row => row.seat && !row.confirmed).length,
    waiting: registrations.filter(row => row.waiting).length,
    pending: eligible.length,
    committees: committees.map(name => ({ name, ...occupancy(name) })),
    periods,
    events,
  };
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
  <Overview {summary} />
{:else}
  {#if section !== "finanzas"}<div class="pageheading"><h1>{title}</h1>{#if description}<p>{description}</p>{/if}</div>{/if}
  {#key section + role}<Board {section} {role} />{/key}
{/if}
