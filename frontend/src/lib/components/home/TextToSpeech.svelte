<script lang="ts">
  import ButtonIcon from "$lib/components/ui/button/ButtonIcon.svelte";
  import EraserIcon from "@lucide/svelte/icons/eraser";
  import RotateCcwIcon from "@lucide/svelte/icons/rotate-ccw";

  import type { SeekRequest } from "$bindings/tts";
  import type { Snippet } from "svelte";
  import Volume2Icon from "@lucide/svelte/icons/volume-2";
  import PlaybackBar from "$lib/components/home/PlaybackBar.svelte";
  import WorkflowSettingsButton from "./WorkflowSettingsButton.svelte";
  import { Button } from "$lib/components/ui/button";
  import { Textarea } from "$lib/components/ui/textarea";
  import {
    TTSPhase,
    TTSSource,
    type Settings,
    type TTSStatus,
  } from "$lib/state";
  import { cn } from "$lib/utils";

  import { session } from "$lib/stores/session.svelte";
  import { shortcutKeyLabels, shortcutSpokenLabel } from "$lib/utils/shortcuts";

  const maximumCharacters = 4096;
  // Preserve the functional Control+Enter chord on both platforms.
  const composeShortcut = "Ctrl+Enter";
  const platform = $derived(session.editor.applied?.platform);
  const shortcutVisual = $derived(
    shortcutKeyLabels(composeShortcut, platform).join("+"),
  );
  const shortcutSpoken = $derived(
    shortcutSpokenLabel(composeShortcut, platform),
  );

  let {
    text = $bindable(""),
    quickSettings,
    settings,
    status,
    unavailable = false,
    submitting = false,
    seeking = false,
    saving = false,
    onSeek,
    onSpeak,
    onPause,
    onResume,
    onRestart,
    onStop,
    onSave,
    onClear,
    onOpenSettings,
    onTurnOn,
    turningOn = false,
    optionsDisabled = false,
    showSettings = true,
  }: {
    text?: string;
    quickSettings?: Snippet;
    settings: Settings["textToSpeech"];
    status: TTSStatus;
    unavailable?: boolean;
    submitting?: boolean;
    seeking?: boolean;
    saving?: boolean;
    onSeek?: (request: SeekRequest) => Promise<void>;
    onSpeak: (text: string) => void;
    onPause: () => void;
    onResume: () => void;
    onRestart: () => void;
    onStop: () => void;
    onSave: () => void;
    onClear: () => void;
    onOpenSettings: () => void;
    /** Everything is chosen and only the switch is off. */
    onTurnOn?: () => void;
    turningOn?: boolean;
    optionsDisabled?: boolean;
    showSettings?: boolean;
  } = $props();

  const uid = $props.id();
  const setupGuidanceID = `${uid}-speech-setup`;
  const characterCount = $derived(Array.from(text).length);
  const isOwnSession = $derived(status.source === TTSSource.SourceCompose);
  const working = $derived(
    isOwnSession &&
      (status.phase === TTSPhase.Generating ||
        status.phase === TTSPhase.Playing ||
        status.phase === TTSPhase.Paused),
  );
  const actionBusy = $derived(
    submitting || (isOwnSession && status.phase === TTSPhase.Generating),
  );
  const generating = $derived(status.phase === TTSPhase.Generating);
  const showPlayback = $derived(
    isOwnSession &&
      status.phase !== TTSPhase.Idle &&
      status.phase !== TTSPhase.Cancelled,
  );
  const complete = $derived(
    Boolean(
      (settings.managedInstanceID || settings.baseURL.trim()) &&
      settings.model.trim() &&
      settings.voice.trim(),
    ),
  );
  const configured = $derived(settings.enabled && complete);
  const justOff = $derived(complete && !settings.enabled && !!onTurnOn);
  const canSpeak = $derived(
    configured &&
      !unavailable &&
      !submitting &&
      !generating &&
      characterCount > 0 &&
      characterCount <= maximumCharacters,
  );
  const stateLabel = $derived.by(() => {
    if (!configured) return "Setup needed";
    if (!isOwnSession) return "Ready to generate";
    if (status.phase === TTSPhase.Generating) return "Generating";
    if (status.phase === TTSPhase.Playing) return "Speaking";
    if (status.phase === TTSPhase.Paused) return "Paused";
    if (status.phase === TTSPhase.Completed) return "Complete";
    if (status.phase === TTSPhase.Failed) return "Failed";
    return "Ready to generate";
  });

  function composerKey(event: KeyboardEvent) {
    if (
      event.key !== "Enter" ||
      !event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      event.shiftKey ||
      event.isComposing
    )
      return;
    event.preventDefault();
    if (!event.repeat && canSpeak) onSpeak(text);
  }

  const failed = $derived(isOwnSession && status.phase === TTSPhase.Failed);
