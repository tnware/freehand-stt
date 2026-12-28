<script lang="ts">
  import { getContext } from "svelte";
  import { SETTINGS_NAVIGATION, type SettingsSectionID } from "$lib/navigation";
  import type { SettingsEditor } from "$lib/stores/editor.svelte";
  import { Input } from "$lib/components/ui/input";
  import Disclosure from "$lib/components/common/Disclosure.svelte";
  import { Service as SettingsService } from "$bindings/settings";
  import type {
    VocabularyPreview,
    VocabularyPreviewRequest,
  } from "$bindings/config";
  import type { Settings } from "$lib/state";
  import ProviderIcon from "$lib/components/ProviderIcon.svelte";
  import { Textarea } from "$lib/components/ui/textarea";
  import { Switch } from "$lib/components/ui/switch";
  import SettingsCard from "$lib/components/settings/SettingsCard.svelte";
  import SettingRow from "../SettingRow.svelte";
  import SettingsDisclosure from "../SettingsDisclosure.svelte";
  import { Button } from "$lib/components/ui/button";
  import { cn } from "$lib/utils";
  import { lengthNote } from "$lib/utils/settingsValidation";

  let { editor }: { editor: SettingsEditor } = $props();
  const settings = $derived(editor.draft!);
  const openPage = getContext<(id: SettingsSectionID) => void>(
    SETTINGS_NAVIGATION,
  );
  const onChange = (patch: Partial<Settings["vocabulary"]>) =>
    Object.assign(settings.vocabulary, patch);
  let preview = $state<VocabularyPreview | null>(null);
  let error = $state("");
  let checking = $state(true);
  let retry = $state(0);
  let input = $state<HTMLTextAreaElement | null>(null);
  function selectLine(line: number) {
    if (!input) return;
    const lines = input.value.split("\n");
    const start = lines
      .slice(0, line - 1)
      .reduce((sum, value) => sum + value.length + 1, 0);
    input.focus();
    input.setSelectionRange(start, start + (lines[line - 1]?.length ?? 0));
    const lineHeight =
      Number.parseFloat(getComputedStyle(input).lineHeight) || 20;
    input.scrollTop = Math.max(0, (line - 2) * lineHeight);
  }
  const bytes = $derived(
    new TextEncoder().encode(settings.vocabulary.terms).length,
  );
  const request = $derived<VocabularyPreviewRequest>({
    vocabulary: { ...settings.vocabulary },
    voice: {
      backend: settings.voiceTranscription.compatibilityProfile,
      modelProfile: settings.voiceTranscription.modelProfile,
      realtime: settings.voiceTranscription.realtime,
      context: settings.voiceTranscription.transcriptionOptions.prompt,
    },
    files: {
      backend: settings.compatibilityProfile,
      modelProfile: settings.modelProfile,
      realtime: false,
      context: settings.transcriptionOptions.prompt,
    },
  });
  $effect(() => {
    const value = request;
    retry;
    let stale = false;
    checking = true;
    error = "";
    const timer = setTimeout(() => {
      void SettingsService.PreviewVocabulary(value)
        .then((result) => {
          if (!stale) {
            preview = result;
            checking = false;
          }
        })
        .catch(() => {
          if (!stale) {
            preview = null;
            error = "Could not check which models can use this list.";
            checking = false;
          }
        });
    }, 150);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  });
  const lineProblems = $derived(
    preview?.issues?.some((issue) => issue.voiceProblem || issue.filesProblem),
  );
  /** A first list is meant to be used; the switches below show and change it. */
  function changeTerms(terms: string) {
    const { voice, files, terms: before } = settings.vocabulary;
    onChange(
      !before.trim() && terms.trim() && !voice && !files
        ? { terms, voice: true, files: true }
        : { terms },
    );
  }
  const uses = $derived([
    {
      key: "voice" as const,
      label: "Voice",
      page: "voice-transcription" as const,
      backend: settings.voiceTranscription.compatibilityProfile,
      model: settings.voiceTranscription.model,
      support: preview?.voice,
    },
    {
      key: "files" as const,
      label: "Audio files",
      page: "server" as const,
      backend: settings.compatibilityProfile,
      model: settings.model,
      support: preview?.files,
    },
  ]);
  /** The list itself is too long, which only shortening it fixes. */
  const tooMuch = (use: (typeof uses)[number]) =>
    !!use.support?.mode && !!use.support.problem;
  const cannot = (use: (typeof uses)[number]) =>
    !!use.support && !use.support.mode;
</script>

