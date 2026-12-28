<script lang="ts">
  import type { ManagedRuntimeState } from "$lib/stores/managed-runtime.svelte";
  import type { SettingsEditor } from "$lib/stores/editor.svelte";
  import { Purpose } from "$bindings/savedconnection";
  import { ID, Role } from "$bindings/compatibility";
  import TaskModel from "$lib/components/settings/TaskModel.svelte";
  import CleanupControls from "$lib/components/settings/CleanupControls.svelte";
  import CustomInstructionEditor from "$lib/components/settings/CustomInstructionEditor.svelte";
  import ModelProfilePicker from "$lib/components/settings/ModelProfilePicker.svelte";
  import S1MiniProfileSettings from "$lib/components/settings/S1MiniProfileSettings.svelte";
  import SettingsCard from "$lib/components/settings/SettingsCard.svelte";
  import SettingRow from "$lib/components/settings/SettingRow.svelte";
  import ValueRow from "$lib/components/settings/ValueRow.svelte";
  import ValueInput from "$lib/components/settings/ValueInput.svelte";
  import { Switch } from "$lib/components/ui/switch";
  import { PostProcessingPreset, type Settings } from "$lib/state";
  import { processingProfile } from "$lib/utils/processingProfiles";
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
  const profiles = $derived(editor.processingProfiles);
  const processor = $derived(settings.postProcessing);
  const compatibility = $derived(
    settings.modelProfiles.postProcessing?.find(
      (p) => String(p.id) === (processor.preset || ID.Generic),
    ),
  );
  const selectedProfile = $derived(
    processingProfile(profiles, processor.preset),
  );
  function updateS1Mini(
    patch: Partial<
      Pick<Settings["postProcessing"], "styling" | "structure" | "context">
    >,
  ) {
    Object.assign(settings.postProcessing, patch);
  }
</script>

<div class="settings-stack">
  <SettingsCard>
    <SettingRow
      title="Clean up transcripts"
      controlID="cleanup-enabled"
      description="Fix punctuation, filler words and formatting with a language model. If cleanup fails, you still get the original."
      >{#snippet control()}<Switch
          id="cleanup-enabled"
          bind:checked={settings.postProcessing.enabled}
          aria-label="Clean up transcripts"
        />{/snippet}</SettingRow
    >
    <TaskModel
      id="cleanup-model"
      {editor}
      purpose={Purpose.Cleanup}
      role={Role.PostProcessing}
      {runtime}
      {onManageRuntime}
      {disabled}
    >
      <ModelProfilePicker
        id="cleanup-model-profile"
        value={processor.preset}
        profiles={settings.modelProfiles.postProcessing ?? []}
        onChange={(id) => {
          const profile = profiles.find((p) => String(p.id) === id);
          if (profile) settings.postProcessing.preset = profile.id;
        }}
      />
    </TaskModel>
  </SettingsCard>

  {#if selectedProfile?.id === PostProcessingPreset.PostProcessingPresetS1Mini}
    <S1MiniProfileSettings
      processor={settings.postProcessing}
      profile={selectedProfile}
      onChange={updateS1Mini}
    />
  {:else if selectedProfile}
    <CustomInstructionEditor
      bind:value={settings.postProcessing.systemPrompt}
      recommended={selectedProfile.recommendedInstruction ?? ""}
      maximumBytes={selectedProfile.maximumInstructionBytes ?? 0}
    />
  {/if}

  <CleanupControls
    bind:options={settings.postProcessing.generationOptions}
    capabilities={compatibility?.capabilities}
    s1Mini={!!compatibility?.reasoningOffRequired}
  />

  <RequestSettings {editor} purpose={Purpose.Cleanup}>
    <ValueRow
      id="cleanup-timeout"
      label="Request timeout"
      hint="Longest wait before the original text is used instead."
      >{#snippet action()}seconds{/snippet}{#snippet control()}<ValueInput
          id="cleanup-timeout"
          type="number"
          min={10}
          max={3600}
          step={10}
          bind:value={settings.postProcessing.timeoutSeconds}
        />{/snippet}</ValueRow
    >
  </RequestSettings>
</div>
