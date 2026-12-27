<script lang="ts">
  import * as Slider from "$lib/components/ui/slider";
  import { Button } from "$lib/components/ui/button";
  let {
    id,
    value,
    supported,
    disabled = false,
    compact = false,
    onChange,
  }: {
    id: string;
    value: number;
    supported: boolean;
    disabled?: boolean;
    compact?: boolean;
    onChange: (speed: number) => boolean | Promise<boolean>;
  } = $props();
  let pending = $state(false);
  let preview = $state<number | null>(null);
  const shown = $derived(preview ?? value);
  async function commit(speed: number) {
    pending = true;
    try {
      await onChange(speed);
    } finally {
      preview = null;
      pending = false;
    }
  }
</script>

<div class="form-row" data-shape="field">
  <div class="form-caption min-w-0">
    <label for={id} class="form-label">Speaking speed</label>
  <p
    id={`${id}-help`}
    class={supported
      ? "sr-only"
      : "form-help"}
  >
    {supported
      ? "Applies to the next generation, from 0.25× to 4×."
      : "This model profile does not support adjustable speed."}
  </p>
  </div>
  <div class="form-control">
    <div class="min-w-0 flex-1">
    <Slider.Root
      {id}
      type="single"
      min={0.25}
      max={4}
      step={0.05}
      value={shown}
      disabled={disabled || pending || !supported}
      onValueChange={(speed) => (preview = speed)}
      onValueCommit={commit}
      aria-label="Speech playback speed"
      aria-describedby={`${id}-help`}
    />
    </div>
    <span class="form-value min-w-10 justify-end">{shown.toFixed(2)}×</span>
  {#if !supported && value !== 1}
    <Button
      variant="outline"
      size="xs"
      disabled={disabled || pending}
      onclick={() => void commit(1)}
    >
      Use normal speed
    </Button>
  {/if}
  </div>
</div>