<div class="settings-stack">
  <div class="space-y-2">
    <label for="vocabulary-terms" class="form-label">Names and phrases</label>
    <p id="vocabulary-help" class="form-help max-w-none">
      One per line, such as a surname, a product or San Luis Obispo. The model
      listens for them; it does not replace anything you said.
    </p>
    <Textarea
      bind:ref={input}
      class="field-sizing-fixed h-52 min-h-24 resize-y"
      id="vocabulary-terms"
      bind:value={
        () => settings.vocabulary.terms, changeTerms
      }
      rows={7}
      maxlength={16384}
      aria-describedby="vocabulary-help vocabulary-size"
      aria-invalid={bytes > 16384}
    />
    <div
      class="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground"
    >
      <span role="status">
        {#if preview && bytes <= 16384}{preview.phraseCount} {preview.phraseCount ===
          1
            ? "phrase"
            : "phrases"}
        {/if}
      </span>
      <span
        id="vocabulary-size"
        role={bytes > 16384 ? "alert" : undefined}
        class={cn("tabular-nums", bytes > 16384 && "text-destructive")}
        >{lengthNote(bytes, 16384)}</span
      >
    </div>
    {#if error}
      <div class="flex items-center justify-between gap-3 text-xs">
        <p role="alert" class="text-warning">{error}</p>
        <Button
          variant="outline"
          size="sm"
          disabled={checking}
          onclick={() => retry++}>Try again</Button
        >
      </div>
    {/if}
    {#if preview?.issues?.length}
      <Disclosure
        title={checking
          ? "Checking line feedback…"
          : `${preview.issues.length} ${preview.issues.length === 1 ? "line" : "lines"} to review${preview.duplicateCount ? ` · ${preview.duplicateCount} ${preview.duplicateCount === 1 ? "duplicate" : "duplicates"}` : ""}`}
        tone={!checking && lineProblems ? "warning" : "default"}
        open={!!lineProblems}
        label="Vocabulary line feedback"
        busy={checking}
        compact
        class="border-t border-hairline"
      >
        <div class="border-t border-hairline">
          <p class="px-3 py-2 text-xs leading-relaxed text-muted-foreground">
            Select a line to edit it. Duplicates are sent once; your list stays
            unchanged.
          </p>
          <ul
            class="max-h-48 divide-y divide-hairline overflow-y-auto overscroll-contain"
          >
            {#each preview.issues as issue (issue.line)}
              <li class="px-3 py-2 text-xs leading-relaxed">
                <button
                  type="button"
                  class="rounded-sm font-medium text-primary underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  disabled={checking}
                  onclick={() => selectLine(issue.line)}
                  >Line {issue.line}</button
                >
                {#if issue.duplicateOf}<span class="ml-2 text-muted-foreground"
                    >Duplicate of line {issue.duplicateOf}</span
                  >{/if}
                {#if issue.voiceProblem}<p class="mt-1 text-warning">
                    Voice{settings.vocabulary.voice ? "" : " (off)"}: {issue.voiceProblem}
                  </p>{/if}
                {#if issue.filesProblem}<p class="mt-1 text-warning">
                    Audio file{settings.vocabulary.files ? "" : " (off)"}: {issue.filesProblem}
                  </p>{/if}
              </li>
            {/each}
          </ul>
        </div>
      </Disclosure>
    {/if}
  </div>

  <SettingsCard title="Listen for these words in">
    {#each uses as use (use.key)}
      <div class="flex items-center gap-3 py-2.5">
        <ProviderIcon profile={use.backend} />
        <div class="min-w-0 flex-1">
          <label for={`vocabulary-${use.key}`} class="form-label"
            >{use.label}</label
          >
          <p
            id={`vocabulary-${use.key}-state`}
            class={cn(
              "mt-0.5 text-xs [overflow-wrap:anywhere]",
              settings.vocabulary[use.key] && (cannot(use) || tooMuch(use))
                ? "text-warning"
                : "text-muted-foreground",
            )}
            role="status"
          >
            {#if !use.support}{error ? "" : "Checking…"}
            {:else if cannot(use)}{use.model
                ? "The chosen model cannot use a word list, so these words are ignored."
                : "Choose a model first."}
            {:else if tooMuch(use)}{use.support.problem}
              {#if settings.vocabulary[use.key]}{use.key === "voice"
                  ? "Dictation will not start until then."
                  : "Audio files will not be transcribed until then."}{/if}
            {:else}{use.model || "The server’s own model"}{/if}
          </p>
        </div>
        {#if cannot(use)}<Button
            variant="outline"
            size="xs"
            onclick={() => openPage(use.page)}
            >{use.model ? "Change model type" : "Choose a model"}</Button
          >{/if}
        <Switch
          id={`vocabulary-${use.key}`}
          aria-describedby={`vocabulary-${use.key}-state`}
          checked={settings.vocabulary[use.key]}
          onCheckedChange={(value) => onChange({ [use.key]: value })}
        />
      </div>
    {/each}
  </SettingsCard>
</div>

{#if preview?.voice.mode === "speech-contexts" || preview?.files.mode === "speech-contexts"}
  <SettingsDisclosure
    title="Vocabulary tuning"
    description="Recognition strength for Nemotron"
  >
    <SettingRow
      title="Vocabulary strength"
      description="Shared by Voice and audio files using Nemotron. Start at 1. Higher values can add these phrases where nobody said them. The server may cap this value."
    >
      {#snippet control()}<Input
          aria-label="Vocabulary strength"
          type="number"
          min="0"
          max="5"
          step="0.5"
          bind:value={
            () => settings.vocabulary.boost,
            (boost) => onChange({ boost: boost ?? 0 })
          }
          class="w-20"
        />{/snippet}
    </SettingRow>
    <p class="py-3 text-xs leading-5 text-muted-foreground">
      Nemotron takes up to 32 short phrases, 128 letters each and about 2,000 in
      all. Other models use their own format.
    </p>
  </SettingsDisclosure>
{/if}
