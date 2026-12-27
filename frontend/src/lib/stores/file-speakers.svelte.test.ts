import { CancellablePromise } from "@wailsio/runtime";
import { describe, expect, it, vi } from "vitest";
import type { SpeakerEdit, SpeakerResult } from "$bindings/filetranscription";
import { FileTranscriptionPhase } from "$lib/state";
import type { SessionServices } from "./session.svelte";
import { createFiles, idle, serviceWithStatus } from "./session-fixtures";
import {
  speakerClock,
  speakerTime,
  speakerTimeline,
} from "$lib/utils/speakerTimeline";

const first: SpeakerResult = {
  generation: 5,
  revision: 1,
  speakers: [
    { id: "a", name: "", label: "Speaker 1" },
    { id: "b", name: "", label: "Speaker 2" },
  ],
  turns: [
    {
      text: "Hello.",
      timing: { start: 0, end: 2 },
      speakerId: "b",
      originalSpeakerId: "a",
    },
    { text: "Hmm?", timing: null, speakerId: "", originalSpeakerId: "" },
  ],
  activity: [
    { speakerId: "a", start: 0.2, end: 1.4 },
    { speakerId: "b", start: 1.2, end: 2.1 },
  ],
};

function setup(overrides: Partial<SessionServices["files"]> = {}) {
  const { files, messages } = createFiles(
    serviceWithStatus(() => CancellablePromise.resolve(idle), {
      files: {
        CurrentFileSpeakers: () => CancellablePromise.resolve(first),
        ...overrides,
      },
    }),
  );
  const status = {
    ...files.status,
    generation: first.generation,
    phase: FileTranscriptionPhase.FileTranscriptionCompleted,
    canStart: true,
    diarizationAvailable: true,
    diarizationRequested: true,
    speakerRevision: 1,
  };
  files.applyStatus(status);
  return { files, messages, status, speakers: files.speakers! };
}

