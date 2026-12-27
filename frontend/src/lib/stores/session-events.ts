import type { InstanceStatus } from "$bindings/managedruntime";
import { Events } from "@wailsio/runtime";
import {
  FileTranscriptionPhase,
  State,
  type FileTranscriptionDelta,
  type FileTranscriptionStatus,
  type Settings,
  type Status,
  type TTSStatus,
} from "$lib/state";
import { explainFailure } from "$lib/utils/failure";
import type { Session } from "./session.svelte";

export interface SessionEventMap {
  "managed-runtime:status": InstanceStatus;
  "dictation:status": Status;
  "file-transcription:status": FileTranscriptionStatus;
  "file-transcription:delta": FileTranscriptionDelta;
  "tts:status": TTSStatus;
  "settings:changed": Settings;
}

export type SubscribeSessionEvent = <K extends keyof SessionEventMap>(
  name: K,
  callback: (event: { data: SessionEventMap[K] }) => void,
) => () => void;

const fileActive = (phase: FileTranscriptionPhase) =>
  phase === FileTranscriptionPhase.FileTranscriptionUploading ||
  phase === FileTranscriptionPhase.FileTranscriptionProcessing ||
  phase === FileTranscriptionPhase.FileTranscriptionStreaming ||
  phase === FileTranscriptionPhase.FileTranscriptionCancelling;

/**
 * Shared per-window event wiring. Subscribe before loading snapshots; feature
 * owners reconcile values, while this composition owns cross-feature reactions.
 * The returned disposer releases only renderer subscriptions, never Go work.
 */
export function subscribeSessionEvents(
  session: Session,
  on: SubscribeSessionEvent = Events.On,
  dictationChanged: (status: Status, previous: Status) => void = () => {},
): () => void {
  const subscriptions: (() => void)[] = [];
  let active = true;
  const dispose = () => {
    if (!active) return;
    active = false;
    for (const off of subscriptions.reverse()) off();
  };
  const subscribe: SubscribeSessionEvent = (name, callback) => {
    const off = on(name, (event) => {
      if (active) callback(event);
    });
    subscriptions.push(off);
    return off;
  };
  try {
    subscribe("dictation:status", ({ data }) => {
      const previous = session.dictation.status;
      if (!session.dictation.applyStatus(data)) return;
      if (data.state === State.Idle || data.state === State.Failed) {
        void session.history.refresh();
        void session.editor.recheckDevices(
          explainFailure(data.message).cause === "microphone",
        );
      }
      dictationChanged(data, previous);
    });
    subscribe("file-transcription:status", ({ data }) => {
      const previous = session.files.status;
      // A speaker edit omits the unchanged transcript. Only reuse text from
      // the exact completed result, including when a window has just opened.
      if ((data.speakerRevision ?? 0) > 1 && !data.transcript) {
        if (
          data.generation < previous.generation ||
          (data.generation === previous.generation &&
            data.transcriptRevision < previous.transcriptRevision)
        )
          return;
        if (
          data.generation !== previous.generation ||
          data.transcriptRevision !== previous.transcriptRevision ||
          !previous.speakerRevision ||
          !previous.transcript
        ) {
          void session.files.refresh();
          void session.history.refresh();
          return;
        }
        data = { ...data, transcript: previous.transcript };
      }
      const accepted = session.files.applyStatus(data);
      // Rejected generations/revisions cannot trigger history side effects.
      if (
        accepted &&
        !fileActive(data.phase) &&
        (fileActive(previous.phase) ||
          (data.speakerRevision ?? 0) > (previous.speakerRevision ?? 0))
      )
        void session.history.refresh();
    });
    subscribe("file-transcription:delta", ({ data }) => {
      if (session.files.applyDelta(data) === "gap")
        void session.files.refresh();
    });
    subscribe("managed-runtime:status", ({ data }) => {
      const previous = session.runtime.statusFor(data.instance.id);
      session.runtime.applyStatus(data);
      // A file picked during a catalog check can see a temporarily fenced
      // endpoint. Recheck once on completion, never on check progress.
      const recoverSpeakers =
        !!previous?.status.phase &&
        !data.status.phase &&
        data.status.state === "running" &&
        !!data.instance.diarizationModel &&
        !session.files.status.diarizationAvailable;
      // Only runtime transitions for this task can change request admission.
      // Download progress must not repeatedly fetch the file transcript.
      if (
        session.editor.applied?.managedInstanceID === data.instance.id &&
        !fileActive(session.files.status.phase) &&
        (recoverSpeakers ||
          previous?.status.state !== data.status.state ||
          previous?.status.selectedDiarizationModel !==
            data.status.selectedDiarizationModel ||
          previous?.activeModel !== data.activeModel)
      )
        void session.files.refresh();
    });
    subscribe("tts:status", ({ data }) => session.speech.applyStatus(data));
    subscribe("settings:changed", ({ data }) =>
      session.editor.applySettingsSnapshot(data),
    );
  } catch (cause) {
    dispose();
    throw cause;
  }
  return dispose;
}
