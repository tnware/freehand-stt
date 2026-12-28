<script lang="ts">
  import type { ManagedRuntimeState } from "$lib/stores/managed-runtime.svelte";
  import type { SettingsEditor } from "$lib/stores/editor.svelte";
  import { Purpose } from "$bindings/savedconnection";
  import ModelProfilePicker from "$lib/components/settings/ModelProfilePicker.svelte";
  import LanguagePicker from "$lib/components/settings/LanguagePicker.svelte";
  import TaskModel from "$lib/components/settings/TaskModel.svelte";
  import TranscriptionControls from "$lib/components/settings/TranscriptionControls.svelte";
  import SettingsCard from "$lib/components/settings/SettingsCard.svelte";
  import ValueRow from "$lib/components/settings/ValueRow.svelte";
  import ValueInput from "$lib/components/settings/ValueInput.svelte";
  import { PostProcessingPreset } from "$lib/state";
  import { ID } from "$bindings/modelprofile";
  import RequestSettings from "$lib/components/settings/RequestSettings.svelte";
  let {
    editor,
    runtime,
    onManageRuntime,
    disabled = false,
  }: {
    editor: SettingsEditor;
    runtime: ManagedRuntimeState;
    onManageRuntime: () => void;
    disabled?: boolean;
  } = $props();
  const settings = $derived(editor.draft!);
  const compatibility = $derived(
    settings.modelProfiles.transcription?.find(
      (p) => p.id === (settings.modelProfile || ID.Generic),
    ),
  );
  function updateFileTimeoutMinutes(event: Event) {
    const n = (event.currentTarget as HTMLInputElement).valueAsNumber;
    if (Number.isFinite(n))
      settings.fileTranscriptionTimeoutSeconds = Math.round(n * 60);
  }
</script>

<SettingsCard>
  <TaskModel
    id="model"
    {editor}
    purpose={Purpose.Transcription}
    {runtime}
    {onManageRuntime}
    {disabled}
    serverLoaded={!!compatibility?.capabilities.serverLoadedModel &&
      !settings.compatibilityProfiles.transcription?.find(
        (p) => p.id === settings.compatibilityProfile,
      )?.capabilities.realtime}
  >
    <ModelProfilePicker
      id="transcription-model-profile"
      value={settings.modelProfile}
      profiles={settings.modelProfiles.transcription ?? []}
      onChange={(id) => {
        settings.modelProfile = id;
        settings.transcriptionOptions = {
          nemo: {
            disablePunctuation: false,
            normalize: false,
            profanityFilter: false,
            endpointingMilliseconds: 0,
          },
          prompt: "",
          temperatureOverride: false,
          temperature: 0,
        };
        const languages = settings.modelProfiles.transcription?.find(
          (p) => p.id === id,
        )?.languages;
        if (
          languages?.length &&
          !languages.some((l) => l.code === settings.language)
        ) {
          settings.language = languages[0]?.code ?? "auto";
        }
      }}
    />
  </TaskModel>
  <ValueRow id="language" label="Spoken language">
    {#snippet control()}
      <LanguagePicker
        id="language"
        unavailableReason={!compatibility?.capabilities.languageHint &&
        !compatibility?.languages?.length
          ? "This model profile does not support choosing a language."
          : ""}
        restricted={!!compatibility?.languages?.length}
        languages={compatibility?.languages?.length
          ? compatibility.languages
          : (settings.transcriptionLanguages ?? [])}
        disabled={!compatibility?.capabilities.languageHint &&
          !compatibility?.languages?.length}
        bind:value={
          () => settings.language ?? "", (value) => (settings.language = value)
        }
      />
    {/snippet}
  </ValueRow>

  {#if settings.postProcessing.enabled && settings.postProcessing.preset === PostProcessingPreset.PostProcessingPresetS1Mini}
    <p class="form-note">
      S1-mini cleanup is English only. Non-English selections or detected
      results keep the raw transcript. When no language is known, S1-mini runs
      assuming English. Choose custom cleanup or turn cleanup off for other
      languages.
    </p>
  {/if}
</SettingsCard>

<TranscriptionControls
  managed={!!settings.managedInstanceID}
  bind:options={settings.transcriptionOptions}
  capabilities={compatibility?.capabilities}
/>

<RequestSettings {editor} purpose={Purpose.Transcription}>
  <ValueRow
    id="file-transcription-timeout"
    label="Request timeout"
    hint="Maximum time for one stored-file upload and transcription, including a streamed response."
  >
    {#snippet control()}
      <ValueInput
        id="file-transcription-timeout"
        type="number"
        min={1}
        max={1440}
        step={1}
        value={Math.round(settings.fileTranscriptionTimeoutSeconds / 60)}
        oninput={updateFileTimeoutMinutes}
      />
    {/snippet}
    {#snippet action()}minutes{/snippet}
  </ValueRow>
</RequestSettings>
