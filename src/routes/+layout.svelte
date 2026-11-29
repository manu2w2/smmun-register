<script lang="ts">
  import type { Snippet } from "svelte";
  import "../styles/globals.css";
  let { children }: { children: Snippet } = $props();
</script>

<div class="our-spark">{@render children()}</div>