</script>

<section
  class="@container flex min-h-0 flex-1 flex-col overflow-hidden"
  aria-label="Speech composer"
>
  <h2 class="sr-only">Compose</h2>
  {#if quickSettings || showSettings}
    <div class="workbench-toolbar justify-end">
      {#if quickSettings}{@render quickSettings()}{/if}
      {#if showSettings}<WorkflowSettingsButton
          label="Text to speech settings"
          disabled={optionsDisabled}
          onclick={onOpenSettings}
        />{/if}
    </div>
  {/if}
  <div class="flex min-h-24 flex-1 flex-col overflow-y-auto">
    {#if !configured}
      <div
        class="setup-strip"
      >
        <p
          id={setupGuidanceID}
          class="min-w-0 flex-1"
        >
          {justOff
            ? "Text to speech is turned off."
            : "Set up a voice before you press Speak."}
        </p>
        {#if justOff}<Button
            size="sm"
            aria-busy={turningOn}
            disabled={turningOn || optionsDisabled}
            onclick={onTurnOn}>Turn on</Button
          >{:else}<Button
            size="sm"
            data-action="configure"
            onclick={onOpenSettings}>Set up a voice</Button
          >{/if}
      </div>
    {/if}
    <label for="speech-composer-text" class="sr-only">Text to speak</label>
    <Textarea
      id="speech-composer-text"
      bind:value={text}
      aria-invalid={characterCount > maximumCharacters}
      aria-describedby={`speech-character-count speech-compose-shortcut${!configured ? ` ${setupGuidanceID}` : ""}`}
      aria-keyshortcuts="Control+Enter"
      onkeydown={composerKey}
      class="composer field-sizing-fixed"
      placeholder="Write or paste text to speak…"
    />
  </div>
  <p id="speech-compose-shortcut" class="sr-only">
    Press {shortcutSpoken} to speak. Enter adds a new line. Editing or clearing this
    draft does not change the current audio. Speak generates this draft and replaces
    the current audio.
  </p>
  <div
    class="composer-bar"
  >
    <span
      id="speech-character-count"
      class={cn(
        "text-xs tabular-nums",
        characterCount > maximumCharacters
          ? "text-destructive"
          : "text-muted-foreground",
      )}
      aria-label="Character count"
    >
      {characterCount.toLocaleString()} / {maximumCharacters.toLocaleString()}
      {#if characterCount > maximumCharacters}<span role="status">
          · Shorten text to speak</span
        >{/if}
    </span>
    {#if configured && (working || failed || (isOwnSession && status.phase === TTSPhase.Completed))}
      <span
        class="text-xs {failed ? 'text-destructive' : 'text-muted-foreground'}"
        role="status">{stateLabel}</span
      >
    {/if}
    <div class="ml-auto flex shrink-0 items-center gap-2">
      <Button
        variant="ghost"
        size="sm"
        disabled={!text}
        onclick={() => (text = "")}
        ><ButtonIcon icon={EraserIcon} />Clear</Button
      >
      <Button
        size="sm"
        class="w-32 @sm:w-40"
        aria-busy={actionBusy}
        disabled={!canSpeak}
        title="Generate this text and replace the current audio"
        onclick={() => onSpeak(text)}
      >
        <ButtonIcon
          icon={failed ? RotateCcwIcon : Volume2Icon}
          busy={actionBusy}
        />
        {actionBusy ? "Generating…" : failed ? "Try again" : "Speak"}
        {#if !working && !submitting}<kbd
            aria-hidden="true"
            class="ml-1 hidden text-2xs opacity-70 @sm:inline"
            >{shortcutVisual}</kbd
          >{/if}
      </Button>
    </div>
  </div>
  {#if showPlayback}
    <div
      class="flex min-h-20 max-h-32 shrink-0 flex-col justify-center overflow-y-auto border-t border-hairline bg-layer-fill"
      aria-label="Generated audio"
    >
      <PlaybackBar
        {status}
        {onPause}
        {onResume}
        {onRestart}
        {onSeek}
        {seeking}
        {saving}
        {onStop}
        {onSave}
        {onClear}
        {onOpenSettings}
        embedded
      />
    </div>
  {/if}
</section>
