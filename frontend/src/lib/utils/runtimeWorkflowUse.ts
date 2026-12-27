import { Purpose } from "$bindings/savedconnection";
import { Role } from "$bindings/compatibility";
import type { WorkflowPane } from "$lib/panes";

export const runtimeWorkflowTargets: Record<
  WorkflowPane,
  { purpose: Purpose; label: string; role: Role }
> = {
  voice: { purpose: Purpose.Voice, label: "Voice", role: Role.Transcription },
  file: {
    purpose: Purpose.Transcription,
    label: "Audio file",
    role: Role.Transcription,
  },
  tts: { purpose: Purpose.Speech, label: "Text to speech", role: Role.Speech },
};
