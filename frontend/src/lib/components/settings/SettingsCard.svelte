<script lang="ts">
  import type { Snippet } from "svelte";

  let {
    children,
    title,
    icon,
  }: { children: Snippet; title?: string; icon?: Snippet } = $props();
</script>

<!--
  A titled group of rows. The rules between rows, and whether a group has an
  edge of its own, are set once in app.css.
-->
<div class="settings-section min-w-0">
  {#if title}
    <h4 class="settings-group-title">
      {#if icon}<span class="settings-group-icon" aria-hidden="true"
          >{@render icon()}</span
        >{/if}{title}
    </h4>
  {/if}
  <div class="settings-group min-w-0">
    {@render children()}
  </div>
</div>
