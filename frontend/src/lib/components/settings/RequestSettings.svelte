<script lang="ts">
  import type { Snippet } from "svelte";
  import type { Purpose } from "$bindings/savedconnection";
  import type { SettingsEditor } from "$lib/stores/editor.svelte";
  import {
    connectionCancelled,
    connectionStatusLabel,
    connectionSucceeded,
  } from "$lib/utils/connection";
  import SettingsDisclosure from "./SettingsDisclosure.svelte";
  import ServerCheck from "./ServerCheck.svelte";

  let {
    editor,
    purpose,
    children,
  }: {
    editor: SettingsEditor;
    purpose: Purpose;
    children: Snippet;
  } = $props();
  const id = $derived(editor.checks.selectedID(purpose));
  // A local model has its own page, with its own state.
  const local = $derived(!!editor.checks.runtimeOf(id));
  const result = $derived(editor.checks.resultFor(purpose));
  const problem = $derived(
    result && !connectionSucceeded(result) && !connectionCancelled(result)
      ? connectionStatusLabel(result)
      : "",
  );
</script>

<SettingsDisclosure
  title="Request settings"
  description={local
    ? "Timeout"
    : problem
      ? `Timeout and server check · ${problem}`
      : "Timeout and server check"}
>
  {@render children()}
  {#if !local}<ServerCheck {editor} {id} />{/if}
</SettingsDisclosure>
