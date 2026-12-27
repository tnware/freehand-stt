import { RecordingMode, State, type Status } from "$lib/state";
import type { SessionMessages } from "./messages.svelte";
import type * as DictationBindings from "$bindings/dictation/service";
export type DictationStateService = Pick<
  typeof DictationBindings,
  | "CurrentStatus"
  | "StartRecording"
  | "StopRecording"
  | "Cancel"
  | "CopyPending"
  | "CopyCurrent"
  | "ClearCurrent"
>;

const IDLE: Status = {
  live: false,
  liveCaptions: false,
  state: State.Idle,
  generation: 0,
  canCancel: false,
  canCopy: false,
};

/** Projects live dictation and issues its explicit commands. */
export class DictationState {
  readonly #service: DictationStateService;
  readonly #messages: SessionMessages;
  constructor(service: DictationStateService, messages: SessionMessages) {
    this.#service = service;
    this.#messages = messages;
  }
  status = $state<Status>(IDLE);
  /** The transcript already on screen, kept readable while a new run works. */
  previous = $state("");
  #statusRevision = 0;

  applyStatus(status: Status): boolean {
    if (status.generation < this.status.generation) return false;
    this.#statusRevision++;
    if (status.state === State.Idle || status.state === State.Failed)
      this.previous = "";
    else if (this.status.transcript) this.previous = this.status.transcript;
    this.status = status;
    return true;
  }

  /** Drops a refused start once what refused it may have been fixed. */
  dismissRejection() {
    if (!this.status.startRejected || this.status.canCopy) return;
    this.status = {
      ...this.status,
      state: State.Idle,
      startRejected: false,
      message: "",
    };
  }

  async toggleRecording() {
    this.#messages.clear();
    try {
      if (this.status.state === State.Recording) await this.#service.StopRecording();
      else await this.#service.StartRecording(RecordingMode.RecordingToggle);
    } catch (cause) {
      this.#messages.fail(cause);
    }
  }

  async cancel() {
    this.#messages.clear();
    try {
      await this.#service.Cancel();
    } catch (cause) {
      this.#messages.fail(cause);
    }
  }

  async copyPending(): Promise<boolean> {
    this.#messages.clear();
    try {
      await this.#service.CopyPending();
      return true;
    } catch (cause) {
      this.#messages.fail(cause);
      return false;
    }
  }

  async copyCurrent(): Promise<boolean> {
    try {
      if (this.status.canCopy) await this.#service.CopyPending();
      else await this.#service.CopyCurrent(this.status.generation);
      return true;
    } catch (cause) {
      this.#messages.fail(cause);
      return false;
    }
  }

  async clearCurrent() {
    try {
      await this.#service.ClearCurrent(this.status.generation);
    } catch (cause) {
      this.#messages.fail(cause);
    }
  }

  async load() {
    const revision = this.#statusRevision;
    const status = await this.#service.CurrentStatus();
    // A newer recording supersedes prior updates, but a same-generation
    // snapshot must not overwrite an event received while it was loading.
    if (
      status.generation > this.status.generation ||
      revision === this.#statusRevision
    )
      this.applyStatus(status);
  }
}
