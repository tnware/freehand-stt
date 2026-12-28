import type { Component } from "svelte";
import BookOpenIcon from "@lucide/svelte/icons/book-open";
import CpuIcon from "@lucide/svelte/icons/cpu";
import KeyboardIcon from "@lucide/svelte/icons/keyboard";
import MicIcon from "@lucide/svelte/icons/mic";
import PictureInPictureIcon from "@lucide/svelte/icons/picture-in-picture-2";
import FileAudioIcon from "@lucide/svelte/icons/file-audio";
import ServerIcon from "@lucide/svelte/icons/server";
import TextCursorInputIcon from "@lucide/svelte/icons/text-cursor-input";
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
  | "delivery"
  | "vocabulary";

export type SettingsSection = {
  id: SettingsSectionID;
  label: string;
  blurb: string;
  icon: Component;
  group: "application" | "dictation" | "workflows" | "shared";
};

/**
 * The settings navigation. New features add an entry here rather than another
 * card on an ever-growing page, which is the whole point of the two-pane shell.
 */
export const SETTINGS_SECTIONS: SettingsSection[] = [
  {
    id: "general",
    label: "General",
    blurb: "Startup, updates, light or dark mode.",
    icon: SettingsIcon,
    group: "application",
  },
  {
    id: "shortcuts",
    label: "Shortcuts",
    blurb: "Keys that work while any application has focus.",
    icon: KeyboardIcon,
    group: "application",
  },
  {
    id: "audio",
    label: "Microphone",
    blurb: "The microphone, recording limits and silence.",
    icon: MicIcon,
    group: "dictation",
  },
  {
    id: "processing",
    label: "Cleanup",
    blurb: "Fix punctuation and filler words with a language model.",
    icon: WandSparklesIcon,
    group: "dictation",
  },
  {
    id: "vocabulary",
    label: "Vocabulary",
    blurb: "Names and unusual words to listen for.",
    icon: BookOpenIcon,
    group: "dictation",
  },
  {
    id: "delivery",
    label: "Text delivery",
    blurb: "When your words are typed, or copied by you.",
    icon: TextCursorInputIcon,
    group: "dictation",
  },
  {
    id: "overlay",
    label: "Overlay",
    blurb: "The recording indicator shown above other applications.",
    icon: PictureInPictureIcon,
    group: "dictation",
  },
  {
    id: "voice-transcription",
    label: "Voice transcription",
    blurb: "The server or local model, language and live dictation.",
    icon: MicIcon,
    group: "workflows",
  },
  {
    id: "server",
    label: "Audio-file transcription",
    blurb: "The server or local model, language and speaker labels.",
    icon: FileAudioIcon,
    group: "workflows",
  },
  {
    id: "speech",
    label: "Text to speech",
    blurb: "The server or local model and the voice.",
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
    icon: CpuIcon,
    group: "shared",
  },
];

export const GROUP_LABELS: Record<SettingsSection["group"], string> = {
  application: "Application",
  dictation: "Dictation",
  workflows: "Models and languages",
  shared: "Servers and models",
};

/** The order Settings lists its groups in. */
export const SETTINGS_GROUPS = [
  "application",
  "dictation",
  "workflows",
  "shared",
] as const;

export const sectionByID = (id: SettingsSectionID): SettingsSection =>
  SETTINGS_SECTIONS.find((section) => section.id === id) ??
  SETTINGS_SECTIONS[0];

/** Search terms mirror settings people look for, including controls below disclosures. */
export const SETTINGS_KEYWORDS: Record<SettingsSectionID, string> = {
  "local-runtime":
    "local model models runtime offline private privacy windows macos nemo nemotron whisper parakeet llama cpp download install gpu cuda engine runtime realtime live speaker labels disk space",
  "voice-transcription":
    "realtime live words while speaking typing streaming language spoken translate accent context prompt model type profile speech recognition stt dictation",
  server:
    "file upload speaker labels who said diarization language context prompt streaming timeout recording mp3 wav video meeting",
  processing:
    "filler words um punctuation grammar tidy rewrite post processing s1 mini instructions reasoning temperature timeout ai llm format capitals",
  speech:
    "tts read aloud read out loud speak listen narrate model models voice voices preview speed faster slower language style instructions timeout",
  connections:
    "backend provider endpoint url address api key authentication headers server openai groq cloud connection",
  vocabulary:
    "words names phrases terminology hotwords boosting spelling misspelled dictionary custom jargon wrong word",
  shortcuts:
    "hotkey hot key keyboard keys binding hold push to talk toggle cancel record",
  audio:
    "mic input device headset duration time limit too long maximum speech detection vad silence trim padding automatic stop segment split sensitivity",
  overlay:
    "popup pop up bubble indicator floating window live words captions subtitles text while speaking layout position size surface glass glow opacity transparent visualizer motion animation preview hide",
  delivery:
    "typing type paste insert clipboard direct input manual copy live words while speaking output cursor",
  general:
    "startup login boot tray updates version theme appearance colour color mode light dark system mica permissions accessibility",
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
