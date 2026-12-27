<script lang="ts">
  import type { Snippet } from "svelte";
  import Disclosure from "$lib/components/common/Disclosure.svelte";
  let {
    title,
    description,
    open = false,
    children,
  }: {
    title: string;
    description: string;
    open?: boolean;
    children: Snippet;
  } = $props();
</script>

<Disclosure
  {title}
  {description}
  {open}
  class="settings-disclosure"
  bodyClass="settings-group"
>
  {@render children()}
</Disclosure>
