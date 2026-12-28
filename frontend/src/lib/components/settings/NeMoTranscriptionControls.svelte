<script lang="ts">
  import type { NeMoOptions } from "$bindings/compatibility";
  import { Switch } from "$lib/components/ui/switch";
  import ValueInput from "./ValueInput.svelte";
  import SettingsDisclosure from "./SettingsDisclosure.svelte";

  let {
    options,
    realtime = false,
    managed = false,
    disabled = false,
    onChange,
  }: {
    options: NeMoOptions;
    realtime?: boolean;
    managed?: boolean;
    disabled?: boolean;
    onChange: (options: NeMoOptions) => void;
  } = $props();
  const uid = $props.id();
  function update(changes: Partial<NeMoOptions>) {
    onChange({ ...options, ...changes });
  }
</script>

<SettingsDisclosure
  title="More transcription options"
  description="Punctuation, text formatting, and server processing"
>
  <div class="form-row" data-shape="inline">
    <div class="form-caption min-w-0">
      <label for={`${uid}-punctuation`} class="form-label">Automatic punctuation</label>
    </div>
    <div class="form-control">
      <Switch
        id={`${uid}-punctuation`}
        checked={!options.disablePunctuation}
        {disabled}
        onCheckedChange={(enabled) => update({ disablePunctuation: !enabled })}
      />
    </div>
  </div>
  <div class="form-row" data-shape="inline">
    <div class="form-caption min-w-0">
      <label for={`${uid}-normalize`} class="form-label">Normalize numbers and dates</label>
      <p class="form-help">
        Turns “twenty one” into “21”. Needs language-specific grammars configured
        on the server. Off keeps spoken wording.
      </p>
    </div>
    <div class="form-control">
      <Switch
        id={`${uid}-normalize`}
        checked={options.normalize}
        {disabled}
        onCheckedChange={(normalize) => update({ normalize })}
      />
    </div>
  </div>
  <div class="form-row" data-shape="inline">
    <div class="form-caption min-w-0">
      <label for={`${uid}-profanity`} class="form-label">Profanity filter</label>
      <p class="form-help">
        Needs a word list configured on the server. Freehand cannot tell whether
        the list or grammars are loaded.
      </p>
    </div>
    <div class="form-control">
      <Switch
        id={`${uid}-profanity`}
        checked={options.profanityFilter}
        {disabled}
        onCheckedChange={(profanityFilter) => update({ profanityFilter })}
      />
    </div>
  </div>
  {#if managed}<p class="form-note">
      Engines installed by Freehand do not include normalization grammars or a profanity word
      list. These requests have no effect without those assets.
    </p>{/if}
  {#if realtime}
    <div class="form-row" data-shape="inline">
      <div class="form-caption min-w-0">
        <label for="voice-endpointing" class="form-label"
          >Pause that ends a phrase</label
        >
        <p class="form-help">
          From 100 to 10,000 ms, or 0 for the server’s own. It only works if the
          server already splits speech at pauses, and it does not decide when
          Freehand stops recording.
          {#if managed}Engines installed by Freehand keep their own setting.{/if}
        </p>
      </div>
      <div class="form-control">
        <ValueInput
          id="voice-endpointing"
          type="number"
          min={0}
          max={10000}
          step={100}
          value={options.endpointingMilliseconds}
          {disabled}
          aria-invalid={options.endpointingMilliseconds !== 0 &&
            (options.endpointingMilliseconds < 100 ||
              options.endpointingMilliseconds > 10000)}
          onchange={(event) => {
            const value = event.currentTarget.valueAsNumber;
            update({
              endpointingMilliseconds: Number.isFinite(value) ? value : -1,
            });
          }}
        />
        <span class="form-value">ms</span>
      </div>
    </div>
  {/if}
</SettingsDisclosure>
