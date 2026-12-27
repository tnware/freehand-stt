<script lang="ts">
  import { getContext } from "svelte";
  import { SETTINGS_NAVIGATION, type SettingsSectionID } from "$lib/navigation";
  import { Service as WindowingService } from "$bindings/windowing";
  import type { Settings } from "$lib/state";
  import SettingsCard from "./SettingsCard.svelte";
  import { Button } from "$lib/components/ui/button";
  let { settings, voice = false }: { settings: Settings; voice?: boolean } =
    $props();
  const navigate = getContext<((id: SettingsSectionID) => void) | undefined>(
    SETTINGS_NAVIGATION,
  );
  let error = $state("");
  const enabled = $derived(
    voice ? settings.vocabulary.voice : settings.vocabulary.files,
  );
  async function open() {
    if (navigate) {
      navigate("vocabulary");
      return;
    }
    try {
      await WindowingService.OpenSettings("vocabulary");
    } catch {
      error = "Could not open Vocabulary settings.";
    }
  }
</script>

<SettingsCard>
  <div class="form-row" data-shape="inline">
    <div class="form-caption min-w-0">
      <p class="form-label">Vocabulary</p>
      <p class="form-help">
        {enabled
          ? "On. Helps with names and unusual words."
          : "Off. Add names and unusual words to listen for."}
      </p>
      {#if error}<p class="form-error" role="alert">{error}</p>{/if}
    </div>
    <div class="form-control">
      <Button variant="outline" size="sm" aria-label="Vocabulary" onclick={open}
        >Edit list</Button
      >
    </div>
  </div>
</SettingsCard>
