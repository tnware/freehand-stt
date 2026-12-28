<script lang="ts">
  import { setContext, tick, untrack } from "svelte";
  import { Purpose } from "$bindings/savedconnection";
  import { Button } from "$lib/components/ui/button";
  import { Skeleton } from "$lib/components/ui/skeleton";
  import PaneHeader from "$lib/components/home/PaneHeader.svelte";
  import LocalSetup from "$lib/components/runtimes/LocalSetup.svelte";
  import RunsOn from "$lib/components/settings/RunsOn.svelte";
  import ServerSetupCard from "$lib/components/settings/ServerSetupCard.svelte";
  import SettingsNav from "$lib/components/settings/SettingsNav.svelte";
  import AudioSection from "$lib/components/settings/sections/AudioSection.svelte";
  import GeneralSection from "$lib/components/settings/sections/GeneralSection.svelte";
  import DeliverySection from "$lib/components/settings/sections/DeliverySection.svelte";
  import OverlaySection from "$lib/components/settings/sections/OverlaySection.svelte";
  import ProcessingSection from "$lib/components/settings/sections/ProcessingSection.svelte";
  import ServerSection from "$lib/components/settings/sections/ServerSection.svelte";
  import ShortcutsSection from "$lib/components/settings/sections/ShortcutsSection.svelte";
  import SpeechSection from "$lib/components/settings/sections/SpeechSection.svelte";
  import VocabularySection from "$lib/components/settings/sections/VocabularySection.svelte";
  import VoiceSection from "$lib/components/settings/sections/VoiceSection.svelte";
  import { SETTINGS_NAVIGATION, sectionByID } from "$lib/navigation";
  import type { SettingsSectionID } from "$lib/navigation";
  import type { ConnectionManagerRequest } from "$lib/shell-navigation.svelte";
  import type { Session } from "$lib/stores/session.svelte";
  import { Autosave, isTyped } from "$lib/stores/autosave";
  import { shortcutCapture } from "$lib/stores/shortcutCapture.svelte";
  import { State } from "$lib/state";
  import { connectionCanServe } from "$lib/utils/connectionSetup";
  import { connectionWorkflows } from "$lib/utils/connectionChoices";
  import { cleanupDelaysTyping } from "$lib/utils/liveDictation";
  import { localSetupOptions } from "$lib/utils/localSetupPlan";
  import { modelMissing } from "$lib/utils/modelSettings";
  import {
    SETTINGS_VALIDATION,
    type SettingsValidationContext,
  } from "$lib/utils/settingsValidation";

  let {
    session,
    active = $bindable(),
    inspector = false,
    sections,
    onRevealSection,
    onClose,
    onNavigate,
    onOpenConnection,
    overlayPreviewing,
    onStartOverlayPreview,
    onStopOverlayPreview,
  }: {
    session: Session;
    active: SettingsSectionID;
    /** Beside a workflow's own list of pages, which replaces the settings list. */
    inspector?: boolean;
    sections?: SettingsSectionID[];
    /** Shows a page outside this one that holds a value to correct. */
    onRevealSection?: (section: SettingsSectionID) => void;
    onClose: () => void;
    onNavigate: (section: SettingsSectionID) => void;
    onOpenConnection: (request: ConnectionManagerRequest) => void;
    overlayPreviewing: boolean;
    onStartOverlayPreview: () => void;
    onStopOverlayPreview: () => void;
  } = $props();

  const editor = $derived(session.editor);
  function sectionLabel(id: SettingsSectionID) {
    if (!inspector) return sectionByID(id).label;
    // Match the names the workflow list gives these pages.
    return (
      {
        "voice-transcription": "Transcription",
        server: "Transcription",
        speech: "Voice",
      } as Partial<Record<SettingsSectionID, string>>
    )[id] ?? sectionByID(id).label;
  }
  const section = $derived(sectionByID(active));
  const sectionTitle = $derived(sectionLabel(active));
  const purpose = $derived(
    connectionWorkflows.find((workflow) => workflow.section === active)?.id ??
      null,
  );
  // A selected server without a model cannot run anything, so the page says so
  // instead of reporting that everything is saved.
  const needsModel = $derived(
    !!purpose && !!editor.draft && modelMissing(editor.draft, purpose),
  );
  $effect(() => {
    if (purpose) void editor.checks.ensure(purpose);
  });

  // Settings apply as they are changed; leaving is all there is to do here.
  const autosave = new Autosave(
    untrack(() => session.editor),
    () => shortcutCapture.capturing,
  );
  $effect(() => {
    void editor.draftKey;
    if (!shortcutCapture.capturing) autosave.changed();
  });
  $effect(() => () => autosave.dispose());
  $effect(() => {
    if (!editor.runtimeDirty && !shortcutCapture.capturing)
      untrack(() => shortcutCapture.markSaved());
  });

  let fieldsWithIssue = $state(0);
  // Said once: next to the field when the field is on this page.
  const issueAtField = $derived(
    fieldsWithIssue > 0 && active === editor.validationIssue?.section,
  );
  setContext<SettingsValidationContext>(SETTINGS_VALIDATION, {
    get issue() {
      return editor.validationIssue;
    },
    clear: () => {
      editor.validationIssue = null;
    },
    showAtField: () => {
      fieldsWithIssue += 1;
      return () => (fieldsWithIssue -= 1);
    },
  });
  setContext(SETTINGS_NAVIGATION, (id: SettingsSectionID) => onNavigate(id));

  export async function revealValidationIssue() {
    const issue = editor.validationIssue;
    if (!issue || editor.connectionDraft) return;
    if (sections && !sections.includes(issue.section)) {
      onRevealSection?.(issue.section);
      await tick();
      if (editor.connectionDraft) return;
    }
    active = issue.section;
    await tick();
    // Voice validation currently identifies the workflow, rather than an individual option.
    if (issue.field === "voice-transcription") {
      for (const details of contentPane?.querySelectorAll("details") ?? [])
        details.open = true;
    }
    const control = issue.control
      ? contentPane?.querySelector<HTMLElement>(`#${CSS.escape(issue.control)}`)
      : null;
    for (
      let parent = control?.parentElement;
      parent;
      parent = parent.parentElement
    ) {
      if (parent instanceof HTMLDetailsElement) parent.open = true;
    }
    const target = control?.matches(
      "input, button, textarea, select, [tabindex]",
    )
      ? control
      : (control?.querySelector<HTMLElement>(
          "input, button, textarea, select, [tabindex]",
        ) ??
        [
          ...(control?.parentElement?.querySelectorAll<HTMLElement>("button") ??
            []),
        ].at(-1));
    const focus =
      target && !target.matches(":disabled, [aria-disabled=true]")
        ? target
        : contentPane?.querySelector<HTMLElement>("#settings-page-heading");
    focus?.focus({ preventScroll: true });
    focus?.scrollIntoView({ block: "nearest", behavior: "instant" });
  }

  let contentPane = $state<HTMLDivElement | null>(null);
  let headingHeight = $state(0);
  $effect(() => {
    if (active)
      contentPane?.scrollTo({ top: 0, left: 0, behavior: "instant" });
  });
