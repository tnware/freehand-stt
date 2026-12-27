<script lang="ts">
  import { Button } from "$lib/components/ui/button";
  import type { SettingsEditor } from "$lib/stores/editor.svelte";

  let {
    editor,
    link = false,
    onOpenSettings,
  }: {
    editor: SettingsEditor;
    /** Reads as part of a sentence instead of as a button. */
    link?: boolean;
    onOpenSettings: () => void;
  } = $props();
  const pending = $derived(editor.isQuickSettingsPending("history-enabled"));

  function turnOn() {
    // An unsaved draft has its own Save, which must not be skipped or lost.
    if (editor.dirty || editor.saving) onOpenSettings();
    else
      void editor.updateQuickSettings(
        { historyEnabled: true },
        "history-enabled",
      );
  }
</script>

<Button
  variant={link ? "link" : "outline"}
  size={link ? "xs" : "sm"}
  class={link ? "h-auto px-0" : ""}
  disabled={pending}
  onclick={turnOn}>{link ? "Turn on" : "Turn on history"}</Button
>
