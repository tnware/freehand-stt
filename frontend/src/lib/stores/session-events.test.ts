import { CancellablePromise } from "@wailsio/runtime";
import { Source } from "$bindings/failure";
import { describe, expect, it, vi } from "vitest";
import {
  FileTranscriptionPhase,
  State,
  TTSPhase,
  type FileTranscriptionStatus,
  type Status,
} from "$lib/state";
import {
  Session,
  idle,
  recording,
  historyEntry,
  settings,
  serviceWithStatus,
} from "./session-fixtures";
import {
  subscribeSessionEvents,
  type SessionEventMap,
  type SubscribeSessionEvent,
} from "./session-events";

function eventSource() {
  const handlers = new Map<string, Set<(data: unknown) => void>>();
  const on: SubscribeSessionEvent = (name, callback) => {
    const handle = (data: unknown) =>
      callback({ data: data as SessionEventMap[typeof name] });
    const entries = handlers.get(name) ?? new Set();
    entries.add(handle);
    handlers.set(name, entries);
    return () => {
      entries.delete(handle);
    };
  };
  return {
    on,
    emit<K extends keyof SessionEventMap>(name: K, data: SessionEventMap[K]) {
      handlers.get(name)?.forEach((handle) => handle(data));
    },
    count: () =>
      [...handlers.values()].reduce((sum, entries) => sum + entries.size, 0),
  };
}

const streaming: FileTranscriptionStatus = {
  generation: 4,
  phase: FileTranscriptionPhase.FileTranscriptionStreaming,
  streaming: true,
  buffered: false,
  streamingProfileUnavailable: false,
  streamingUnavailable: false,
  transcriptRevision: 2,
  transcript: "first words",
  canStart: false,
  canCancel: true,
  canCopy: false,
};