</script>

<div class="flex min-h-0 min-w-0 flex-1 overflow-hidden">
  {#if !inspector && sections}<SettingsNav
      {active}
      {sections}
      onSelect={onNavigate}
      invalidSection={editor.validationIssue?.section}
    />{/if}

  <div class="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
    <div
      bind:this={contentPane}
      style:scroll-padding-top={`${headingHeight + 16}px`}
      class="min-h-0 flex-1 overflow-y-auto overscroll-contain pl-5 pr-2.5 pb-6 [scrollbar-gutter:stable]"
    >
      <section
        aria-labelledby="settings-section-title"
        class="settings-page @container"
      >
        <PaneHeader
          title={sectionTitle}
          icon={section.icon}
          headingID="settings-page-heading"
          focusable
          bind:height={headingHeight}
          class="sticky top-0 z-10 -ml-5 -mr-2.5 bg-background"
        />
        {#if inspector && (active === "processing" || active === "vocabulary")}
          <p class="form-help max-w-none pt-2 pb-1">
            Changes apply to Voice and audio files.
          </p>
        {/if}
        <h2
          id="settings-section-title"
          class="sr-only"
          aria-live="polite"
          aria-atomic="true"
        >
          {`${sectionTitle} settings`}
        </h2>
        {#if editor.validationIssue}
          <div
            class={issueAtField
              ? "sr-only"
              : "flex flex-wrap items-center gap-2 border-l-2 border-destructive pl-3 text-[13px]"}
          >
            <p
              id="settings-validation-message"
              role="alert"
              class="text-destructive"
            >
              {sectionByID(editor.validationIssue.section).label}: {editor
                .validationIssue.message}
            </p>
            {#if active !== editor.validationIssue.section}
              <Button variant="link" size="sm" onclick={revealValidationIssue}>
                Show it
              </Button>
            {/if}
          </div>
        {/if}

        <fieldset
          class="settings-stack m-0 border-0 p-0"
          aria-label="Settings fields"
          disabled={editor.saving}
          oninput={({ target }) => {
            if (isTyped(target))
              autosave.typing(() => document.activeElement === target);
          }}
          onchange={() => autosave.committed()}
          onfocusout={() => autosave.committed()}
        >
          {#if editor.draft && editor.applied}
            {#if active === "processing" && cleanupDelaysTyping(editor.draft)}
              <p class="form-note">
                {editor.draft.postProcessing.enabled
                  ? "Cleanup is on, so text is typed when you stop, not as you speak."
                  : "You have words typed as you speak. With cleanup on, text is typed when you stop instead."}
                It needs the whole text first. You still see your words while
                you talk.
              </p>
            {/if}
            {#if purpose}{@render runsOn(purpose)}{/if}
            {#if purpose && editor.applied.savedConnections.selected?.[purpose]}
              {#if active === "voice-transcription"}
                <VoiceSection
                  {editor}
                  runtime={session.runtime}
                  onManageRuntime={() => onNavigate("local-runtime")}
                  onOpenDelivery={() => onNavigate("delivery")}
                  onOpenOverlay={() => onNavigate("overlay")}
                  disabled={editor.saving}
                />
              {:else if active === "server"}
                <ServerSection
                  {editor}
                  runtime={session.runtime}
                  onManageRuntime={() => onNavigate("local-runtime")}
                  disabled={editor.saving}
                />
              {:else if active === "processing"}
                <ProcessingSection
                  {editor}
                  runtime={session.runtime}
                  onManageRuntime={() => onNavigate("local-runtime")}
                  disabled={editor.saving}
                />
              {:else if active === "speech"}
                <SpeechSection
                  {session}
                  onManageRuntime={() => onNavigate("local-runtime")}
                  disabled={editor.saving}
                />
              {/if}
            {:else if active === "vocabulary"}
              <VocabularySection {editor} />
            {:else if active === "general"}
              <GeneralSection bind:settings={editor.draft} />
            {:else if active === "delivery"}
              <DeliverySection bind:settings={editor.draft} />
            {:else if active === "shortcuts"}
              <ShortcutsSection
                {editor}
                status={session.dictation.status}
                busy={session.busy}
                capture={shortcutCapture}
              />
            {:else if active === "audio"}
              <AudioSection {editor} />
            {:else if active === "overlay"}
              <OverlaySection
                bind:settings={editor.draft}
                previewing={overlayPreviewing}
                canPreview={session.dictation.status.state === State.Idle ||
                  session.dictation.status.state === State.Failed}
                onStartPreview={onStartOverlayPreview}
                onStopPreview={onStopOverlayPreview}
              />
            {/if}
          {:else}
            <Skeleton class="h-9 w-full" />
            <Skeleton class="h-9 w-full" />
            <Skeleton class="h-24 w-full" />
          {/if}
        </fieldset>
      </section>
    </div>

    <div
      class="flex min-h-11 shrink-0 flex-wrap items-center justify-end gap-2 border-t border-hairline px-5 py-2"
    >
      {#if editor.draft}
        <span
          class="mr-auto flex items-center gap-2 text-xs text-muted-foreground"
          aria-live="polite"
          aria-atomic="true"
        >
          <span
            class="save-dot"
            data-state={editor.saveFailed
              ? "failed"
              : editor.runtimeDirty || needsModel
                ? "pending"
                : undefined}
            aria-hidden="true"
          ></span>
          <span>
            {editor.saveFailed
              ? "This change is not saved"
              : needsModel
                ? "Choose a model to finish setting this up"
                : editor.savingDraft || editor.saving
                  ? "Saving…"
                  : editor.runtimeDirty
                    ? "Saves when you leave the field"
                    : "Changes are saved as you make them"}
          </span>
        </span>
        {#if editor.saveFailed}
          <Button variant="ghost" onclick={() => editor.discardSettingsDraft()}
            >Undo it</Button
          >
          <!-- A value that is not allowed stays that way until it is changed. -->
          {#if !editor.validationIssue}<Button
              variant="outline"
              disabled={editor.savingDraft}
              onclick={() => void editor.save()}>Try again</Button
            >{/if}
        {/if}
      {/if}
      <Button variant="outline" disabled={editor.saving} onclick={onClose}
        >Done</Button
      >
    </div>
  </div>
</div>

{#snippet runsOn(purpose: Purpose)}
  {const settings = $derived(editor.applied!)}
  {const unset = $derived(!settings.savedConnections.selected?.[purpose])}
  {const servers = $derived(
    settings.savedConnections.entries?.some(
      (entry) =>
        !entry.builtIn &&
        (entry.uses?.includes(purpose) ||
          // Saved for another workflow, and able to do this one too.
          connectionCanServe(settings, entry, purpose)),
    ),
  )}
  {const task = $derived(
    purpose === Purpose.Cleanup
      ? "cleanup"
      : purpose === Purpose.Speech
        ? "speech"
        : purpose === Purpose.Transcription
          ? "file"
          : "voice",
  )}
  <!-- Not every computer can run a model for every task. -->
  {const canRunHere = $derived(
    session.localSetup.phase !== "idle" ||
      localSetupOptions(session.runtime.providers, task).length > 0,
  )}
  {#if unset}
    <!-- Finishing also turns the feature on: that is why it was chosen. -->
    <div class="space-y-2.5 pb-3">
      {#if canRunHere}<h3 class="content-section-title">
          Run {task === "cleanup"
            ? "cleanup"
            : task === "speech"
              ? "text to speech"
              : "transcription"} on this computer
        </h3>
        <LocalSetup
          {session}
          {task}
          disabled={editor.saving}
          label="Local setup"
        />{/if}
      <h3 class={["content-section-title", canRunHere && "pt-4"]}>
        {canRunHere ? "Or use a server" : "Use a server"}
      </h3>
      {#if !servers}{#key purpose}<ServerSetupCard
            {session}
            {purpose}
            disabled={editor.saving}
          />{/key}{/if}
    </div>
  {/if}
  {#if !unset || servers}
    <RunsOn
      {editor}
      instances={session.runtime.instances}
      {purpose}
      disabled={editor.saving}
      onOpenServers={onOpenConnection}
    />
  {/if}
{/snippet}

<style>
  .settings-page {
    display: flex;
    width: 100%;
    max-width: var(--settings-measure, 52rem);
    flex-direction: column;
    gap: 12px;
  }
  .save-dot {
    width: 6px;
    height: 6px;
    flex-shrink: 0;
    border-radius: 999px;
    background: var(--success);
  }
  .save-dot[data-state="pending"] {
    background: var(--warning);
  }
  .save-dot[data-state="failed"] {
    background: var(--destructive);
  }
</style>
