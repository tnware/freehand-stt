import { Purpose } from "$bindings/savedconnection";
import type { WorkflowPane } from "$lib/panes";

export const runtimeWorkflowTargets: Record<
  WorkflowPane,
  { purpose: Purpose; label: string }
> = {
  voice: { purpose: Purpose.Voice, label: "Voice" },
  file: {
    purpose: Purpose.Transcription,
    label: "Audio file",
  },
  tts: { purpose: Purpose.Speech, label: "Text to speech" },
};
