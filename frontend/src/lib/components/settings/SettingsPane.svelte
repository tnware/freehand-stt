<script lang="ts">
  import { onMount, tick } from "svelte";
  import { Events } from "@wailsio/runtime";
  import * as OverlayService from "$bindings/overlay/service";
  import type { ShortcutCaptureProgress } from "$bindings/input";
  import type { Session } from "$lib/stores/session.svelte";
  import {
    acceptConnectionClose,
    type ConnectionManagerRequest,
    type ShellNavigation,
  } from "$lib/shell-navigation.svelte";
  import { Purpose } from "$bindings/savedconnection";
  import SettingsScreen from "$lib/components/settings/SettingsScreen.svelte";
  import ServersPage from "./ServersPage.svelte";
  import PendingChangesDialog from "$lib/components/settings/PendingChangesDialog.svelte";
  import { shortcutCapture } from "$lib/stores/shortcutCapture.svelte";
  import type { SettingsSectionID } from "$lib/navigation";

  let {
    session,
    navigation,
    onReturn,
    onOpenRuntimes = onReturn,
    inspector = false,
    sections,
    workbenchPage = false,
    onNavigateExternal,
    onConnectionNavigate,
    onRevealSection,
  }: {
    session: Session;
    navigation: ShellNavigation;
    onReturn: () => void;
    onOpenRuntimes?: () => void;
    inspector?: boolean;
    sections?: SettingsSectionID[];
    workbenchPage?: boolean;
    onNavigateExternal?: (section: SettingsSectionID) => void;
    onConnectionNavigate?: (request: ConnectionManagerRequest) => void;
    onRevealSection?: (section: SettingsSectionID) => void;
  } = $props();
  let manager = $state<ServersPage>();
  let screen = $state<SettingsScreen>();
  let pending = $state<(() => void) | null>(null);
  let overlayPreviewing = $state(false);
  let revision = 0;
  let alive = true;
  let afterConnection = $state<(() => void) | null>(null);
  $effect(() => {
    const settings = session.editor.draft;
    if (!overlayPreviewing || !settings) return;
    const current = ++revision;
    void OverlayService.StartPreview({
      preferences: {
        layout: settings.overlayLayout,
        anchor: settings.overlayAnchor,
        visibility: settings.overlayVisibility,
        motion: settings.overlayMotion,
        surface: settings.overlaySurface,
        visualizer: settings.overlayVisualizer,
        sizePercent: settings.overlaySizePercent,
        opacityPercent: settings.overlayOpacityPercent,
        edgeOffset: settings.overlayTopOffset,
        glowPercent: settings.overlayGlowPercent,
      },
      toggleShortcut: settings.toggleShortcut,
      holdShortcut: settings.holdShortcut,
      words:
        settings.voiceTranscription.realtime &&
        settings.voiceTranscription.captions,
    }).catch((cause) => {
      if (current !== revision) return;
      overlayPreviewing = false;
      session.messages.fail(cause);
    });
  });
  function stopOverlayPreview() {
    revision++;
    if (overlayPreviewing)
      void OverlayService.StopPreview().catch((cause) =>
        session.messages.fail(cause),
      );
    overlayPreviewing = false;
  }
  function teardown() {
    stopOverlayPreview();
    session.editor.cancelConnectionEdit();
    // Invalidate the old capture immediately. A late cancellation reply must
    // not reset a new capture started after navigating back to Shortcuts.
    const cancelling = shortcutCapture.cancel();
    shortcutCapture.reset();
    void cancelling.catch((cause) => {
      if (alive) session.messages.fail(cause);
    });
  }
  function guard(action: () => void) {
    if (!alive || pending || afterConnection || session.editor.saving) return;
    if (manager)
      acceptConnectionClose(session.editor, () => {
        afterConnection = action;
        manager?.requestClose();
      });
    else if (session.editor.runtimeDirty) void saveThen(action);
    else action();
  }
  /** Leaving asks only about edits that cannot be saved. */
  async function saveThen(action: () => void) {
    const saved = await session.editor.save();
    if (!alive) return;
    if (!saved) {
      pending = action;
      return;
    }
    pending = null;
    action();
  }
  export function requestClose(action = onReturn) {
    guard(action);
  }
  export async function revealValidationIssue() {
    if (alive) await screen?.revealValidationIssue();
  }
  export function openConnection(request: ConnectionManagerRequest) {
    guard(() => {
      teardown();
      if (onConnectionNavigate) {
        onConnectionNavigate(request);
        return;
      }
      navigation.connection = null;
      navigation.openConnection(request);
    });
  }
  export function selectSection(section: SettingsSectionID) {
    if (sections && !sections.includes(section) && onNavigateExternal)
      guard(() => onNavigateExternal(section));
    else if (section === "local-runtime") requestClose(onOpenRuntimes);
    else if (pending || afterConnection || session.editor.saving) return;
    // Already there, with nothing to return from.
    else if (section === "connections" && manager && !navigation.connection)
      return;
    else if (manager)
      guard(() => {
        navigation.connection = null;
        navigation.openSettings(section);
      });
    else if (section === "connections")
      guard(() => {
        teardown();
        navigation.openSettings(section);
      });
    else {
      stopOverlayPreview();
      navigation.active = section;
    }
  }
  async function keepEditing() {
    pending = null;
    await tick();
    await revealValidationIssue();
  }
  function discard() {
    const action = pending;
    pending = null;
    session.editor.discardSettingsDraft();
    action?.();
  }
  function returned(purpose?: Purpose) {
    if (!alive) return;
    const next = afterConnection;
    afterConnection = null;
    navigation.returnFromConnection(purpose);
    if (next) next();
    else if (onNavigateExternal) onNavigateExternal(navigation.active);
  }
  onMount(() => {
    const off = Events.On(
      "shortcut:capture-progress",
      (event: { data: ShortcutCaptureProgress }) =>
        shortcutCapture.applyProgress(event.data),
    );
    return () => {
      alive = false;
      pending = null;
      afterConnection = null;
      off();
      teardown();
    };
  });
