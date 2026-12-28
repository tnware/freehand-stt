import type {
  SpeakerEdit,
  SpeakerFormat,
  SpeakerResult,
} from "$bindings/filetranscription";
import type { FileTranscriptionStateService } from "./files.svelte";
import type { SessionMessages } from "./messages.svelte";

export type SpeakerView = "words" | "activity" | "combined";

/** One file generation. Go owns speakers, corrections and copy formatting. */
export class FileSpeakers {
  result = $state.raw<SpeakerResult>();
  loading = $state(false);
  view = $state<SpeakerView>("combined");
  timestamps = $state(true);
  previewOpen = $state(false);
  preview = $state<string>();
  #previewRequest = 0;
  #revision = 0;
  #disposed = false;
  #pending: Promise<boolean> | undefined;

  constructor(
    readonly generation: number,
    private readonly service: FileTranscriptionStateService,
    private readonly messages: SessionMessages,
  ) {}

  // Status events carry a revision, never the full turn list. An event may
  // arrive before its edit response, or a new file may replace this one.
  sync(revision: number) {
    if (this.#disposed) return;
    this.#revision = Math.max(this.#revision, revision);
    if (
      !this.#pending &&
      !this.loading &&
      (this.result?.revision ?? 0) < this.#revision
    )
      void this.refresh();
  }

  async refresh() {
    if (this.#disposed || this.loading) return;
    this.#previewRequest++;
    this.preview = undefined;
    const requested = this.#revision;
    this.loading = true;
    try {
      const result = await this.service.CurrentFileSpeakers(this.generation);
      if (this.#disposed || result.generation !== this.generation) return;
      if (result.revision < this.#revision) {
        if (this.#revision === requested)
          throw new Error(
            "Speaker labels changed. Reload to see the latest version.",
          );
        return;
      }
      this.#accept(result);
    } catch (cause) {
      if (!this.#disposed) {
        this.result = undefined;
        this.messages.fail(cause);
      }
    } finally {
      this.loading = false;
      if (this.#revision > requested) this.sync(this.#revision);
    }
  }

  #accept(result: SpeakerResult) {
    this.#revision = result.revision;
    this.result = result;
    void this.#updatePreview();
  }

  rename(speakerId: string, name: string) {
    return this.#edit({ action: "rename", speakerId, name, turnIndex: 0 });
  }

  assign(turnIndex: number, speakerId: string) {
    return this.#edit({ action: "assign", speakerId, turnIndex, name: "" });
  }

  resetAssignments() {
    return this.#edit({
      action: "reset",
      speakerId: "",
      turnIndex: 0,
      name: "",
    });
  }

  // Blurring a name and clicking another action can happen in one gesture.
  // Serialize against the revision returned by the preceding correction.
  #edit(edit: Omit<SpeakerEdit, "generation" | "revision">) {
    this.#previewRequest++;
    this.preview = undefined;
    const previous = this.#pending;
    const apply = async () => {
      if (previous) await previous;
      if (this.#disposed || !this.result || this.loading) return false;
      this.messages.clear();
      try {
        const result = await this.service.EditFileSpeakers({
          ...edit,
          generation: this.generation,
          revision: this.result.revision,
        });
        if (
          this.#disposed ||
          result.generation !== this.generation ||
          result.revision < this.#revision
        )
          return false;
        this.#accept(result);
        return true;
      } catch (cause) {
        if (!this.#disposed) {
          this.messages.fail(cause);
          await this.refresh();
        }
        return false;
      }
    };
    const pending = Promise.resolve().then(apply);
    this.#pending = pending;
    return pending.finally(() => {
      if (this.#pending !== pending) return;
      this.#pending = undefined;
      if (this.result) this.sync(this.#revision);
      void this.#updatePreview();
    });
  }

  setView(view: SpeakerView) {
    this.view = view;
    if (this.measuredSilence) this.previewOpen = false;
    void this.#updatePreview();
  }

  get measuredSilence() {
    return this.view === "activity" && this.result?.activity?.length === 0;
  }

  setTimestamps(enabled: boolean) {
    this.timestamps = enabled;
    void this.#updatePreview();
  }

  togglePreview() {
    if (this.measuredSilence) return;
    this.previewOpen = !this.previewOpen;
    void this.#updatePreview();
  }

  #format(): SpeakerFormat | undefined {
    if (
      this.#disposed ||
      this.measuredSilence ||
      !this.result ||
      this.result.revision !== this.#revision
    )
      return;
    return {
      generation: this.generation,
      revision: this.result.revision,
      view: this.view,
      timestamps: this.view === "combined" && this.timestamps,
    };
  }

  async #updatePreview() {
    const request = ++this.#previewRequest;
    this.preview = undefined;
    const format = this.#format();
    if (!this.previewOpen || !format || this.#pending) return;
    try {
      const text = await this.service.PreviewFileSpeakers(format);
      if (request === this.#previewRequest) this.preview = text;
    } catch (cause) {
      if (request === this.#previewRequest) {
        this.previewOpen = false;
        this.messages.fail(cause);
      }
    }
  }

  copy() {
    return this.#deliver(async (format) => {
      await this.service.CopyFileSpeakers(format);
      return true;
    });
  }

  save() {
    return this.#deliver((format) => this.service.SaveFileSpeakers(format));
  }

  /** Reports success only while the result still looks as it did when asked. */
  async #deliver(deliver: (format: SpeakerFormat) => Promise<boolean>) {
    const view = this.view,
      timestamps = this.timestamps;
    if (this.#pending && !(await this.#pending)) return false;
    const format = this.#format();
    if (!format || this.view !== view || this.timestamps !== timestamps)
      return false;
    this.messages.clear();
    try {
      return (
        (await deliver(format)) &&
        !this.#disposed &&
        this.#revision === format.revision &&
        this.view === view &&
        this.timestamps === timestamps
      );
    } catch (cause) {
      if (!this.#disposed) this.messages.fail(cause);
      return false;
    }
  }

  dispose() {
    this.#disposed = true;
    this.#previewRequest++;
    this.preview = undefined;
    this.result = undefined;
  }
}
