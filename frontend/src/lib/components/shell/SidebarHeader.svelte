<script lang="ts">
  import type { Snippet } from "svelte";

  let {
    title,
    actions,
  }: {
    title: string;
    /** Trailing controls, kept to icon buttons so the row height holds. */
    actions?: Snippet;
  } = $props();
</script>

<!--
  Inventory and configuration columns share the editor header's height and
  inset, so changing places preserves the workbench's horizontal alignment.
-->
<div class="workbench-header justify-between pr-2">
  <span class="content-kicker truncate">{title}</span>
  {#if actions}
    <div class="flex shrink-0 items-center gap-1">{@render actions()}</div>
  {/if}
</div>
