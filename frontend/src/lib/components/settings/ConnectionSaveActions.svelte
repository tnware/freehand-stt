<script lang="ts">
  import ButtonIcon from "$lib/components/ui/button/ButtonIcon.svelte";
  import SaveIcon from "@lucide/svelte/icons/save";

  import type { Purpose } from "$bindings/savedconnection";
  import { plainHTTPReach } from "$lib/utils/connectionSetup";
  import type { SettingsEditor } from "$lib/stores/editor.svelte";
  import { Button } from "$lib/components/ui/button";

  let {
    editor,
    activateFor,
    formID,
    onBack,
  }: {
    editor: SettingsEditor;
    activateFor?: Purpose;
    formID?: string;
    onBack: () => void;
  } = $props();

  const draft = $derived(editor.connectionDraft);
  const busy = $derived(editor.saving || editor.managedConnectionTesting);
  const reason = $derived(
    !draft?.details.managedInstanceID && !draft?.details.baseURL.trim()
      ? "Enter the server address."
      : plainHTTPReach(draft.details.baseURL) === "network" &&
          !draft.details.allowInsecureHTTP
        ? "Allow the unencrypted connection, or use an https:// address."
        : draft.details.managedInstanceID && !draft.name.trim()
          ? "Enter a connection name."
          : draft.uses.length === 0
          ? "Choose at least one use for this connection."
          : activateFor !== undefined && !draft.uses.includes(activateFor)
            ? "Enable this task for the connection."
            : "",
  );
  // A saved connection with nothing changed has nothing to cancel or save.
  const idle = $derived(!draft?.creating && !editor.connectionDirty);
  const explanationID = $props.id();
</script>

<div class="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-2">
  {#if reason && !idle}
    <p
      id={explanationID}
      class="mr-auto max-w-full text-xs text-muted-foreground"
    >
      {reason}
    </p>
  {/if}
  {#if !idle}<Button
      type="button"
      variant="outline"
      disabled={busy}
      onclick={onBack}>Cancel</Button
    >{/if}
  <Button
    type="submit"
    aria-busy={editor.saving}
    form={formID}
    disabled={busy || idle || !!reason}
    aria-describedby={reason && !idle ? explanationID : undefined}
  >
    <ButtonIcon icon={SaveIcon} busy={editor.saving} />
    {editor.saving
      ? "Saving…"
      : activateFor
        ? "Save and return"
        : "Save connection"}
  </Button>
</div>
