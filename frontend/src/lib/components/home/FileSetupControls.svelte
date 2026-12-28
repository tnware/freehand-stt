<script lang="ts">
  import { Purpose } from "$bindings/savedconnection";
  import ConnectionSelect from "$lib/components/settings/ConnectionSelect.svelte";
  import QuickSaveStatus from "$lib/components/settings/QuickSaveStatus.svelte";
  import RuntimeModelPicker from "$lib/components/settings/RuntimeModelPicker.svelte";
  import VocabularyLink from "$lib/components/settings/VocabularyLink.svelte";
  import type { Settings } from "$lib/state";
  import type { SettingsEditor } from "$lib/stores/editor.svelte";
  import type { ManagedRuntimeState } from "$lib/stores/managed-runtime.svelte";
  import { usesServerLoadedModel } from "$lib/utils/compatibility";
  import { rememberedModels } from "$lib/utils/modelSettings";
  import ManagedRuntimeControls from "./ManagedRuntimeControls.svelte";

  let {
    editor,
    settings,
    runtime,
    disabled = false,
    onManageRuntime,
    onAddConnection,
  }: {
    editor: SettingsEditor;
    /** Applied settings: every edit here is saved immediately. */
    settings: Settings;
    runtime: ManagedRuntimeState;
    disabled?: boolean;
    onManageRuntime: () => void;
    onAddConnection: (purpose: Purpose) => void;
  } = $props();
  const uid = $props.id();
  const locked = $derived(disabled || editor.quickSettingsPending.length > 0);
  const stale = $derived(
    editor.sttConnectionStale ||
      editor.connectionResultStale(Purpose.Transcription, settings),
  );
</script>

<fieldset class="m-0 min-w-0 space-y-4 border-0 p-0" {disabled}>
  <div class="space-y-1.5">
    <label for={`${uid}-server`} class="content-value">Runs on</label>
    <ConnectionSelect
      id={`${uid}-server`}
      catalog={settings.savedConnections}
      runtimeInstances={runtime.instances}
      purpose={Purpose.Transcription}
      onAdd={() => onAddConnection(Purpose.Transcription)}
      disabled={locked}
      onChange={(change) => editor.changeConnection(change)}
    />
  </div>
  {#if settings.managedInstanceID}
    <ManagedRuntimeControls
      {runtime}
      instanceID={settings.managedInstanceID}
      disabled={locked}
      onManage={onManageRuntime}
    />
    <VocabularyLink {settings} />
  {:else}<RuntimeModelPicker
      id={`${uid}-model`}
      value={settings.model}
      compact
      immediate
      profileName={settings.modelProfiles.transcription?.find(
        (profile) => profile.id === settings.modelProfile,
      )?.name ?? settings.modelProfile}
      models={stale ? [] : (editor.connection?.modelIDs ?? [])}
      savedModels={rememberedModels(settings, Purpose.Transcription).map(
        (entry) => entry.model,
      )}
      serverLoaded={usesServerLoadedModel(settings)}
      busy={editor.sttConnectionTesting}
      disabled={locked || !settings.savedConnections.selected?.stt}
      onChoose={(model) => editor.updateQuickSettings({ model }, "stt-model")}
      onEnter={() =>
        void editor.ensureConnectionMetadata(Purpose.Transcription, true)}
      metadataStatus={editor.connectionMetadataStatus(Purpose.Transcription)}
      onDiscover={() => void editor.testConnection(editor.applied, "")}
    />
  {/if}
  <QuickSaveStatus
    fields={["stt-model"]}
    pending={editor.quickSettingsPending}
    saved={editor.quickSettingsSaved}
    failed={editor.quickSettingsFailed}
  />
</fieldset>
