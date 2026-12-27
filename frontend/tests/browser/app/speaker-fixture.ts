import { CancellablePromise } from "@wailsio/runtime";
import type { SpeakerFormat, SpeakerResult } from "$bindings/filetranscription";
import {
  FileTranscriptionPhase,
  HistoryOutcome,
  HistorySource,
} from "$lib/state";
import type { Session, SessionServices } from "$lib/stores/session.svelte";
import { historyEntry } from "$lib/stores/session-fixtures-data";
import { speakerTime } from "$lib/utils/speakerTimeline";

// Synthetic binding responses only. No file picker, clipboard, or network.
export function speakerFixture(
  getSession: () => Session,
  onCopy: (text: string) => void,
  scenario: string,
): Partial<SessionServices["files"]> {
  const sample = [
    {
      speakerId: "a",
      text: "Can we move the launch to Thursday?",
      timing: { start: 0, end: 4.6 },
    },
    {
      speakerId: "b",
      text: "Yes, if the new build passes tonight.",
      timing: { start: 5, end: 9.8 },
    },
    {
      speakerId: "c",
      text: "I’ll run the tests.",
      timing: { start: 9, end: 11.5 },
    },
    {
      speakerId: "a",
      text: "Great. Who’s telling support?",
      timing: { start: 12, end: 15.8 },
    },
    {
      speakerId: "b",
      text: "I’ll send them a note now.",
      timing: { start: 16, end: 19.6 },
    },
  ].map((turn) => ({ ...turn, originalSpeakerId: turn.speakerId }));
  const roster = scenario === "eight" ? [..."abcdefgh"] : ["a", "b", "c"];
  const turns =
    scenario === "eight"
      ? roster.map((id, index) => ({
          speakerId: id,
          originalSpeakerId: id,
          text: "Turn " + (index + 1),
          timing: { start: index * 2, end: index * 2 + 1.5 },
        }))
      : scenario === "untimed"
        ? Array.from({ length: 65 }, (_, index) => ({
            ...sample[index % sample.length],
            timing: null,
            text: "Turn " + (index + 1),
          }))
        : sample;
  const raw = turns.map((turn) => turn.text).join(" ");
  let result: SpeakerResult;
  function format({
    view,
    timestamps,
  }: Pick<SpeakerFormat, "view" | "timestamps">) {
    if (view === "words") return raw;
    const label = (id: string) =>
      result.speakers?.find((speaker) => speaker.id === id)?.label ?? "Unknown";
    if (view === "activity" && result.activity != null)
      return result.activity
        .map(
          (iv) =>
            `${label(iv.speakerId)}  ${speakerTime(iv.start)}–${speakerTime(iv.end)}`,
        )
        .join("\n");
    return (result.turns ?? [])
      .map(({ timing, speakerId, text }) => {
        if (view === "activity")
          return (
            label(speakerId) +
            "  " +
            (timing
              ? speakerTime(timing.start) + "–" + speakerTime(timing.end)
              : "Time unavailable")
          );
        return (
          (timestamps && timing ? "[" + speakerTime(timing.start) + "] " : "") +
          label(speakerId) +
          ": " +
          text
        );
      })
      .join("\n");
  }
  function publish() {
    const { files, history, editor } = getSession();
    files.applyStatus({
      ...files.status,
      generation: result.generation,
      phase: FileTranscriptionPhase.FileTranscriptionCompleted,
      diarizationRequested: true,
      speakerRevision: result.revision,
      transcript: raw,
      transcriptRevision: 1,
      canCopy: true,
    });
    if (editor.applied?.historyEnabled) {
      const text = format({ view: "combined", timestamps: false });
      history.entries = [
        {
          ...historyEntry,
          id: 3,
          text,
          rawText: raw,
          speakerLabels: true,
          outcome: HistoryOutcome.HistoryTranscribed,
          characterCount: text.length,
          details: {
            ...historyEntry.details,
            source: HistorySource.HistorySourceAudioFile,
            fileName: "Plan.wav",
          },
        },
      ];
      files.acknowledgeHistory();
    }
  }
  return {
    ChooseAudioFile: () => {
      const { status } = getSession().files;
      return CancellablePromise.resolve({
        ...status,
        generation: status.generation + 1,
        phase: FileTranscriptionPhase.FileTranscriptionSelected,
        fileName: "Plan.wav",
        fileSize: 40960,
        canStart: true,
        canCopy: false,
        transcript: "",
        transcriptRevision: 0,
        diarizationAvailable: scenario !== "unsupported",
        diarizationRequested: false,
        speakerRevision: 0,
      });
    },
    StartFileTranscriptionWithSpeakers: () => {
      result = {
        generation: getSession().files.status.generation + 1,
        revision: 1,
        speakers: roster.map((id, index) => ({
          id,
          name: "",
          label: "Speaker " + (index + 1),
        })),
        turns: structuredClone(turns),
        activity:
          scenario === "activity"
            ? [
                { start: 0, end: 3.4, speakerId: "a" },
                { start: 2, end: 5.5, speakerId: "b" },
              ]
            : scenario === "silence"
              ? []
              : null,
      };
      publish();
      return CancellablePromise.resolve();
    },
    CurrentFileSpeakers: () =>
      CancellablePromise.resolve(structuredClone(result)),
    EditFileSpeakers: (edit) => {
      if (
        edit.generation !== result.generation ||
        edit.revision !== result.revision
      )
        return CancellablePromise.reject(new Error("Stale edit"));
      if (edit.action === "rename") {
        result.speakers?.forEach((speaker, index) => {
          if (speaker.id === edit.speakerId) {
            speaker.name = edit.name;
            speaker.label = edit.name || "Speaker " + (index + 1);
          }
        });
      } else if (edit.action === "assign") {
        result.turns![edit.turnIndex].speakerId = edit.speakerId;
      } else if (edit.action === "reset") {
        result.turns?.forEach(
          (turn) => (turn.speakerId = turn.originalSpeakerId),
        );
      }
      result.revision++;
      publish();
      if (scenario === "delayed") {
        const saved = CancellablePromise.withResolvers<SpeakerResult>();
        setTimeout(() => saved.resolve(structuredClone(result)), 100);
        return saved.promise;
      }
      return CancellablePromise.resolve(structuredClone(result));
    },
    PreviewFileSpeakers: (request) =>
      CancellablePromise.resolve(format(request)),
    CopyFileSpeakers: (request) => {
      onCopy(format(request));
      return CancellablePromise.resolve();
    },
  };
}
