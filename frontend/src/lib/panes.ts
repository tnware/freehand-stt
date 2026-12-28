import type { Component } from "svelte";
import FileAudioIcon from "@lucide/svelte/icons/file-audio";
import MicIcon from "@lucide/svelte/icons/mic";
import CpuIcon from "@lucide/svelte/icons/cpu";
import HistoryIcon from "@lucide/svelte/icons/history";
import SlidersIcon from "@lucide/svelte/icons/sliders-horizontal";
import Volume2Icon from "@lucide/svelte/icons/volume-2";
import ServerIcon from "@lucide/svelte/icons/server";

/**
 * The main window is a set of places reached from one activity rail, rather
 * than a task workspace with a separate configuration window beside it. A
 * workflow pane owns a signal chain; an auxiliary pane owns an inventory.
 */
export const WORKFLOW_PANES = ["voice", "file", "tts"] as const;
export type WorkflowPane = (typeof WORKFLOW_PANES)[number];

const AUXILIARY_PANES = [
  "connections",
  "runtimes",
  "history",
  "settings",
] as const;
export type AuxiliaryPane = (typeof AUXILIARY_PANES)[number];

export type PaneID = WorkflowPane | AuxiliaryPane;

export function isWorkflowPane(value: string): value is WorkflowPane {
  return (WORKFLOW_PANES as readonly string[]).includes(value);
}

export type Pane = {
  id: PaneID;
  /** The accessible name and the tooltip. */
  label: string;
  /** Visible under the rail icon. */
  short: string;
  /** Other words people search for. */
  keywords?: string;
  icon: Component;
  /** Workflow panes sit at the top of the rail; configuration sits at the foot. */
  place: "top" | "foot";
};

export const PANES: Pane[] = [
  {
    id: "voice",
    label: "Voice transcription",
    short: "Voice",
    icon: MicIcon,
    place: "top",
  },
  {
    id: "file",
    label: "Audio file",
    short: "File",
    icon: FileAudioIcon,
    place: "top",
  },
  {
    id: "tts",
    label: "Text to speech",
    short: "Speech",
    icon: Volume2Icon,
    place: "top",
  },
  {
    id: "connections",
    label: "Servers",
    short: "Servers",
    icon: ServerIcon,
    place: "top",
  },
  {
    id: "runtimes",
    label: "Local models",
    short: "Models",
    icon: CpuIcon,
    place: "top",
  },
  {
    id: "history",
    label: "History",
    short: "History",
    keywords: "recent past earlier transcripts recordings retention clear",
    icon: HistoryIcon,
    place: "top",
  },
  {
    id: "settings",
    label: "Settings",
    short: "Settings",
    icon: SlidersIcon,
    place: "foot",
  },
];

/**
 * Switching workflow mid-run would leave a recorder or an upload without the
 * surface that owns it, so the rail states the reason rather than going quiet.
 */
export function workflowBlockedReason(
  id: PaneID,
  voiceActive: boolean,
  fileWorking: boolean,
  ttsWorking = false,
): string {
  if (id === "voice" && fileWorking) return "Finish the audio file first";
  if (id === "file" && voiceActive) return "Finish the recording first";
  if (id === "tts" && (voiceActive || fileWorking))
    return voiceActive
      ? "Finish the recording first"
      : "Finish the audio file first";
  if (id === "voice" && ttsWorking) return "";
  return "";
}
