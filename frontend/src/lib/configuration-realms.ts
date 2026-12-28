import type { SettingsSectionID } from "./navigation";
import type { PaneID, WorkflowPane } from "./panes";

export const GENERAL_SECTIONS: SettingsSectionID[] = ["general", "shortcuts"];
export const WORKFLOW_SECTIONS: Record<WorkflowPane, SettingsSectionID[]> = {
  voice: [
    "voice-transcription",
    "audio",
    "processing",
    "vocabulary",
    "delivery",
    "overlay",
  ],
  file: ["server", "processing", "vocabulary"],
  tts: ["speech"],
};

/** Each page has one home. Cleanup and vocabulary are shared, so they open beside the workflow in use. */
export function configurationRealm(
  section: SettingsSectionID,
  workflow: string,
): PaneID {
  switch (section) {
    case "voice-transcription":
    case "audio":
    case "delivery":
    case "overlay":
      return "voice";
    case "server":
      return "file";
    case "speech":
      return "tts";
    case "processing":
    case "vocabulary":
      return workflow === "file" ? "file" : "voice";
    case "connections":
      return "connections";
    case "local-runtime":
      return "runtimes";
    default:
      return "settings";
  }
}
