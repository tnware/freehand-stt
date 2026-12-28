import * as ManagedRuntimeService from "$bindings/managedruntime/manager";
import {
  ManagedRuntimeState,
  type ManagedRuntimeService as RuntimeService,
} from "./managed-runtime.svelte";
import * as ConnectionService from "$bindings/connection/service";
import * as DictationService from "$bindings/dictation/service";
import * as FileTranscriptionService from "$bindings/filetranscription/service";
import * as HistoryService from "$bindings/history/service";
import * as InputService from "$bindings/input/service";
import * as SettingsService from "$bindings/settings/service";
import * as TTSService from "$bindings/tts/service";
import * as ResourcesService from "$bindings/resources/service";
import { ResourceState, type ResourceService } from "./resources.svelte";
import { LocalSetup } from "./local-setup.svelte";
import { SessionMessages } from "./messages.svelte";
import { State, TTSPhase } from "$lib/state";
import { taskConnectionDetails } from "$lib/utils/connection";
import {
  managedVoiceAvailability,
  manualVoiceAvailability,
  MICROPHONE_UNAVAILABLE,
  type VoiceCaptureAvailability,
} from "$lib/utils/voiceCaptureAvailability";
import { SettingsEditor, type SettingsEditorServices } from "./editor.svelte";
import { DictationState, type DictationStateService } from "./dictation.svelte";
import {
  fileWorking,
  FileTranscriptionState,
  type FileTranscriptionStateService,
} from "./files.svelte";
import { SpeechState, type SpeechStateService } from "./speech.svelte";
import { HistoryState, type HistoryStateService } from "./history.svelte";

export interface SessionServices extends SettingsEditorServices {
  resources?: ResourceService;
  runtime?: RuntimeService;
  dictation: DictationStateService;
  files: FileTranscriptionStateService;
  speech: SpeechStateService;
  history: HistoryStateService;
}

const services: SessionServices = {
  resources: ResourcesService,
  runtime: ManagedRuntimeService,
  settings: SettingsService,
  input: InputService,
  connection: ConnectionService,
  dictation: DictationService,
  files: FileTranscriptionService,
  speech: TTSService,
  history: HistoryService,
};

/** Per-WebView composition. Feature state and commands live in their owners. */
export class Session {
  readonly resources: ResourceState;
  readonly messages = new SessionMessages();
  readonly runtime: ManagedRuntimeState;
  readonly editor: SettingsEditor;
  readonly localSetup: LocalSetup;
  readonly dictation: DictationState;
  readonly files: FileTranscriptionState;
  readonly speech: SpeechState;
  readonly history: HistoryState;
  #disposed = false;

  constructor(bindings: SessionServices = services) {
    this.resources = new ResourceState(bindings.resources);
    this.dictation = new DictationState(bindings.dictation, this.messages);
    this.files = new FileTranscriptionState(bindings.files, this.messages);
    this.speech = new SpeechState(bindings.speech, this.messages);
    this.history = new HistoryState(bindings.history, this.messages, () =>
      this.files.acknowledgeHistory(),
    );
    this.editor = new SettingsEditor(
      bindings,
      this.messages,
      () => this.history.refresh(),
      {
        statusFor: (id) => this.runtime?.statusFor(id),
        pendingFor: (id) => this.runtime?.pendingFor(id) ?? "",
      },
    );
    this.runtime = new ManagedRuntimeState(
      bindings.runtime,
      // Metadata probes do not change settings or own a runtime process. Keep
      // mutation locks explicit so a slow probe cannot reject Start or Stop.
      () =>
        !this.editor.dirty &&
        !this.editor.saving &&
        !this.editor.setupCompleting &&
        !this.editor.configurationRetrying &&
        !this.editor.configurationResetting &&
        !this.editor.quickSettingsPending.length,
      () => this.editor.refresh(),
    );
    this.localSetup = new LocalSetup(this.runtime, this.editor);
  }

  get busy() {
    return this.editor.busy || this.speech.previewing;
  }

  /** From the first moment of recording until the text is delivered. */
  get voiceActive(): boolean {
    return ![State.Idle, State.Failed].includes(this.dictation.status.state);
  }

  get fileWorking(): boolean {
    return this.files.starting || fileWorking(this.files.status.phase);
  }

  /** Something is using a model, so a local one must not change under it. */
  get working(): boolean {
    return (
      this.voiceActive ||
      this.fileWorking ||
      this.speech.submitting ||
      this.speech.previewing ||
      this.speech.listening !== null ||
      this.speech.status.phase === TTSPhase.Generating
    );
  }

  /** Whether one local model can take work now. */
  localAvailability(id: string, now: number): VoiceCaptureAvailability {
    const row = this.runtime.statusFor(id);
    return managedVoiceAvailability(row?.status, now, {
      pending: this.runtime.pendingFor(id),
      busy: this.runtime.isBusy(id),
      checking: this.runtime.loading || !this.runtime.providers.length,
      error: this.runtime.errorFor(id) || (!row ? this.runtime.error : ""),
    });
  }

  /** Whether dictation can start. Every surface that says so asks here. */
  voiceAvailability(now: number): VoiceCaptureAvailability {
    const id = this.editor.applied?.voiceTranscription.managedInstanceID;
    if (this.editor.microphoneUnavailable) return MICROPHONE_UNAVAILABLE;
    return id
      ? this.localAvailability(id, now)
      : manualVoiceAvailability(
          taskConnectionDetails("voice", this.editor),
          this.editor.voiceConnectionChecked,
        );
  }

  /**
   * What stops the shortcut from recording, or null. A server check still in
   * flight does not: the recording may well work.
   */
  voiceBlocked(now: number): VoiceCaptureAvailability | null {
    const state = this.voiceAvailability(now);
    const local = !!this.editor.applied?.voiceTranscription.managedInstanceID;
    return state.blocked && (local || !state.busy) ? state : null;
  }

  async load() {
    if (this.#disposed) return;
    this.messages.clear();
    try {
      await Promise.all([this.dictation.load(), this.runtime.load()]);
      if (this.#disposed) return;
      await this.speech.load();
      if (this.#disposed) return;
      await this.files.refresh();
      if (this.#disposed) return;
      if (!(await this.editor.load()) || this.#disposed) return;
      await this.editor.refreshDevices();
      if (this.#disposed) return;
      await this.history.refresh();
    } catch (cause) {
      if (!this.#disposed) this.messages.fail(cause);
    }
  }

  dispose() {
    if (this.#disposed) return;
    this.#disposed = true;
    this.resources.dispose();
    this.files.dispose();
    this.localSetup.dispose();
    this.runtime.dispose();
    this.speech.draft = "";
    this.editor.dispose();
    this.messages.dispose();
  }
}

export const session = new Session();

// Component HMR may replace App without replacing this shared module. Keep the
// default session usable until the WebView leaves or this module is replaced.
if (typeof window !== "undefined") {
  const dispose = () => {
    window.removeEventListener("pagehide", pageHide);
    session.dispose();
  };
  const pageHide = (event: PageTransitionEvent) => {
    // A cached page resumes with the same renderer state on Back/Forward.
    if (!event.persisted) dispose();
  };
  window.addEventListener("pagehide", pageHide);
  import.meta.hot?.dispose(dispose);
}
