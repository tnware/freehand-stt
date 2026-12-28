<script lang="ts">
  import { Button } from "$lib/components/ui/button";
  import type { SettingsEditor } from "$lib/stores/editor.svelte";

  let {
    editor,
    link = false,
  }: {
    editor: SettingsEditor;
    /** Reads as part of a sentence instead of as a button. */
    link?: boolean;
  } = $props();
</script>

<Button
  variant={link ? "link" : "outline"}
  size={link ? "xs" : "sm"}
  class={link ? "h-auto px-0" : ""}
  disabled={editor.isQuickSettingsPending("history-enabled")}
  onclick={() =>
    void editor.updateQuickSettings(
      { historyEnabled: true },
      "history-enabled",
    )}>{link ? "Turn on" : "Turn on history"}</Button
>
