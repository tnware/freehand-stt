<script lang="ts">
  import PowerIcon from "@lucide/svelte/icons/power";
  import PaletteIcon from "@lucide/svelte/icons/palette";
  import NativePermissionsCard from "$lib/components/settings/NativePermissionsCard.svelte";
  import { platformPresentation } from "$lib/platform";
  import { Badge } from "$lib/components/ui/badge";
  import * as ToggleGroup from "$lib/components/ui/toggle-group";
  import { Switch } from "$lib/components/ui/switch";
  import SettingRow from "$lib/components/settings/SettingRow.svelte";
  import SettingsCard from "$lib/components/settings/SettingsCard.svelte";
  import { AppearanceMode, type Settings } from "$lib/state";

  let { settings = $bindable() }: { settings: Settings } = $props();

  const native = $derived(platformPresentation(settings.platform));
  const mica = $derived(native.supportsMica && settings.useMica);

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
</script>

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
      ? "Mica follows the Windows light or dark setting."
      : `${native.followSystem}, or keep Freehand light or dark.`}
  >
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
      description="Shows a hint of your desktop behind the window. Changes when Freehand restarts."
    >
      {#snippet control()}
        <div class="flex items-center gap-3">
          {#if settings.useMica !== settings.micaActive}
            <Badge variant="secondary">Restart to apply</Badge>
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
