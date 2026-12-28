<script lang="ts">
  import {
    GROUP_LABELS,
    SETTINGS_GROUPS,
    matchingSettingsSections,
  } from "$lib/navigation";
  import type { SettingsSectionID } from "$lib/navigation";
  import SearchIcon from "@lucide/svelte/icons/search";
  import XIcon from "@lucide/svelte/icons/x";
  import TooltipButton from "$lib/components/ui/button/TooltipButton.svelte";
  import { Input } from "$lib/components/ui/input";
  import ArrowUpRightIcon from "@lucide/svelte/icons/arrow-up-right";
  import { cn } from "$lib/utils";
  import { getWorkbenchLayout } from "$lib/workbench-layout.svelte";
  import SidebarContribution from "$lib/components/shell/SidebarContribution.svelte";
  import SidebarHeader from "$lib/components/shell/SidebarHeader.svelte";

  let {
    active,
    sections,
    onSelect,
    invalidSection,
  }: {
    active: SettingsSectionID;
    /** The pages shown here. The others open where they belong. */
    sections: SettingsSectionID[];
    onSelect: (id: SettingsSectionID) => void;
    invalidSection?: SettingsSectionID;
  } = $props();
  let navigationRef = $state<HTMLElement | null>(null);
  const workbench = getWorkbenchLayout();

  const groups = SETTINGS_GROUPS;
  let query = $state("");
  // Dictation pages live beside dictation, but this is where people look for
  // them first. Searching finds every page.
  const matches = $derived(
    matchingSettingsSections(query).filter(
      (section) => query.trim() || ["application", "dictation"].includes(section.group),
    ),
  );
  const tabStop = $derived(
    matches.some((section) => section.id === active) ? active : matches[0]?.id,
  );
  function choose(id: SettingsSectionID) {
    query = "";
    onSelect(id);
    if (workbench.compact.current && workbench.compactPrimaryOpen)
      workbench.closePrimary();
  }
  function searchKey(event: KeyboardEvent) {
    if (event.key === "Escape" && query) {
      event.preventDefault();
      event.stopPropagation();
      query = "";
    } else if (event.key === "Enter" && matches.length) {
      event.preventDefault();
      const id = matches[0].id;
      choose(id);
      if (!workbench.compact.current)
        queueMicrotask(() =>
          navigationRef
            ?.querySelector<HTMLElement>(`[data-settings-section="${id}"]`)
            ?.focus(),
        );
    } else if (event.key === "ArrowDown" && matches.length) {
      event.preventDefault();
      navigationRef
        ?.querySelector<HTMLElement>(
          `[data-settings-section="${matches[0].id}"]`,
        )
        ?.focus();
    }
  }

  // Compact navigation keeps section icons; full width adds labels.
  // The selected row uses the same accent wash as workspace navigation.
  const itemClass = (id: SettingsSectionID) =>
    cn(
      "flex min-h-8 w-full items-center justify-start gap-2 border-l-2 pr-3 pl-2.5 text-left text-[13px] transition-colors",
      query.trim() && "py-1.5",
      "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
      id === active
        ? "border-primary bg-accent-wash-strong font-medium text-foreground"
        : "border-transparent text-secondary-foreground hover:bg-subtle-fill-hover hover:text-foreground active:bg-subtle-fill-pressed",
    );

  function moveSelection(event: KeyboardEvent, current: SettingsSectionID) {
    const keys = [
      "ArrowDown",
      "ArrowRight",
      "ArrowUp",
      "ArrowLeft",
      "Home",
      "End",
    ];
    if (!keys.includes(event.key)) return;

    event.preventDefault();
    const currentIndex = matches.findIndex((section) => section.id === current);
    const nextIndex =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? matches.length - 1
          : (currentIndex +
              (event.key === "ArrowDown" || event.key === "ArrowRight"
                ? 1
                : -1) +
              matches.length) %
            matches.length;
    const next = matches[nextIndex];
    if (!next) return;
    // Moving through the list never leaves Settings; opening does.
    if (sections.includes(next.id)) onSelect(next.id);
    queueMicrotask(() => {
      navigationRef
        ?.querySelector<HTMLElement>(`[data-settings-section="${next.id}"]`)
        ?.focus();
    });
  }
</script>

<SidebarContribution id="settings">
  <nav
    bind:this={navigationRef}
    aria-label="Settings sections"
    class="flex h-full min-h-0 w-full shrink-0 flex-col gap-3 overflow-y-auto overscroll-contain border-r border-hairline bg-layer-fill pb-4"
  >
    <div class="shrink-0">
      <SidebarHeader title="Settings" />
    </div>
    <p id="settings-nav-help" class="sr-only">
      Use the arrow keys to move between settings sections. Press Home or End to
      jump to the first or last section.
    </p>
    <div
      class="relative mx-3 shrink-0"
    >
      <SearchIcon
        class="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        aria-label="Find settings"
        placeholder="Find settings…"
        bind:value={query}
        onkeydown={searchKey}
        class="pl-8 pr-8"
      />
      {#if query}<TooltipButton
          label="Clear settings search"
          class="absolute right-1 top-1/2 -translate-y-1/2"
          onclick={() => (query = "")}><XIcon /></TooltipButton
        >{/if}
    </div>
    {#if !matches.length}<p
        class="px-3.5 text-xs text-muted-foreground"
        role="status"
      >
        No matching settings.
      </p>{/if}
    {#each groups as group (group)}
      {const groupSections = $derived(matches.filter(
        (section) => section.group === group,
      ))}
      {#if groupSections.length}
        <div class="flex shrink-0 flex-col">
          <p
            class="content-kicker px-3 pb-1"
          >
            {GROUP_LABELS[group]}
          </p>
          {#each groupSections as section (section.id)}
            <button
              type="button"
              class={itemClass(section.id)}
              aria-current={section.id === active ? "page" : undefined}
              aria-describedby={section.id === active
                ? "settings-nav-help"
                : undefined}
              tabindex={section.id === tabStop ? 0 : -1}
              data-settings-section={section.id}
              aria-label={`${section.label}. ${section.blurb}${invalidSection === section.id ? " Needs attention." : ""}`}
              title={section.label}
              onclick={() => choose(section.id)}
              onkeydown={(event) => moveSelection(event, section.id)}
            >
              <section.icon class="size-4 shrink-0" />
              <span class="min-w-0"
                ><span class="block truncate">{section.label}</span>
                <!-- Says why a page matched a word its name does not contain. -->
                {#if query.trim()}<span
                    class="block text-xs font-normal text-muted-foreground"
                    >{section.blurb}</span
                  >{/if}</span
              >
              {#if !sections.includes(section.id)}<ArrowUpRightIcon
                  class="ml-auto size-3 text-muted-foreground"
                  aria-hidden="true"
                />{/if}
              {#if invalidSection === section.id}<span
                  class="font-semibold text-destructive"
                  aria-hidden="true">!</span
                >{/if}
            </button>
          {/each}
        </div>
      {/if}
    {/each}
  </nav>
</SidebarContribution>
