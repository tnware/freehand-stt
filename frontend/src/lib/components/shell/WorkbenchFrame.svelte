<script lang="ts">
  import { tick, untrack, type Snippet } from "svelte";
  import type {
    SidebarID,
    WorkbenchLayout,
  } from "$lib/workbench-layout.svelte";
  import LayoutDivider from "./LayoutDivider.svelte";
  let {
    layout,
    area,
    children,
    panel,
    panelAvailable = true,
  }: {
    layout: WorkbenchLayout;
    area: SidebarID;
    children: Snippet;
    panel: Snippet;
    panelAvailable?: boolean;
  } = $props();
  const bottomVisible = $derived(panelAvailable && layout.bottomVisible);
  const sidebar = $derived(layout.sidebars[area]);
  const primaryVisible = $derived(layout.primaryVisible && Boolean(sidebar));
  let primary = $state<HTMLElement>();
  let bottom = $state<HTMLElement>();
  let center = $state<HTMLDivElement>();

  function restoreFocus(label: string) {
    void tick().then(() => {
      const button = document.querySelector<HTMLButtonElement>(
        `button[aria-label="${label}"]`,
      );
      const fallback =
        document.querySelector<HTMLButtonElement>(
          'button[aria-label="Toggle primary sidebar"]:enabled',
        ) ??
        document.querySelector<HTMLButtonElement>(
          'nav[aria-label="Workspace"] button[aria-current="page"]:enabled',
        );
      (button && !button.disabled ? button : fallback)?.focus();
    });
  }
  // Navigation closes a compact drawer; wide-screen visibility is a workspace preference.
  $effect(() => {
    area;
    untrack(() => {
      layout.compactPrimaryOpen = false;
    });
  });
  $effect(() => {
    if (!layout.compact.current) layout.compactPrimaryOpen = false;
  });
  $effect.pre(() => {
    const active = document.activeElement;
    const separator =
      active?.getAttribute("role") === "separator"
        ? active.getAttribute("aria-label")
        : "";
    if (!primaryVisible && primary?.contains(document.activeElement))
      restoreFocus("Toggle primary sidebar");
    if (
      !bottomVisible &&
      (bottom?.contains(active) ||
        separator === "Resize editor and bottom panel")
    )
      restoreFocus("Toggle bottom panel");
  });
  $effect(() => {
    if (!layout.compact.current || !layout.compactPrimaryOpen) return;
    void tick().then(() =>
      primary
        ?.querySelector<HTMLElement>(
          'input, [aria-current="true"], [aria-pressed="true"], button',
        )
        ?.focus(),
    );
  });
  function closePrimary() {
    layout.compactPrimaryOpen = false;
    restoreFocus("Toggle primary sidebar");
  }
</script>

<svelte:window
  onkeydown={(event) => {
    if (
      event.key === "Escape" &&
      !event.defaultPrevented &&
      layout.compact.current &&
      layout.compactPrimaryOpen
    ) {
      event.preventDefault();
      closePrimary();
    }
  }}
/>

<div
  class="workbench-frame relative flex min-h-0 min-w-0 flex-1 overflow-hidden"
>
  {#if layout.compact.current && primaryVisible}
    <button
      type="button"
      class="absolute inset-0 z-40"
      style="background: var(--dialog-smoke)"
      style:inset-inline-start="min(280px, 85%)"
      aria-label="Dismiss primary sidebar"
      onclick={closePrimary}
    ></button>
  {/if}
  <aside
    bind:this={primary}
    id="workbench-primary-sidebar"
    aria-label="Primary sidebar"
    class="primary-sidebar"
    class:compact={layout.compact.current}
    style:display={primaryVisible ? "flex" : "none"}
  >
    {#if sidebar}{@render sidebar()}{/if}
  </aside>

  <div
    class="workbench-columns grid grid-cols-[minmax(0,1fr)] min-h-0 min-w-0 flex-1"
    inert={layout.compact.current && primaryVisible}
  >
    <div
      bind:this={center}
      class="grid min-h-0 min-w-0 overflow-hidden"
      style:grid-template-rows={bottomVisible
        ? `minmax(0, ${100 - layout.bottomSize}fr) 1px minmax(120px, ${layout.bottomSize}fr)`
        : "minmax(0, 1fr)"}
    >
      <div class="flex min-h-0 min-w-0 flex-col overflow-hidden">
        {@render children()}
      </div>
      {#if bottomVisible}
        <LayoutDivider
          orientation="horizontal"
          label="Resize editor and bottom panel"
          value={layout.bottomSize}
          min={18}
          max={55}
          container={center}
          onResize={(value) => (layout.bottomSize = value)}
        />
        <section
          bind:this={bottom}
          id="workbench-bottom-panel"
          aria-label="Bottom panel"
          class="flex min-h-0 min-w-0 flex-col overflow-hidden"
        >
          {@render panel()}
        </section>
      {/if}
    </div>
  </div>
</div>

<style>
  .primary-sidebar {
    width: 252px;
    min-width: 0;
    min-height: 0;
    flex-shrink: 0;
    flex-direction: column;
    overflow: hidden;
    background: var(--layer-fill);
  }
  .primary-sidebar.compact {
    position: absolute;
    inset: 0 auto 0 0;
    z-index: 41;
    width: min(280px, 85%);
    box-shadow: 8px 0 24px #0003;
  }
  .primary-sidebar :global(> *) {
    width: 100%;
    height: 100%;
  }
</style>
