<script lang="ts">
  import type { Snippet } from "svelte";
  import Disclosure from "$lib/components/common/Disclosure.svelte";
  let {
    title,
    description,
    children,
  }: { title: string; description: string; children: Snippet } = $props();
</script>

<Disclosure
  {title}
  {description}
  class="settings-disclosure"
  bodyClass="settings-group"
>
  {@render children()}
</Disclosure>
