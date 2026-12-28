<script lang="ts">
  import { Button } from "$lib/components/ui/button";
  import type { Settings } from "$lib/state";
  import {
    holdDelaysTyping,
    overlayShowsWords,
    textDelivery,
    typingWhileSpeakingBlocked,
  } from "$lib/utils/liveDictation";
  import { shortcutText } from "$lib/utils/shortcuts";

  let {
    settings,
    disabled = false,
    onShowOnOverlay,
    onOpenDelivery,
    onOpenOverlay,
  }: {
    settings: Settings;
    disabled?: boolean;
    onShowOnOverlay: () => void;
    onOpenDelivery?: () => void;
    onOpenOverlay?: () => void;
  } = $props();

  const delivery = $derived(textDelivery(settings));
</script>

<!-- What live dictation does right now, so nothing has to be pieced together
     from other pages. The buttons change the parts that are not on. -->
<dl class="live-summary" aria-label="What live dictation does">
  <div>
    <dt>In your app</dt>
    <dd>
      {#if delivery === "speaking"}
        Words are typed as you speak.
        {#if holdDelaysTyping(settings)}
          While you hold {shortcutText(
            settings.holdShortcut ?? "",
            settings.platform,
          )}, they wait until you let go.
        {/if}
      {:else if delivery === "copying"}
        Nothing is typed. You copy the text yourself.
      {:else}
        {typingWhileSpeakingBlocked(settings) ||
          "Text is typed when you stop."}
      {/if}
    </dd>
    {#if onOpenDelivery}<Button
        variant="ghost"
        size="xs"
        aria-label="Change text delivery"
        onclick={onOpenDelivery}>Change</Button
      >{/if}
  </div>
  <div>
    <dt>On the overlay</dt>
    <dd>
      {#if overlayShowsWords(settings)}
        Words appear as you speak.
      {:else if settings.overlayEnabled}
        Words are not shown.
      {:else}
        The overlay is off.
      {/if}
    </dd>
    {#if settings.overlayEnabled && !settings.voiceTranscription.captions}<Button
        variant="outline"
        size="xs"
        {disabled}
        aria-label="Show words on the overlay"
        onclick={onShowOnOverlay}>Show words</Button
      >{:else if onOpenOverlay}<Button
        variant="ghost"
        size="xs"
        aria-label="Change overlay settings"
        onclick={onOpenOverlay}>Change</Button
      >{/if}
  </div>
</dl>

<style>
  .live-summary {
    display: grid;
    grid-column: 1 / -1;
    gap: 2px;
    border-top: 1px solid var(--hairline);
    padding-top: 8px;
    font-size: 12px;
    line-height: 1.5;
  }
  .live-summary > div {
    display: grid;
    grid-template-columns: 6.5rem minmax(0, 1fr) auto;
    min-height: 28px;
    align-items: center;
    gap: 8px;
  }
  dt {
    color: var(--muted-foreground);
  }
  dd {
    min-width: 0;
    text-wrap: pretty;
  }
</style>
