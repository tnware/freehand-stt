<script lang="ts">
  import { liveInsertionUnavailableReason } from "$lib/utils/liveInsertion";
  import PowerIcon from "@lucide/svelte/icons/power";
  import TextCursorInputIcon from "@lucide/svelte/icons/text-cursor-input";
  import PaletteIcon from "@lucide/svelte/icons/palette";
  import NativePermissionsCard from "$lib/components/settings/NativePermissionsCard.svelte";
  import { platformPresentation } from "$lib/platform";
  import { Badge } from "$lib/components/ui/badge";
  import * as ToggleGroup from "$lib/components/ui/toggle-group";
  import { Switch } from "$lib/components/ui/switch";
  import SettingRow from "$lib/components/settings/SettingRow.svelte";
  import SettingsCard from "$lib/components/settings/SettingsCard.svelte";
  import { AppearanceMode, InsertionMode, type Settings } from "$lib/state";

  let {
    settings = $bindable(),
    deliveryOnly = false,
  }: { settings: Settings; deliveryOnly?: boolean } = $props();

  const liveInsertionReason = $derived(
    liveInsertionUnavailableReason(settings),
  );

  const native = $derived(platformPresentation(settings.platform));
  const mica = $derived(native.supportsMica && settings.useMica);

  let deliveryMode = $derived(
    settings.autoInsert ? InsertionMode.DirectInput : InsertionMode.ManualCopy,
  );
  let appearanceRestartRequired = $derived(
    !mica &&
      (!native.supportsMica || settings.useMica === settings.micaActive) &&
      settings.appearanceMode !== settings.appearanceModeActive,
  );

  const appearanceModes = $derived([
    {
      value: AppearanceMode.AppearanceModeSystem,
      label: "System",
      description: native.followSystem,
    },
    {
      value: AppearanceMode.AppearanceModeLight,
      label: "Light",
      description: "Always light",
    },
    {
      value: AppearanceMode.AppearanceModeDark,
      label: "Dark",
      description: "Always dark",
    },
  ]);

  const chooseAppearanceMode = (value: string) => {
    const selected = appearanceModes.find((mode) => mode.value === value);
    if (selected && !mica) settings.appearanceMode = selected.value;
  };

  const chooseDeliveryMode = (value: string) => {
    if (value === InsertionMode.DirectInput) settings.autoInsert = true;
    if (value === InsertionMode.ManualCopy) settings.autoInsert = false;
  };
</script>

{#if !deliveryOnly}
  {#if native.mac}<NativePermissionsCard />{/if}

  <SettingsCard title="Startup">
    {#snippet icon()}<PowerIcon />{/snippet}
    <SettingRow
      controlID="start-with-windows"
      title={native.startTitle}
      description={native.startDescription}
    >
      {#snippet control()}
        <Switch
          id="start-with-windows"
          bind:checked={settings.startWithWindows}
          aria-label={native.startTitle}
        />
      {/snippet}
    </SettingRow>

    <SettingRow
      controlID="show-window-on-launch"
      title="Show window when launched"
      description={native.launchDescription}
    >
      {#snippet control()}
        <Switch
          id="show-window-on-launch"
          bind:checked={settings.showWindowOnLaunch}
          aria-label="Show window when launched"
        />
      {/snippet}
    </SettingRow>

    <SettingRow
      controlID="check-for-updates"
      title="Check for updates automatically"
      description="Check GitHub Releases in the background. Freehand never applies an update without asking you."
    >
      {#snippet control()}
        <Switch
          id="check-for-updates"
          bind:checked={settings.checkForUpdates}
          aria-label="Check for updates automatically"
        />
      {/snippet}
    </SettingRow>
  </SettingsCard>

  <SettingsCard title="Appearance">
    {#snippet icon()}<PaletteIcon />{/snippet}
    <SettingRow
      title="Color mode"
      description={mica
        ? "Mica follows the Windows light or dark setting. Your solid-window preference is preserved for when Mica is off."
        : `${native.followSystem} or keep Freehand independently light or dark. Applies after restarting the app.`}
    >
      {#snippet control()}
        {#if appearanceRestartRequired}
          <Badge variant="secondary">Restart required</Badge>
        {/if}
      {/snippet}

      <ToggleGroup.Root
        layout="segments"
        class="grid-cols-3"
        type="single"
        spacing={1}
        size="sm"
        value={settings.appearanceMode}
        onValueChange={(value) => value && chooseAppearanceMode(value)}
        disabled={mica}
        aria-label="Color mode"
      >
        {#each appearanceModes as mode (mode.value)}
          <ToggleGroup.Item
            id={`appearance-${mode.value}`}
            value={mode.value}
            title={mode.description}>{mode.label}</ToggleGroup.Item
          >
        {/each}
      </ToggleGroup.Root>
    </SettingRow>

    {#if native.supportsMica}
      <SettingRow
        controlID="use-mica"
        title="Use Windows Mica backdrop"
        description="Show the Windows system material through the app shell where supported. Mica always follows the Windows light or dark setting and applies after restarting the app."
      >
        {#snippet control()}
          <div class="flex items-center gap-3">
            {#if settings.useMica !== settings.micaActive}
              <Badge variant="secondary">Restart required</Badge>
            {/if}
            <Switch
              id="use-mica"
              bind:checked={settings.useMica}
              aria-label="Use Windows Mica backdrop"
            />
          </div>
        {/snippet}
      </SettingRow>
    {/if}
  </SettingsCard>
{/if}

<SettingsCard title={deliveryOnly ? "" : "Text delivery"}>
  {#snippet icon()}<TextCursorInputIcon />{/snippet}
  <SettingRow
    title="Finished dictation"
    description={settings.autoInsert
      ? "Types into the app you were using when recording started, and only if it is still focused. The clipboard is not touched."
      : "Stays in Freehand until you choose Copy. Nothing is inserted or copied for you."}
  >
    <ToggleGroup.Root
      layout="segments"
      class="grid-cols-2"
      type="single"
      spacing={1}
      size="sm"
      value={deliveryMode}
      onValueChange={(value) => value && chooseDeliveryMode(value)}
      aria-label="Transcript delivery mode"
    >
      <ToggleGroup.Item
        id="delivery-direct-input"
        value={InsertionMode.DirectInput}>Direct input</ToggleGroup.Item
      >
      <ToggleGroup.Item
        id="delivery-manual-copy"
        value={InsertionMode.ManualCopy}>Manual copy</ToggleGroup.Item
      >
    </ToggleGroup.Root>
  </SettingRow>
  <SettingRow
    controlID="live-insert"
    title="Type words as you speak"
    description={liveInsertionReason ||
      "Types into the app without waiting for Stop. Pauses while you are in another window or holding a key such as Shift or Ctrl. Cancel does not remove typed text."}
  >
    {#snippet control()}
      <Switch
        id="live-insert"
        bind:checked={settings.liveInsert}
        disabled={!!liveInsertionReason}
        aria-label="Type words as you speak"
      />
    {/snippet}
  </SettingRow>
</SettingsCard>
