import { mount } from "svelte";
import { CancellablePromise } from "@wailsio/runtime";
import { ID } from "$bindings/compatibility";
import { ID as ModelType, type Profile } from "$bindings/modelprofile";
import { Action, Purpose } from "$bindings/savedconnection";
import type { SaveSettingsRequest } from "$bindings/settings";
import {
  FileTranscriptionPhase,
  type FileTranscriptionStatus,
  type HistoryEntry,
  type Settings,
  type Status,
} from "$lib/state";
import {
  Session,
  connectionResult,
  historyEntry,
  idle,
  serviceWithStatus,
  settings as defaults,
} from "$lib/stores/session-fixtures-data";
import App from "../../../src/App.svelte";
import "../../../src/app.css";

/*
 * The whole window over a small stand-in for the Go services. It keeps what is
 * saved and records what is asked for; it never talks to a server or a model.
 */
const calls: string[] = [];
const done = <T>(value: T) => CancellablePromise.resolve(value);
const called = (name: string) => {
  calls.push(name);
  return done(undefined);
};

// Window, menu and shortcut requests have no owner in a browser.
const realFetch = window.fetch.bind(window);
window.fetch = (input, init) =>
  String(input instanceof Request ? input.url : input).includes("/wails/")
    ? Promise.resolve(Response.json(null))
    : realFetch(input, init);

const known = {
  id: ModelType.Nemotron35,
  name: "Nemotron 3.5 ASR streaming",
  capabilities: { realtime: true },
} as Profile;
const other = {
  id: ModelType.Generic,
  name: "Generic",
  capabilities: {},
} as Profile;

const fresh = new URLSearchParams(location.search).has("fresh");
let saved: Settings = structuredClone(defaults);
saved.compatibilityProfiles.transcription = [
  { id: ID.Generic, label: "Generic OpenAI-compatible" },
  { id: ID.NeMoSpeechV1, label: "NeMo-Speech.cpp" },
].map((profile) => ({
  ...profile,
  available: true,
  capabilities: { realtime: profile.id === ID.NeMoSpeechV1 },
})) as Settings["compatibilityProfiles"]["transcription"];
saved.modelProfiles.voiceTranscription = [other, known];
saved.modelProfiles.transcription = [other, known];
saved.liveInsert = true;
saved.baseURL = "";
saved.model = "";
if (!fresh) {
  saved.setupCompleted = true;
  saved.baseURL = saved.voiceTranscription.baseURL = "https://speech.test/v1";
  saved.model = saved.voiceTranscription.model = "speech/stt";
  Object.assign(saved.textToSpeech, {
    enabled: true,
    baseURL: "https://speech.test/v1",
    model: "speech/tts",
    voice: "Aria",
  });
  saved.savedConnections = {
    entries: [
      {
        id: "server",
        name: "My server",
        builtIn: false,
        hasCredential: false,
        uses: [Purpose.Voice, Purpose.Transcription, Purpose.Speech],
        details: {
          compatibilityProfile: ID.Generic,
          baseURL: "https://speech.test/v1",
          allowInsecureHTTP: false,
          authenticationMode: defaults.voiceTranscription.authenticationMode,
          healthPath: "",
          headers: {},
        },
      },
    ],
    selected: { voice: "server", stt: "server", speech: "server" },
  };
}

function save({ settings, connectionChange: change }: SaveSettingsRequest) {
  const next = structuredClone($plain(settings)) as Settings;
  next.savedConnections = structuredClone(saved.savedConnections);
  const catalog = next.savedConnections;
  const use = (purpose: string, id: string) => {
    catalog.selected = { ...catalog.selected, [purpose]: id };
    const details = catalog.entries!.find((entry) => entry.id === id)!.details;
    const task =
      purpose === Purpose.Voice
        ? next.voiceTranscription
        : purpose === Purpose.Speech
          ? next.textToSpeech
          : next;
    task.baseURL = details.baseURL;
    task.compatibilityProfile = details.compatibilityProfile;
  };
  if (change?.action === Action.Create) {
    catalog.entries = [
      ...(catalog.entries ?? []),
      {
        id: "added",
        name: change.name,
        builtIn: false,
        hasCredential: false,
        uses: change.uses ?? [],
        details: change.details!,
      },
    ];
    if (change.activateFor) use(change.activateFor, "added");
  }
  if (change?.action === Action.Select) use(change.purpose!, change.id);
  next.revision = saved.revision + 1;
  saved = next;
  calls.push("SaveSettings");
  return done(structuredClone(saved));
}
const $plain = (value: unknown) => JSON.parse(JSON.stringify(value));

let dictation: Status = { ...idle };
let entries: HistoryEntry[] = [];
let file = {
  generation: 0,
  phase: FileTranscriptionPhase.FileTranscriptionEmpty,
} as FileTranscriptionStatus;

const services = serviceWithStatus(() => done(dictation), {
  settings: {
    GetSettings: () => done(structuredClone(saved)),
    ModelProfilesFor: () => done([other, known]),
    SaveSettings: save as never,
  },
  dictation: {
    StartRecording: () => called("StartRecording"),
    StopRecording: () => called("StopRecording"),
    CopyCurrent: () => called("CopyCurrent"),
  },
  input: {
    ListMicrophones: () =>
      done([{ id: "desk", name: "Desk microphone", default: true }] as never),
  },
  connection: {
    TestServer: () => done({ ...connectionResult, modelIDs: ["nemotron"] }),
  },
  history: {
    TranscriptHistory: () => done(saved.historyEnabled ? entries : []),
    ClearHistory: () => {
      entries = [];
      return called("ClearHistory");
    },
  },
  files: {
    CurrentFileTranscription: () => done(file),
    ChooseAudioFile: () => {
      file = {
        ...file,
        generation: 1,
        phase: FileTranscriptionPhase.FileTranscriptionSelected,
        fileName: "interview.wav",
        fileSize: 2048,
        canStart: true,
      };
      return done(file);
    },
    StartFileTranscription: () => called("StartFileTranscription"),
    SaveFileTranscript: () => {
      calls.push("SaveFileTranscript");
      return done(true);
    },
  },
  speech: { SpeakText: () => called("SpeakText") },
});

const test = {
  calls,
  settings: () => saved,
  /** What Go sends while something runs. */
  emit(name: string, data: unknown) {
    if (name === "dictation:status") dictation = data as Status;
    if (name === "file-transcription:status")
      file = data as FileTranscriptionStatus;
    (
      window as never as {
        _wails: { dispatchWailsEvent(event: unknown): void };
      }
    )._wails.dispatchWailsEvent({ name, data });
  },
  keep: (text: string) =>
    (entries = [{ ...historyEntry, id: entries.length + 1, text }, ...entries]),
};
export type Backend = typeof test;
Object.assign(window, { backend: test });

mount(App, {
  target: document.getElementById("app")!,
  props: { session: new Session(services) },
});
