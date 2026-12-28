<script lang="ts">
  import { fieldControl } from "$lib/utils/controlStyles";
  import { ID } from "$bindings/modelprofile";
  import { Role } from "$bindings/compatibility";
  import { Purpose } from "$bindings/savedconnection";
  import {
    speechLanguageOptions,
    speechLanguageValue,
  } from "$lib/utils/speechLanguages";
  import type { Session } from "$lib/stores/session.svelte";
  import { State, TTSPhase, TTSSource } from "$lib/state";
  import LanguagePicker from "$lib/components/settings/LanguagePicker.svelte";
  import ModelProfilePicker from "$lib/components/settings/ModelProfilePicker.svelte";
  import RequestSettings from "$lib/components/settings/RequestSettings.svelte";
  import SettingsCard from "$lib/components/settings/SettingsCard.svelte";
  import SettingRow from "$lib/components/settings/SettingRow.svelte";
  import SpeechSpeedControl from "$lib/components/settings/SpeechSpeedControl.svelte";
  import TaskModel from "$lib/components/settings/TaskModel.svelte";
  import ValueRow from "$lib/components/settings/ValueRow.svelte";
  import ValueInput from "$lib/components/settings/ValueInput.svelte";
  import VoicePicker from "$lib/components/settings/VoicePicker.svelte";
  import { Switch } from "$lib/components/ui/switch";
  import { Button } from "$lib/components/ui/button";
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import SquareIcon from "@lucide/svelte/icons/square";
  import Volume2Icon from "@lucide/svelte/icons/volume-2";

  let {
    session,
    onManageRuntime,
    disabled: locked = false,
  }: {
    session: Session;
    onManageRuntime: () => void;
    disabled?: boolean;
  } = $props();
  const editor = $derived(session.editor);
  const settings = $derived(editor.draft!);
  const status = $derived(session.speech.status);
  /** A preview speaks with these choices, so they stay put until it starts. */
  const disabled = $derived(locked || session.speech.previewing);
  const canPreview = $derived(
    session.dictation.status.state === State.Idle &&
      !session.files.status.canCancel,
  );
  const speech = $derived(settings.textToSpeech);
  const profile = $derived(
    settings.modelProfiles.speech?.find(
      (p) => p.id === (speech.modelProfile || ID.Generic),
    ),
  );
  const magpie = $derived(profile?.id === ID.MagpieTTS);
  const languages = $derived(speechLanguageOptions(profile, editor.voices));
  const allowedVoices = $derived(
    magpie
      ? [
          "default",
          ...(!editor.voices?.errorKind && editor.voices?.voices?.length
            ? editor.voices.voices.map((voice) => voice.id)
            : (profile?.voices ?? [])),
        ].filter((voice, index, all) => all.indexOf(voice) === index)
      : (profile?.voices ?? []),
  );
  const previewing = $derived(
    status.source === TTSSource.SourcePreview &&
      [TTSPhase.Generating, TTSPhase.Playing, TTSPhase.Paused].includes(
        status.phase,
      ),
  );
  /** A preview of the old choice must not play as if it were the new one. */
  function forgetPreview() {
    if (previewing) void session.speech.stopTTS();
    else if (status.source === TTSSource.SourcePreview && status.canClear)
      void session.speech.clearTTSAudio();
  }
  $effect(() => {
    if (speech.enabled && speech.speed === 0) speech.speed = 1;
  });
</script>

