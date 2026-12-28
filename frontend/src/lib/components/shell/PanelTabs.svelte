<script lang="ts">
  import ChevronDownIcon from "@lucide/svelte/icons/chevron-down";
  import { Button } from "$lib/components/ui/button";

  export type PanelTab = { id: string; label: string };

  let {
    tabs,
    active = $bindable(),
    onHide,
    panelID,
    label = "Panel",
  }: {
    tabs: PanelTab[];
    active: string;
    onHide: () => void;
    panelID?: string;
    label?: string;
  } = $props();
  function select(id: string) {
    active = id;
  }
  function navigate(event: KeyboardEvent, index: number) {
    let next: number;
    if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
    else if (event.key === "ArrowLeft")
      next = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    else return;
    event.preventDefault();
    select(tabs[next].id);
    const button = event.currentTarget;
    if (button instanceof HTMLButtonElement)
      button.parentElement
        ?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
        [next]?.focus();
  }
</script>

<!--
  The bottom panel's strip, shared by every pane that has one. The selected tab
  is underlined rather than filled so the row reads as panel chrome, not a row
  of buttons.
-->
<div class="workbench-toolbar h-7 justify-between gap-0 px-0">
  <div
    class="flex h-full min-w-0 overflow-x-auto"
    role="tablist"
    aria-label={label}
  >
    {#each tabs as tab, index (tab.id)}
      <button
        type="button"
        role="tab"
        aria-selected={active === tab.id}
        aria-controls={panelID}
        tabindex={active === tab.id ? 0 : -1}
        class="workbench-tab"
        onkeydown={(event) => navigate(event, index)}
        onclick={() => select(tab.id)}>{tab.label}</button
      >
    {/each}
  </div>
  <div class="flex shrink-0 items-center gap-2 pr-1.5">
    <Button
      variant="ghost"
      size="xs"
      class="size-6 rounded-sm p-0"
      aria-label="Hide panel"
      title="Hide panel"
      onclick={onHide}
    >
      <ChevronDownIcon class="size-3.5" />
    </Button>
  </div>
</div>
