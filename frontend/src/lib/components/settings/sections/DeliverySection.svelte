<script lang="ts">
  import {
    chooseTextDelivery,
    holdDelaysTyping,
    overlayShowsWords,
    textDelivery,
    typingWhileSpeakingBlocked,
    type TextDelivery,
  } from "$lib/utils/liveDictation";
  import { shortcutText } from "$lib/utils/shortcuts";
  import * as ToggleGroup from "$lib/components/ui/toggle-group";
  import SettingRow from "$lib/components/settings/SettingRow.svelte";
  import SettingsCard from "$lib/components/settings/SettingsCard.svelte";
  import type { Settings } from "$lib/state";

  let { settings = $bindable() }: { settings: Settings } = $props();

  const delivery = $derived(textDelivery(settings));
  const blocked = $derived(typingWhileSpeakingBlocked(settings));
</script>

<SettingsCard>
  <SettingRow
    title="When to type your words"
    description={delivery === "speaking"
      ? "Words are typed as you say them. Typing pauses while you are in another window. Cancel does not remove words already typed."
      : delivery === "stopping"
        ? "Types into the app you were using when recording started, and only if it is still focused. The clipboard is not touched."
        : "Text stays in Freehand until you choose Copy. Nothing is typed or copied for you."}
  >
    <ToggleGroup.Root
      layout="segments"
      class="grid-cols-3"
      type="single"
      spacing={1}
      size="sm"
      value={delivery}
      onValueChange={(value) =>
        value && chooseTextDelivery(settings, value as TextDelivery)}
      aria-label="Transcript delivery mode"
    >
      <ToggleGroup.Item
        id="delivery-speaking"
        value="speaking"
        disabled={!!blocked}
        title={blocked || undefined}
      >
        As you speak
      </ToggleGroup.Item>
      <ToggleGroup.Item id="delivery-stopping" value="stopping">
        When I stop
      </ToggleGroup.Item>
      <ToggleGroup.Item id="delivery-copying" value="copying">
        Copy myself
      </ToggleGroup.Item>
    </ToggleGroup.Root>
  </SettingRow>
  {#if delivery !== "speaking" && settings.voiceTranscription.realtime}
    <p class="form-note">
      Live dictation is on, so your words still show {overlayShowsWords(
        settings,
      )
        ? "on the overlay and "
        : ""}in Freehand while you speak. To see nothing until you stop, turn
      off Live dictation on the Transcription page.
    </p>
  {/if}
  {#if blocked || holdDelaysTyping(settings)}
    <p class="form-note">
      {blocked ||
        `While you hold ${shortcutText(settings.holdShortcut ?? "", settings.platform)} to talk, words wait until you let go, because held keys would turn them into commands. To see them typed as you speak, start and stop with ${shortcutText(settings.toggleShortcut, settings.platform)} instead.`}
    </p>
  {/if}
</SettingsCard>