</script>

<div
  data-pane={workbenchPage
    ? "connections"
    : inspector
      ? "configuration"
      : "settings"}
  class="flex min-h-0 min-w-0 flex-1 overflow-hidden"
>
  {#if navigation.active === "connections"}
    {#key navigation.connection}
      <ServersPage
        bind:this={manager}
        {session}
        onCancelClose={() => (afterConnection = null)}
        initialRequest={navigation.connection ?? {
          id: "",
          purpose: Purpose.$zero,
          create: false,
        }}
        onReturn={(purpose) => {
          if (!alive) return;
          if (!navigation.connection && !afterConnection && !purpose)
            onReturn();
          else returned(purpose);
        }}
      />
    {/key}
  {:else}
    <SettingsScreen
      bind:this={screen}
      {session}
      bind:active={navigation.active}
      {inspector}
      {sections}
      {onRevealSection}
      onClose={() => requestClose()}
      onNavigate={selectSection}
      onOpenConnection={openConnection}
      {overlayPreviewing}
      onStartOverlayPreview={() => (overlayPreviewing = true)}
      onStopOverlayPreview={stopOverlayPreview}
    />
  {/if}
</div>
<PendingChangesDialog
  open={pending !== null}
  busy={session.editor.savingDraft}
  title="This change could not be saved"
  description="You can fix it, or leave without it."
  error={session.editor.validationIssue?.message ?? session.messages.error}
  discardLabel="Leave without it"
  saveLabel="Try again"
  onKeepEditing={() => void keepEditing()}
  onDiscard={discard}
  onSave={session.editor.validationIssue
    ? undefined
    : () => pending && void saveThen(pending)}
/>