describe("speaker file commands", () => {
  it("submits only the selected mode, keeps streaming preference and clears opt-in for new files", async () => {
    const plain = vi.fn(() => CancellablePromise.resolve());
    const labelled = vi.fn(() =>
      CancellablePromise.reject<void>(new Error("Unavailable")),
    );
    const { files, messages, status } = setup({
      StartFileTranscription: plain,
      StartFileTranscriptionWithSpeakers: labelled,
    });
    expect(files.streamingEnabled).toBe(false);
    await files.startFileTranscription();
    expect(labelled).toHaveBeenCalledExactlyOnceWith();
    expect(messages.error).toBe("Unavailable");
    expect(plain).not.toHaveBeenCalled();
    files.applyStatus({
      ...status,
      generation: 6,
      speakerRevision: 0,
      diarizationRequested: false,
    });
    expect(files.labelSpeakers).toBe(false);
    expect(files.streamingEnabled).toBe(true);
    await files.startFileTranscription();
    expect(plain).toHaveBeenCalledExactlyOnceWith(true);
    files.applyStatus({ ...files.status, diarizationAvailable: false });
    files.labelSpeakers = true;
    await files.startFileTranscription();
    expect(labelled).toHaveBeenCalledTimes(1);
    expect(plain).toHaveBeenCalledTimes(1);
  });

  it("orders quick edits and explicit copy against exact backend revisions", async () => {
    const edit = vi.fn((request: SpeakerEdit) =>
      CancellablePromise.resolve({ ...first, revision: request.revision + 1 }),
    );
    const copy = vi.fn(() => CancellablePromise.resolve());
    const { speakers, files, status } = setup({
      EditFileSpeakers: edit,
      CopyFileSpeakers: copy,
    });
    await vi.waitFor(() => expect(speakers.result).toEqual(first));
    const rename = speakers.rename("b", "Zoë");
    const assign = speakers.assign(1, "b");
    const copied = speakers.copy();
    expect(edit).not.toHaveBeenCalled();
    await Promise.all([rename, assign, copied]);
    expect(edit.mock.calls.map(([request]) => request)).toEqual([
      {
        generation: 5,
        revision: 1,
        action: "rename",
        speakerId: "b",
        name: "Zoë",
        turnIndex: 0,
      },
      {
        generation: 5,
        revision: 2,
        action: "assign",
        speakerId: "b",
        name: "",
        turnIndex: 1,
      },
    ]);
    expect(copy).toHaveBeenCalledExactlyOnceWith({
      generation: 5,
      revision: 3,
      view: "combined",
      timestamps: true,
    });
    files.applyStatus({ ...status, speakerRevision: 3 });
    expect(files.applyStatus(status)).toBe(false);
    expect(speakers.result?.revision).toBe(3);
  });

  it("keeps measured silence separate from transcript times and disables empty exports", async () => {
    const copy = vi.fn(() => CancellablePromise.resolve());
    const preview = vi.fn(() => CancellablePromise.resolve("preview"));
    const silent = { ...first, activity: [] };
    const { speakers } = setup({
      CurrentFileSpeakers: () => CancellablePromise.resolve(silent),
      CopyFileSpeakers: copy,
      PreviewFileSpeakers: preview,
    });
    await vi.waitFor(() => expect(speakers.result).toEqual(silent));
    speakers.setView("activity");
    expect(speakerTimeline(silent, true).rows).toEqual([]);
    expect(speakers.measuredSilence).toBe(true);
    speakers.togglePreview();
    expect(speakers.previewOpen).toBe(false);
    expect(await speakers.copy()).toBe(false);
    expect(preview).not.toHaveBeenCalled();
    expect(copy).not.toHaveBeenCalled();
    speakers.setView("combined");
    expect(speakers.measuredSilence).toBe(false);
    expect(await speakers.copy()).toBe(true);
  });

  it("suppresses outdated previews and never copies on a view or timestamp change", async () => {
    const pending = CancellablePromise.withResolvers<string>();
    const preview = vi
      .fn(() => CancellablePromise.resolve("latest"))
      .mockImplementationOnce(() => pending.promise);
    const copy = vi.fn(() => CancellablePromise.resolve());
    const { speakers } = setup({
      PreviewFileSpeakers: preview,
      CopyFileSpeakers: copy,
    });
    await vi.waitFor(() => expect(speakers.result).toEqual(first));
    speakers.togglePreview();
    speakers.setTimestamps(false);
    speakers.setView("words");
    pending.resolve("stale");
    await vi.waitFor(() => expect(speakers.preview).toBe("latest"));
    expect(preview).toHaveBeenLastCalledWith({
      generation: 5,
      revision: 1,
      view: "words",
      timestamps: false,
    });
    expect(copy).not.toHaveBeenCalled();
  });

  it("drops an unfinished edit and pending copy when a new selection replaces the result", async () => {
    const pending = CancellablePromise.withResolvers<SpeakerResult>();
    const edit = vi.fn(() => pending.promise);
    const copy = vi.fn(() => CancellablePromise.resolve());
    const { speakers, files } = setup({
      EditFileSpeakers: edit,
      CopyFileSpeakers: copy,
    });
    await vi.waitFor(() => expect(speakers.result).toBeDefined());
    const request = speakers.resetAssignments();
    await vi.waitFor(() => expect(edit).toHaveBeenCalledOnce());
    const copied = speakers.copy();
    files.applyStatus({
      ...files.status,
      generation: 6,
      speakerRevision: 0,
      diarizationRequested: false,
    });
    pending.resolve({ ...first, revision: 2 });
    expect(await request).toBe(false);
    expect(await copied).toBe(false);
    expect(files.speakers).toBeUndefined();
    expect(speakers.result).toBeUndefined();
    expect(copy).not.toHaveBeenCalled();
  });

  it("coalesces revisions during a snapshot read and ignores completion after teardown", async () => {
    const stale = CancellablePromise.withResolvers<SpeakerResult>();
    const latest = CancellablePromise.withResolvers<SpeakerResult>();
    const current = vi
      .fn(() => latest.promise)
      .mockImplementationOnce(() => stale.promise);
    const { files, status, speakers } = setup({ CurrentFileSpeakers: current });
    files.applyStatus({ ...status, speakerRevision: 2 });
    files.applyStatus({ ...status, speakerRevision: 3 });
    expect(current).toHaveBeenCalledOnce();
    stale.resolve(first);
    await vi.waitFor(() => expect(current).toHaveBeenCalledTimes(2));
    expect(speakers.result).toBeUndefined();
    files.dispose();
    latest.resolve({ ...first, revision: 3 });
    await vi.waitFor(() => expect(speakers.loading).toBe(false));
    expect(speakers.result).toBeUndefined();
    expect(files.applyStatus(status)).toBe(false);
  });

  it("reconciles a rejected correction and aborts a copy queued behind it", async () => {
    const copy = vi.fn(() => CancellablePromise.resolve());
    const { speakers, messages } = setup({
      EditFileSpeakers: () =>
        CancellablePromise.reject(new Error("Invalid name")),
      CopyFileSpeakers: copy,
    });
    await vi.waitFor(() => expect(speakers.result).toBeDefined());
    const edit = speakers.rename("b", "x".repeat(49));
    expect(await speakers.copy()).toBe(false);
    expect(await edit).toBe(false);
    expect(messages.error).toBe("Invalid name");
    expect(speakers.result).toEqual(first);
    expect(copy).not.toHaveBeenCalled();
  });
});

