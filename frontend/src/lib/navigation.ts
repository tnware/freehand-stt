import type { Component } from "svelte";
import BookOpenIcon from "@lucide/svelte/icons/book-open";
import HistoryIcon from "@lucide/svelte/icons/history";
import KeyboardIcon from "@lucide/svelte/icons/keyboard";
import MicIcon from "@lucide/svelte/icons/mic";
import PictureInPictureIcon from "@lucide/svelte/icons/picture-in-picture-2";
import FileAudioIcon from "@lucide/svelte/icons/file-audio";
import ServerIcon from "@lucide/svelte/icons/server";
import SettingsIcon from "@lucide/svelte/icons/settings";
import WandSparklesIcon from "@lucide/svelte/icons/wand-sparkles";
import Volume2Icon from "@lucide/svelte/icons/volume-2";
import { searchScore } from "$lib/utils/commandSearch";

export const SETTINGS_NAVIGATION = Symbol("settings-navigation");

export type SettingsSectionID =
  | "general"
  | "shortcuts"
  | "audio"
  | "overlay"
  | "connections"
  | "voice-transcription"
  | "local-runtime"
  | "server"
  | "processing"
  | "speech"
  | "history"
  | "vocabulary";

export type SettingsSection = {
  id: SettingsSectionID;
  label: string;
  blurb: string;
  icon: Component;
  group: "workflows" | "shared" | "capture" | "application";
};

/**
 * The settings navigation. New features add an entry here rather than another
 * card on an ever-growing page, which is the whole point of the two-pane shell.
 */
export const SETTINGS_SECTIONS: SettingsSection[] = [
  {
    id: "voice-transcription",
    label: "Voice transcription",
    blurb:
      "Choose a microphone transcription provider, model, and supported recording mode.",
    icon: MicIcon,
    group: "workflows",
  },
  {
    id: "server",
    label: "Audio-file transcription",
    blurb: "Choose a server or local model, language, and transcription options.",
    icon: FileAudioIcon,
    group: "workflows",
  },
  {
    id: "processing",
    label: "Cleanup",
    blurb:
      "Optionally clean completed transcripts with a separate language model.",
    icon: WandSparklesIcon,
    group: "workflows",
  },
  {
    id: "speech",
    label: "Text to speech",
    blurb: "Write text to speak, or listen to completed transcripts.",
    icon: Volume2Icon,
    group: "workflows",
  },
  {
    id: "connections",
    label: "Servers",
    blurb: "Speech servers and online providers you have added.",
    icon: ServerIcon,
    group: "shared",
  },
  {
    id: "local-runtime",
    label: "Local models",
    blurb: "Models that run on this computer.",
    icon: ServerIcon,
    group: "shared",
  },
  {
    id: "vocabulary",
    label: "Vocabulary",
    blurb: "Names and terminology, shared across your transcription models.",
    icon: BookOpenIcon,
    group: "capture",
  },
  {
    id: "shortcuts",
    label: "Shortcuts",
    blurb: "Global keys. They work while any application has focus.",
    icon: KeyboardIcon,
    group: "capture",
  },
  {
    id: "audio",
    label: "Microphone",
    blurb: "Capture device and recording limits.",
    icon: MicIcon,
    group: "capture",
  },
  {
    id: "overlay",
    label: "Overlay",
    blurb:
      "Control the passive status indicator shown above other applications.",
    icon: PictureInPictureIcon,
    group: "capture",
  },
  {
    id: "general",
    label: "General",
    blurb: "Startup, transcript delivery and appearance.",
    icon: SettingsIcon,
    group: "application",
  },
  {
    id: "history",
    label: "History",
    blurb: "Optional recent transcripts, kept in memory until you quit.",
    icon: HistoryIcon,
    group: "application",
  },
];

export const GROUP_LABELS: Record<SettingsSection["group"], string> = {
  capture: "Dictation",
  workflows: "Workflows",
  shared: "Servers and models",
  application: "Application",
};

export const SETTINGS_GROUPS = [
  "workflows",
  "shared",
  "capture",
  "application",
] as const;

export const sectionsInGroup = (
  group: SettingsSection["group"],
): SettingsSection[] =>
  SETTINGS_SECTIONS.filter((section) => section.group === group);

export const sectionByID = (id: SettingsSectionID): SettingsSection =>
  SETTINGS_SECTIONS.find((section) => section.id === id) ??
  SETTINGS_SECTIONS[0];

/** Search terms mirror settings people look for, including controls below disclosures. */
export const SETTINGS_KEYWORDS: Record<SettingsSectionID, string> = {
  "local-runtime":
    "local model models runtime offline private windows macos nemo nemotron whisper parakeet llama cpp download install gpu cuda engine runtime realtime live speaker labels",
  "voice-transcription": "realtime live words while speaking typing streaming language context prompt model profile",
  server: "file upload speaker labels language context prompt streaming timeout",
  processing:
    "filler words um punctuation grammar tidy rewrite post processing s1 mini instructions reasoning temperature timeout",
  speech:
    "tts model models voice preview speed language style instructions timeout",
  connections:
    "backend provider endpoint url api key authentication headers server",
  vocabulary: "names phrases terminology hotwords boosting",
  shortcuts: "hotkey keyboard hold push to talk toggle cancel record",
  audio:
    "audio input device duration speech detection vad silence trim padding automatic stop segment split sensitivity",
  overlay:
    "live words captions text while speaking layout position size surface glass glow opacity visualizer motion animation preview",
  general:
    "startup login tray updates theme appearance colour color mode light dark system mica clipboard paste insert direct input manual copy live words typing while speaking delivery",
  history: "retention recent transcripts clear delete memory",
};

export function matchingSettingsSections(query: string): SettingsSection[] {
  return SETTINGS_SECTIONS.filter(
    (section) =>
      !query.trim() ||
      searchScore(
        {
          label: section.label,
          keywords: SETTINGS_KEYWORDS[section.id],
          description: section.blurb,
        },
        query,
      ) > 0,
  );
}