describe("shared session event composition", () => {
  it("subscribes before loading and keeps a live dictation event over a late snapshot", async () => {
    const snapshot = CancellablePromise.withResolvers<Status>();
    const session = new Session(serviceWithStatus(() => snapshot.promise));
    const events = eventSource();
    const edge = vi.fn();
    const off = subscribeSessionEvents(session, events.on, edge);
    try {
      const loading = session.load();
      events.emit("dictation:status", recording);
      snapshot.resolve(idle);
      await loading;
      expect(session.dictation.status).toEqual(recording);
      expect(edge).toHaveBeenCalledExactlyOnceWith(recording, idle);
      expect(session.editor.applied).toEqual({ ...settings, microphoneID: "" });
    } finally {
      off();
      session.dispose();
    }
  });

  it.each([State.Idle, State.Failed, State.Recording])(
    "ignores an older %s dictation event and its cross-feature reactions",
    (state) => {
      const TranscriptHistory = vi.fn(() => CancellablePromise.resolve([]));
      const session = new Session(
        serviceWithStatus(() => CancellablePromise.resolve(idle), {
          history: { TranscriptHistory },
        }),
      );
      const events = eventSource();
      const edge = vi.fn();
      const off = subscribeSessionEvents(session, events.on, edge);
      try {
        const current = { ...recording, generation: 3 };
        events.emit("dictation:status", current);
        edge.mockClear();
        events.emit("dictation:status", {
          ...idle,
          state,
          generation: 2,
          transcript: "previous recording",
        });
        expect(session.dictation.status).toEqual(current);
        expect(TranscriptHistory).not.toHaveBeenCalled();
        expect(edge).not.toHaveBeenCalled();
      } finally {
        off();
        session.dispose();
      }
    },
  );

  it("accepts same-generation completion, rejected-start feedback, and result clearing", () => {
    const session = new Session(
      serviceWithStatus(() => CancellablePromise.resolve(idle)),
    );
    const events = eventSource();
    const edge = vi.fn();
    const off = subscribeSessionEvents(session, events.on, edge);
    try {
      const current = { ...recording, generation: 3 };
      const completed = {
        ...idle,
        generation: 3,
        transcript: "completed recording",
      };
      const rejected = {
        ...completed,
        state: State.Failed,
        startRejected: true,
        message: "Cannot start recording.",
      };
      const cleared = { ...idle, generation: 3 };
      for (const status of [current, completed, rejected, cleared]) {
        events.emit("dictation:status", status);
        expect(session.dictation.status).toEqual(status);
      }
      expect(edge).toHaveBeenCalledTimes(4);
    } finally {
      off();
      session.dispose();
    }
  });

  it("explains a refused start once", async () => {
    const refused = {
      ...idle,
      state: State.Failed,
      startRejected: true,
      message: "Finish the audio file first.",
    };
    const StartRecording = () => CancellablePromise.reject(new Error("busy"));
    const start = async (status: Status) => {
      const session = new Session(
        serviceWithStatus(() => CancellablePromise.resolve(status), {
          dictation: { StartRecording },
        } as never),
      );
      expect(await session.dictation.toggleRecording()).toBe(false);
      return session;
    };
    const known = await start(refused);
    expect(known.dictation.status.message).toBe(refused.message);
    expect(known.messages.error).toBe("");
    // Nothing else would say so when no status came with it.
    expect((await start(idle)).messages.error).not.toBe("");
  });

  it("looks for the microphone again after a run while it seems missing", async () => {
    const found = [{ id: "mic", name: "Desk microphone" }];
    let plugged = false;
    const ListMicrophones = vi.fn(() =>
      CancellablePromise.resolve(plugged ? found : []),
    );
    const session = new Session(
      serviceWithStatus(() => CancellablePromise.resolve(idle), {
        input: { ListMicrophones },
      } as never),
    );
    await session.load();
    const events = eventSource();
    const off = subscribeSessionEvents(session, events.on);
    plugged = true;
    events.emit("dictation:status", { ...recording, generation: 1 });
    expect(session.editor.devices).toEqual([]);
    events.emit("dictation:status", { ...idle, generation: 1 });
    await vi.waitFor(() => expect(session.editor.devices).toEqual(found));

    // A list that still has the microphone is trusted until a run loses it.
    const calls = ListMicrophones.mock.calls.length;
    events.emit("dictation:status", { ...idle, generation: 2 });
    expect(ListMicrophones).toHaveBeenCalledTimes(calls);
    plugged = false;
    events.emit("dictation:status", {
      ...idle,
      generation: 3,
      state: State.Failed,
      failure: { source: Source.Microphone },
      message: "device was removed",
    });
    await vi.waitFor(() => expect(session.editor.devices).toEqual([]));
    off();
  });

  it("refreshes history only for an accepted active-to-terminal file event", async () => {
    const entries = CancellablePromise.withResolvers<(typeof historyEntry)[]>();
    const TranscriptHistory = vi.fn(() => entries.promise);
    const session = new Session(
      serviceWithStatus(() => CancellablePromise.resolve(idle), {
        history: { TranscriptHistory },
      }),
    );
    const events = eventSource();
    const off = subscribeSessionEvents(session, events.on);
    try {
      events.emit("file-transcription:status", streaming);
      events.emit("file-transcription:status", {
        ...streaming,
        generation: 3,
        phase: FileTranscriptionPhase.FileTranscriptionCompleted,
      });
      events.emit("file-transcription:status", {
        ...streaming,
        transcriptRevision: 1,
        phase: FileTranscriptionPhase.FileTranscriptionCompleted,
      });
      expect(TranscriptHistory).not.toHaveBeenCalled();
      expect(session.files.status).toEqual(streaming);
      const completed = {
        ...streaming,
        phase: FileTranscriptionPhase.FileTranscriptionCompleted,
        canCancel: false,
        canCopy: true,
      };
      events.emit("file-transcription:status", completed);
      expect(TranscriptHistory).toHaveBeenCalledTimes(1);
      entries.resolve([historyEntry]);
      await vi.waitFor(() =>
        expect(session.history.entries).toEqual([historyEntry]),
      );
      expect(session.files.historyGeneration).toBe(completed.generation);
      events.emit("file-transcription:status", completed);
      expect(TranscriptHistory).toHaveBeenCalledTimes(1);
    } finally {
      off();
      session.dispose();
    }
  });

  it("refreshes retained labels once per accepted speaker revision", async () => {
    const TranscriptHistory = vi.fn(() => CancellablePromise.resolve([]));
    const session = new Session(
      serviceWithStatus(() => CancellablePromise.resolve(idle), {
        history: { TranscriptHistory },
        files: {
          CurrentFileSpeakers: (generation) =>
            CancellablePromise.resolve({
              generation,
              revision: 2,
              speakers: [],
              turns: [],
              activity: [],
            }),
        },
      }),
    );
    const events = eventSource();
    const off = subscribeSessionEvents(session, events.on);
    try {
      const status = {
        ...streaming,
        streaming: false,
        canCancel: false,
        phase: FileTranscriptionPhase.FileTranscriptionCompleted,
        diarizationRequested: true,
        speakerRevision: 1,
      };
      events.emit("file-transcription:status", status);
      const edited = { ...status, speakerRevision: 2, transcript: "" };
      events.emit("file-transcription:status", edited);
      events.emit("file-transcription:status", edited);
      events.emit("file-transcription:status", status);
      expect(TranscriptHistory).toHaveBeenCalledTimes(2);
      expect(session.files.status.transcript).toBe(status.transcript);
      await vi.waitFor(() =>
        expect(session.files.speakers?.result?.revision).toBe(2),
      );
    } finally {
      off();
      session.dispose();
    }
  });

  it("recovers a full snapshot if a speaker edit arrives before the completed result", async () => {
    const completed = {
      ...streaming,
      generation: streaming.generation + 1,
      phase: FileTranscriptionPhase.FileTranscriptionCompleted,
      canCancel: false,
      canCopy: true,
      streaming: false,
      transcript: "different recording",
      speakerRevision: 2,
    };
    const CurrentFileTranscription = vi.fn(() =>
      CancellablePromise.resolve(completed),
    );
    const session = new Session(
      serviceWithStatus(() => CancellablePromise.resolve(idle), {
        files: {
          CurrentFileTranscription,
          CurrentFileSpeakers: (generation) =>
            CancellablePromise.resolve({
              generation,
              revision: 2,
              speakers: [],
              turns: [],
              activity: null,
            }),
        },
      }),
    );
    const events = eventSource();
    const off = subscribeSessionEvents(session, events.on);
    try {
      events.emit("file-transcription:status", streaming);
      events.emit("file-transcription:status", {
        ...completed,
        transcript: "",
      });
      expect(CurrentFileTranscription).toHaveBeenCalledTimes(1);
      expect(session.files.status).toEqual(streaming);
      await vi.waitFor(() => expect(session.files.status).toEqual(completed));
    } finally {
      off();
      session.dispose();
    }
  });

  it("routes a delta gap to the file owner's authoritative snapshot", async () => {
    const snapshot =
      CancellablePromise.withResolvers<FileTranscriptionStatus>();
    const CurrentFileTranscription = vi.fn(() => snapshot.promise);
    const session = new Session(
      serviceWithStatus(() => CancellablePromise.resolve(idle), {
        files: { CurrentFileTranscription },
      }),
    );
    const events = eventSource();
    const off = subscribeSessionEvents(session, events.on);
    try {
      events.emit("file-transcription:status", streaming);
      events.emit("file-transcription:delta", {
        generation: 4,
        revision: 4,
        text: "missing prefix",
      });
      expect(CurrentFileTranscription).toHaveBeenCalledTimes(1);
      const recovered = {
        ...streaming,
        transcriptRevision: 4,
        transcript: "complete recovered text",
      };
      snapshot.resolve(recovered);
      await vi.waitFor(() => expect(session.files.status).toEqual(recovered));
    } finally {
      off();
      session.dispose();
    }
  });

  it("isolates window drafts while sharing event semantics and fully detaches on unmount", async () => {
    const first = new Session(
      serviceWithStatus(() => CancellablePromise.resolve(idle)),
    );
    const second = new Session(
      serviceWithStatus(() => CancellablePromise.resolve(idle)),
    );
    const events = eventSource();
    const offFirst = subscribeSessionEvents(first, events.on);
    const offSecond = subscribeSessionEvents(second, events.on);
    try {
      await Promise.all([first.editor.load(), second.editor.load()]);
      first.editor.draft!.model = "unsaved";
      events.emit("settings:changed", { ...settings, model: "committed" });
      expect(first.editor.applied?.model).toBe("committed");
      expect(first.editor.draft?.model).toBe("unsaved");
      expect(second.editor.applied?.model).toBe("committed");
      offFirst();
      offFirst();
      events.emit("tts:status", {
        ...second.speech.status,
        generation: 9,
        phase: TTSPhase.Failed,
        message: "playback failed",
      });
      expect(second.messages.error).toBe("playback failed");
      expect(first.speech.status.generation).toBe(0);
      offSecond();
      expect(events.count()).toBe(0);
      const offAgain = subscribeSessionEvents(second, events.on);
      expect(events.count()).toBe(6);
      offAgain();
      events.emit("dictation:status", {
        ...recording,
        state: State.Transcribing,
      });
      expect(second.dictation.status).toEqual(idle);
    } finally {
      offFirst();
      offSecond();
      first.dispose();
      second.dispose();
    }
  });

  it("releases earlier subscriptions if registration fails partway through", () => {
    const session = new Session(
      serviceWithStatus(() => CancellablePromise.resolve(idle)),
    );
    const events = eventSource();
    let calls = 0;
    const on: SubscribeSessionEvent = (name, callback) => {
      if (++calls === 3) throw new Error("registration failed");
      return events.on(name, callback);
    };
    expect(() => subscribeSessionEvents(session, on)).toThrow(
      "registration failed",
    );
    expect(events.count()).toBe(0);
    session.dispose();
  });

  it("routes runtime status to each window and detaches it on teardown", () => {
    const session = new Session(
      serviceWithStatus(() => CancellablePromise.resolve(idle)),
    );
    session.editor.applySettingsSnapshot({
      ...settings,
      managedInstanceID: "local",
    });
    const refresh = vi.spyOn(session.files, "refresh").mockResolvedValue();
    const events = eventSource();
    const off = subscribeSessionEvents(session, events.on);
    const status: SessionEventMap["managed-runtime:status"] = {
      instance: {
        id: "local",
        name: "Local",
        provider: ProviderID.NeMoSpeechCPP,
        model: "nemotron-3.5",
        autoStart: false,
      },
      activeModel: "nemotron-3.5",
      status: {
        acquisition: { phase: "", bytes: 0, totalBytes: 0 },
        operation: { id: 0, kind: "", model: "", outcome: "", error: "" },
        supported: true,
        state: "running",
        enabled: true,
        selectedModel: "nemotron-3.5",
        realtime: true,
        backend: "cpu",
        version: "v0.1.0",
        progress: -1,
        updateAvailable: false,
        phase: "",
        error: "",
        models: [],
      },
    };
    events.emit("managed-runtime:status", status);
    expect(session.runtime.statusFor("local")).toEqual(status);
    events.emit("managed-runtime:status", status);
    expect(refresh).toHaveBeenCalledTimes(1);
    events.emit("managed-runtime:status", {
      ...status,
      status: { ...status.status, selectedDiarizationModel: "synthetic" },
    });
    expect(refresh).toHaveBeenCalledTimes(2);
    off();
    events.emit("managed-runtime:status", {
      ...status,
      status: { ...status.status, state: "stopped" },
    });
    expect(session.runtime.statusFor("local")?.status.state).toBe("running");
    session.dispose();
  });

  it("keeps speaker choices through saves and catalog checks but clears them on stop or a new file", async () => {
    let selected: FileTranscriptionStatus = {
      ...streaming,
      phase: FileTranscriptionPhase.FileTranscriptionSelected,
      streaming: false,
      transcriptRevision: 0,
      transcript: "",
      canStart: true,
      canCancel: false,
      diarizationAvailable: true,
    };
    let available = true;
    const CurrentFileTranscription = vi.fn(() =>
      CancellablePromise.resolve({
        ...selected,
        diarizationAvailable: available,
      }),
    );
    const StartFileTranscription = vi.fn(() => CancellablePromise.resolve());
    const StartFileTranscriptionWithSpeakers = vi.fn(() =>
      CancellablePromise.resolve(),
    );
    const session = new Session(
      serviceWithStatus(() => CancellablePromise.resolve(idle), {
        files: {
          CurrentFileTranscription,
          StartFileTranscription,
          StartFileTranscriptionWithSpeakers,
        },
      }),
    );
    const events = eventSource();
    const off = subscribeSessionEvents(session, events.on);
    const instance = {
      id: "local",
      name: "Local",
      provider: ProviderID.NeMoSpeechCPP,
      model: "nemotron-3.5",
      diarizationModel: "sortformer",
      autoStart: false,
    };
    const running: SessionEventMap["managed-runtime:status"] = {
      instance,
      activeModel: "served-model",
      status: {
        acquisition: { phase: "", bytes: 0, totalBytes: 0 },
        operation: { id: 0, kind: "", model: "", outcome: "", error: "" },
        supported: true,
        state: "running",
        enabled: true,
        selectedModel: instance.model,
        selectedDiarizationModel: instance.diarizationModel,
        realtime: true,
        backend: "cpu",
        version: "v0.1.0",
        progress: -1,
        updateAvailable: false,
        phase: "",
        error: "",
        models: [],
      },
    };
    const saved = {
      ...settings,
      managedInstanceID: instance.id,
      managedRuntimes: [instance],
    };
    try {
      events.emit("settings:changed", saved);
      events.emit("file-transcription:status", selected);
      events.emit("managed-runtime:status", running);
      await vi.waitFor(() =>
        expect(CurrentFileTranscription).toHaveBeenCalledTimes(1),
      );
      session.files.labelSpeakers = true;

      // The backend sends exactly these two events for "Start when Freehand
      // launches". Neither may drop the choice or fetch the transcript again.
      const autoStart = { ...instance, autoStart: true };
      events.emit("settings:changed", {
        ...saved,
        managedRuntimes: [autoStart],
      });
      events.emit("managed-runtime:status", {
        ...running,
        instance: autoStart,
      });
      expect(CurrentFileTranscription).toHaveBeenCalledTimes(1);
      expect(session.files.labelSpeakers).toBe(true);
      await session.files.startFileTranscription();
      expect(StartFileTranscriptionWithSpeakers).toHaveBeenCalledOnce();
      expect(StartFileTranscription).not.toHaveBeenCalled();

      // Checking a running model leaves the choice untouched. A new file
      // picked mid-check needs one refresh after that same model is ready.
      const checking = {
        ...running,
        status: { ...running.status, phase: "catalog" },
      };
      events.emit("managed-runtime:status", checking);
      events.emit("managed-runtime:status", running);
      expect(CurrentFileTranscription).toHaveBeenCalledTimes(1);
      expect(session.files.labelSpeakers).toBe(true);
      events.emit("managed-runtime:status", checking);
      selected = { ...selected, generation: selected.generation + 1 };
      events.emit("file-transcription:status", {
        ...selected,
        diarizationAvailable: false,
      });
      events.emit("managed-runtime:status", checking);
      expect(CurrentFileTranscription).toHaveBeenCalledTimes(1);
      events.emit("managed-runtime:status", running);
      await vi.waitFor(() =>
        expect(session.files.status.diarizationAvailable).toBe(true),
      );
      expect(CurrentFileTranscription).toHaveBeenCalledTimes(2);
      expect(session.files.labelSpeakers).toBe(false);
      session.files.labelSpeakers = true;

      available = false;
      events.emit("managed-runtime:status", {
        ...running,
        instance: autoStart,
        activeModel: "",
        status: { ...running.status, state: "stopped" },
      });
      await vi.waitFor(() =>
        expect(session.files.status.diarizationAvailable).toBe(false),
      );
      expect(session.files.labelSpeakers).toBe(false);

      // Returning capability does not opt the file in again.
      available = true;
      events.emit("managed-runtime:status", running);
      await vi.waitFor(() =>
        expect(session.files.status.diarizationAvailable).toBe(true),
      );
      expect(session.files.labelSpeakers).toBe(false);
    } finally {
      off();
      session.dispose();
    }
  });
});
import { ProviderID } from "$bindings/managedruntime";
