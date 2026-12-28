<script lang="ts">
  import { getContext } from "svelte";
  import { SETTINGS_NAVIGATION, type SettingsSectionID } from "$lib/navigation";
  import type { Settings } from "$lib/state";
  import SettingsCard from "./SettingsCard.svelte";
  import { Button } from "$lib/components/ui/button";
  let { settings, voice = false }: { settings: Settings; voice?: boolean } =
    $props();
  const navigate =
    getContext<(id: SettingsSectionID) => void>(SETTINGS_NAVIGATION);
  const enabled = $derived(
    voice ? settings.vocabulary.voice : settings.vocabulary.files,
  );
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
    </div>
    <div class="form-control">
      <Button variant="outline" size="sm" aria-label="Vocabulary" onclick={() => navigate("vocabulary")}
        >Edit list</Button
      >
    </div>
  </div>
</SettingsCard>