<div class="settings-stack">
  <SettingsCard>
    <SettingRow
      title="Text to speech"
      controlID="tts-enabled"
      description="Read out text you write, or your transcripts."
      >{#snippet control()}<Switch
          id="tts-enabled"
          bind:checked={speech.enabled}
          aria-label="Enable text to speech"
        />{/snippet}</SettingRow
    >
    <TaskModel
      id="tts-model"
      {editor}
      purpose={Purpose.Speech}
      role={Role.Speech}
      runtime={session.runtime}
      {onManageRuntime}
      {disabled}
    >
      <ModelProfilePicker
        id="speech-model-profile"
        value={speech.modelProfile}
        profiles={settings.modelProfiles.speech ?? []}
        {disabled}
        onChange={(id) => {
          speech.modelProfile = id;
          speech.options = { language: "", instructions: "" };
          if (id === ID.Qwen3TTS) speech.voice = "ryan";
          if (
            id === ID.MagpieTTS &&
            !settings.modelProfiles.speech
              ?.find((p) => p.id === id)
              ?.voices?.includes(speech.voice)
          )
            speech.voice = "default";
        }}
      />
    </TaskModel>
    <VoicePicker
      id="tts-voice"
      value={magpie && (!speech.voice || speech.voice === "alloy")
        ? "default"
        : speech.voice}
      supported={!!profile?.capabilities.voiceDiscovery}
      result={editor.voices}
      {allowedVoices}
      busy={editor.voicesBusy}
      {disabled}
      onChoose={(voice) => {
        speech.voice = voice;
        forgetPreview();
        return true;
      }}
      onDiscover={() => void editor.discoverVoices()}
    >
      {#snippet actions()}
        <!-- One button of one width: the picker beside it never moves. Saving
             and clearing the audio stay with the playback bar. -->
        <Button
          variant="outline"
          size="sm"
          class="w-24 shrink-0"
          disabled={!previewing && (disabled || !canPreview || !speech.enabled)}
          onclick={() =>
            void (previewing
              ? session.speech.stopTTS()
              : session.speech.previewVoice(settings))}
        >
          {#if status.phase === TTSPhase.Generating && previewing}<LoaderCircleIcon
              data-icon="inline-start"
              class="animate-spin motion-reduce:animate-none"
            />{:else if previewing}<SquareIcon
              data-icon="inline-start"
            />{:else}<Volume2Icon data-icon="inline-start" />{/if}
          {previewing ? "Stop" : "Preview"}
        </Button>
      {/snippet}
    </VoicePicker>
    <!-- Without support there is nothing to set, except undoing an earlier speed. -->
    {#if profile?.capabilities.speechSpeed || (speech.speed && speech.speed !== 1)}<SpeechSpeedControl
        id="tts-speed"
        value={speech.speed}
        supported={!!profile?.capabilities.speechSpeed}
        {disabled}
        onChange={(speed) => {
          speech.speed = speed;
          forgetPreview();
        }}
      />{/if}
    {#if profile?.capabilities.speechLanguage}
      <ValueRow
        id="tts-language"
        label="Speech language"
        hint={magpie &&
        profile.capabilities.voiceDiscovery &&
        !editor.voices?.languages?.length
          ? "Japanese and Mandarin appear here if the server offers them. Refresh voices to look."
          : ""}
      >
        {#snippet control()}
          <LanguagePicker
            id="tts-language"
            {languages}
            restricted
            {disabled}
            bind:value={
              () => speechLanguageValue(profile, speech.options.language),
              (language) => {
                speech.options.language = language;
                forgetPreview();
              }
            }
          />
        {/snippet}
      </ValueRow>
    {/if}
    {#if profile?.capabilities.speechInstructions}
      <div class="form-row" data-shape="stacked">
        <label for="tts-instructions" class="form-label">Voice style</label>
        <textarea
          id="tts-instructions"
          rows="3"
          maxlength="500"
          class={`${fieldControl} w-full px-2.5 py-2`}
          placeholder="Speak warmly and clearly, with a relaxed pace."
          {disabled}
          bind:value={speech.options.instructions}
          onchange={forgetPreview}
        ></textarea>
        <p class="form-help mt-0">
          Describe tone, emotion, or delivery. Leave empty for the voice’s usual
          style.
        </p>
      </div>
    {/if}
  </SettingsCard>

  <RequestSettings {editor} purpose={Purpose.Speech}>
    <ValueRow
      id="tts-timeout"
      label="Request timeout"
      hint="Longest wait for the server to produce audio."
    >
      {#snippet control()}
        <ValueInput
          id="tts-timeout"
          type="number"
          min={10}
          max={3600}
          step={10}
          bind:value={speech.timeoutSeconds}
        />
      {/snippet}
      {#snippet action()}seconds{/snippet}
    </ValueRow>
    <p class="form-note">
      Up to 4,096 characters at a time. Audio is kept only until you clear it,
      make something new, record, or quit.
    </p>
  </RequestSettings>
</div>