describe("speaker timeline", () => {
  it("keeps overlapping measurements separate from corrected turns and omits missing times", () => {
    const measured = speakerTimeline(first, true);
    expect(measured.measured).toBe(true);
    expect(measured.byId.get("a")?.path).toBe("M0.2 0H1.4V1H0.2Z");
    expect(measured.byId.get("b")?.path).toBe("M1.2 0H2.1V1H1.2Z");
    const turns = speakerTimeline(first, false);
    expect(turns.measured).toBe(false);
    expect(turns.byId.get("a")?.path).toBe("");
    expect(turns.byId.get("b")?.path).toBe("M0 0H2V1H0Z");
    expect(turns.byId.get("")?.path).toBe("");
    expect(turns.untimed).toBe(1);
    expect(turns.corrected).toBe(true);
    expect(speakerTimeline({ ...first, activity: null }, true).measured).toBe(
      false,
    );
  });

  it("marks touching turns after correction without moving their boundaries", () => {
    const result = {
      ...first,
      turns: [0, 1, 2, 4].map((start) => ({
        speakerId: "b",
        originalSpeakerId: start === 1 ? "a" : "b",
        text: String(start),
        timing: { start, end: start + 1 },
      })),
    };
    const lane = speakerTimeline(result, false).byId.get("b");
    expect(lane?.count).toBe(4);
    expect(lane?.dividers).toBe("M1 0V1M2 0V1");
    expect(lane?.path).toBe("M0 0H1V1H0ZM1 0H2V1H1ZM2 0H3V1H2ZM4 0H5V1H4Z");
    expect(speakerTimeline(result, true).byId.get("b")?.dividers).toBe("");
  });

  it("gives each of eight speakers its own labelled lane", () => {
    const ids = Array.from({ length: 8 }, (_, index) => String(index + 1));
    const timeline = speakerTimeline(
      {
        ...first,
        activity: null,
        speakers: ids.map((id) => ({ id, name: "", label: `Speaker ${id}` })),
        turns: ids.map((id, index) => ({
          text: id,
          timing: { start: index, end: index + 1 },
          speakerId: id,
          originalSpeakerId: id,
        })),
      },
      false,
    );
    expect(timeline.lanes.map((lane) => lane.id)).toEqual(ids);
    expect(new Set(timeline.lanes.map((lane) => lane.color)).size).toBe(8);
    expect(timeline.lanes.every((lane) => lane.count === 1 && lane.path)).toBe(
      true,
    );
    expect(timeline.byId.get("8")?.label).toBe("Speaker 8");
  });

  it("renders exact start, sub-second and multi-hour timestamps", () => {
    expect(speakerTime(0)).toBe("00:00");
    expect(speakerTime(9.05)).toBe("00:09.05");
    expect(speakerTime(59.9999)).toBe("01:00");
    expect(speakerTime(3607.125)).toBe("01:00:07.125");
    expect(speakerClock(3607.925)).toBe("01:00:07");
  });
});
