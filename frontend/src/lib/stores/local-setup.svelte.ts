import { liveDictationPatch } from "$lib/utils/liveDictation";
import { Action, Purpose } from "$bindings/savedconnection";
import type {
  BinaryOptions,
  Instance,
  ProviderDescriptor,
} from "$bindings/managedruntime";
import type { ManagedRuntimeState } from "./managed-runtime.svelte";
import type { SettingsEditor } from "./editor.svelte";
import {
  hasEngineBuilds,
  servesTask,
  taskPurposes,
  type LocalSetupPlan,
  type LocalSetupTask,
} from "$lib/utils/localSetupPlan";

type LocalSetupStep = {
  id: "engine" | "model" | "start" | "use";
  label: string;
  /** Model being acquired, for steps that repeat. */
  model?: string;
};

class SetupStopped extends Error {}

/**
 * Carries one explicit choice through install, download, start and selection.
 * The runtime and settings owners keep every rule about whether a step is
 * allowed; this only asks for the next one, and stops at the first refusal.
 */
export class LocalSetup {
  phase = $state<"idle" | "running" | "failed">("idle");
  plan = $state.raw<LocalSetupPlan | null>(null);
  steps = $state.raw<LocalSetupStep[]>([]);
  current = $state(0);
  error = $state("");
  /** Cancelled or failed; the engine is being put back the way it was. */
  stopping = $state(false);
  #options = $state.raw<Record<string, BinaryOptions>>({});
  #checking = false;
  /** The audio-file choice given up for a dictation-only model. */
  #released = "";
  #run = 0;
  #disposed = false;

  constructor(
    private readonly runtime: ManagedRuntimeState,
    private readonly editor: Pick<
      SettingsEditor,
      "applied" | "changeConnection" | "updateQuickSettings"
    >,
  ) {}

  get running() {
    return this.phase === "running";
  }
  get instanceID() {
    return this.plan?.instance?.instance.id ?? this.plan?.provider.id ?? "";
  }

  /** Which builds this computer can run. Reads hardware metadata only. */
  async checkComputer() {
    if (this.#checking || this.#disposed) return;
    this.#checking = true;
    const providers = this.runtime.providers.filter(
      (provider) => hasEngineBuilds(provider) && !this.#options[provider.id],
    );
    for (const provider of providers) {
      const options = await this.runtime.binaryOptions(provider.id);
      if (options) this.#options = { ...this.#options, [provider.id]: options };
    }
    this.#checking = false;
  }
  /** Another engine's answer still identifies this computer. */
  optionsFor(provider: ProviderDescriptor): BinaryOptions | null {
    return (
      this.#options[provider.id] ?? Object.values(this.#options)[0] ?? null
    );
  }

  async run(plan: LocalSetupPlan): Promise<boolean> {
    if (this.#disposed || this.running) return false;
    const run = ++this.#run;
    this.plan = plan;
    this.steps = setupSteps(plan);
    this.current = 0;
    this.error = "";
    this.#released = "";
    this.phase = "running";
    this.runtime.dismissError(this.instanceID);
    try {
      for (const [index, step] of this.steps.entries()) {
        this.current = index;
        await this.#step(plan, step, run);
      }
      if (run === this.#run) this.clear();
      return true;
    } catch (cause) {
      if (run !== this.#run) return false;
      const error =
        cause instanceof SetupStopped
          ? cause.message
          : "Setup did not finish. Try again.";
      this.stopping = true;
      await this.#restore(plan);
      if (run !== this.#run) return false;
      this.stopping = false;
      this.error = error;
      this.phase = "failed";
      return false;
    }
  }

  /** Finished downloads are kept, so choosing the model again carries on. */
  async cancel() {
    const plan = this.plan;
    if (!this.running || this.stopping || !plan) return;
    const id = this.instanceID;
    const run = ++this.#run;
    this.stopping = true;
    if (this.runtime.isBusy(id)) await this.runtime.cancel(id);
    await this.#restore(plan);
    if (run === this.#run) this.clear();
  }

  /**
   * Adding a model stops the engine, which other workflows may depend on. An
   * unfinished setup returns the earlier selection and starts it again.
   */
  async #restore(plan: LocalSetupPlan) {
    const saved = plan.instance?.instance;
    if (!saved) return;
    // Even a stopped engine must remain startable after an optional speaker
    // model fails to download. Only restart an engine we stopped ourselves.
    const addingSpeakers =
      !!plan.diarizationModel &&
      plan.diarizationModel !== saved.diarizationModel;
    if (!plan.stopFirst && !addingSpeakers) return;
    const row = await this.runtime.settled(saved.id);
    if (this.#disposed || !row || row.status.state === "running") return;
    if (
      row.instance.model !== saved.model ||
      (row.instance.speechModel ?? "") !== (saved.speechModel ?? "") ||
      (row.instance.cleanupModel ?? "") !== (saved.cleanupModel ?? "") ||
      (row.instance.diarizationModel ?? "") !==
        (saved.diarizationModel ?? "") ||
      row.instance.autoStart !== saved.autoStart
    ) {
      if (!(await this.runtime.saveInstance({ ...saved }))) return;
      await this.runtime.settled(saved.id);
    }
    if (this.#disposed || !plan.stopFirst) return;
    if (this.#released)
      await this.#select(Purpose.Transcription, this.#released);
    this.#released = "";
    await this.runtime.run(saved.id, "Start");
    await this.runtime.settled(saved.id);
  }

  clear() {
    this.#run++;
    this.stopping = false;
    this.phase = "idle";
    this.plan = null;
    this.steps = [];
    this.current = 0;
    this.error = "";
  }

  dispose() {
    this.#disposed = true;
    this.#run++;
  }

  async #step(plan: LocalSetupPlan, step: LocalSetupStep, run: number) {
    const id = plan.instance?.instance.id ?? plan.provider.id;
    if (run !== this.#run) throw new SetupStopped();
    // Provisioning waits for its own operation in Go. A later catalog
    // refresh must never substitute its result for the requested download.
    const provision = async (result: Promise<boolean>) => {
      const succeeded = await result;
      if (run !== this.#run || this.#disposed) throw new SetupStopped();
      if (succeeded) return;
      // Cancel can also come from the Home controls. Let it settle before
      // restoring the previous selection or reporting the failure.
      const row = await this.runtime.settled(id);
      if (run !== this.#run || this.#disposed) throw new SetupStopped();
      throw new SetupStopped(
        this.runtime.errorFor(id) ||
          this.runtime.error ||
          (row?.status.operation?.outcome === "cancelled"
            ? "Setup was cancelled."
            : "The local engine could not finish this step. Try again."),
      );
    };
    const operate = async (action: () => Promise<boolean>) => {
      const previous = this.runtime.statusFor(id)?.status.operation?.id ?? 0;
      const accepted = await action();
      const row = await this.runtime.settled(id);
      if (run !== this.#run || this.#disposed) throw new SetupStopped();
      const operation = row?.status.operation;
      if (
        !accepted ||
        (operation &&
          operation.id > previous &&
          operation.outcome !== "succeeded")
      )
        throw new SetupStopped(
          this.runtime.errorFor(id) ||
            row?.status.error ||
            operation?.error ||
            (operation?.outcome === "cancelled"
              ? "Setup was cancelled."
              : "The local engine could not finish this step. Try again."),
        );
      return row;
    };
    if (step.id === "engine") {
      await this.#releaseFiles(plan, id);
      await this.#saveSelection(plan, id, operate);
      // Files can outlive a deleted entry, and then start on their own.
      if (
        !plan.instance &&
        this.runtime.statusFor(id)?.status.state === "running"
      )
        await operate(() => this.runtime.run(id, "Stop"));
      if (plan.installEngine && !this.#engineOnDisk(plan, id))
        await provision(
          plan.backend
            ? this.runtime.installBackend(id, plan.backend)
            : this.runtime.run(id, "Install"),
        );
    } else if (step.id === "model") {
      const found = this.runtime
        .statusFor(id)
        ?.status.models?.find((model) => model.id === step.model);
      if (!plan.instance && found?.installed && !found.updateAvailable) return;
      await provision(this.runtime.downloadModel(id, step.model!));
    } else if (step.id === "start") {
      const row = await operate(() => this.runtime.run(id, "Start"));
      if (row?.status.state !== "running")
        throw new SetupStopped("The local engine did not start. Try again.");
    } else await this.#use(plan, id);
  }

  /** A new entry may already have the current engine from an earlier one. */
  #engineOnDisk(plan: LocalSetupPlan, id: string) {
    const status = this.runtime.statusFor(id)?.status;
    return (
      !plan.instance &&
      !!status?.backend &&
      !status.updateAvailable &&
      (!plan.backend || status.backend === plan.backend)
    );
  }

  #select(purpose: Purpose, id: string) {
    return this.editor.changeConnection({
      action: Action.Select,
      purpose,
      id,
      name: "",
    });
  }

  /** Audio files cannot follow this engine to a dictation-only model. */
  async #releaseFiles(plan: LocalSetupPlan, id: string) {
    const model = plan.provider.models?.find(
      (entry) => entry.id === plan.model,
    );
    if (!model || servesTask(model, "file")) return;
    const catalog = this.editor.applied?.savedConnections;
    const selected = catalog?.selected?.[Purpose.Transcription];
    if (
      !selected ||
      catalog?.entries?.find((entry) => entry.id === selected)?.details
        .managedInstanceID !== id
    )
      return;
    if (!(await this.#select(Purpose.Transcription, "")))
      throw new SetupStopped(
        "Audio files use this engine. Save or discard any settings edits, then try again.",
      );
    this.#released = selected;
  }

  async #saveSelection(
    plan: LocalSetupPlan,
    id: string,
    operate: (action: () => Promise<boolean>) => Promise<unknown>,
  ) {
    const saved = this.runtime.statusFor(id)?.instance;
    if (plan.stopFirst) await operate(() => this.runtime.run(id, "Stop"));
    const next: Instance = {
      ...(saved ?? {
        id,
        name: plan.provider.name,
        provider: plan.provider.id,
      }),
      model: plan.model,
      ...(plan.speechModel ? { speechModel: plan.speechModel } : {}),
      cleanupModel: plan.cleanupModel,
      diarizationModel: plan.diarizationModel,
      autoStart: plan.autoStart,
    };
    if (
      !saved ||
      saved.model !== next.model ||
      (saved.speechModel ?? "") !== (next.speechModel ?? "") ||
      (saved.cleanupModel ?? "") !== plan.cleanupModel ||
      (saved.diarizationModel ?? "") !== plan.diarizationModel ||
      saved.autoStart !== next.autoStart
    )
      await operate(() => this.runtime.saveInstance(next));
  }

  async #use(plan: LocalSetupPlan, id: string) {
    if (!plan.task) return;
    const main = taskPurposes[plan.task];
    const targets = [main];
    const model = plan.provider.models?.find(
      (entry) => entry.id === plan.model,
    );
    // One speech-to-text model covers both; never replace an existing choice.
    if (main === Purpose.Voice || main === Purpose.Transcription) {
      const other =
        main === Purpose.Voice ? Purpose.Transcription : Purpose.Voice;
      if (
        !this.editor.applied?.savedConnections.selected?.[other] &&
        (other === Purpose.Voice || (model && servesTask(model, "file")))
      )
        targets.push(other);
    }
    for (const purpose of targets) {
      const catalog = this.editor.applied?.savedConnections;
      const connection = catalog?.entries?.find(
        (entry) =>
          entry.builtIn &&
          entry.details.managedInstanceID === id &&
          entry.uses?.includes(purpose),
      );
      const selected =
        !!connection &&
        (catalog?.selected?.[purpose] === connection.id ||
          (await this.#select(purpose, connection.id)));
      if (!selected)
        throw new SetupStopped(
          "The model is running, but it could not be selected. Save or discard any settings edits, then try again.",
        );
    }
    if (
      targets.includes(Purpose.Voice) &&
      model?.realtime &&
      !this.editor.applied?.voiceTranscription.realtime
    )
      await this.#update(liveDictationPatch(true), "voice-transcription");
    if (
      main === Purpose.Cleanup &&
      !this.editor.applied?.postProcessing.enabled
    )
      await this.#update(
        { postProcessing: { enabled: true } },
        "processing-enabled",
      );
    const speech = this.editor.applied?.textToSpeech;
    if (main === Purpose.Speech && speech && !speech.enabled) {
      const voices = plan.provider.models?.find(
        (entry) => entry.id === plan.speechModel,
      )?.behavior?.voices;
      await this.#update(
        {
          textToSpeech: {
            enabled: true,
            // Playback needs a voice before it can be turned on.
            voice: voices?.includes(speech.voice)
              ? speech.voice
              : (voices?.[0] ?? speech.voice),
            speed: speech.speed || 1,
          },
        },
        "speech-controls",
      );
    }
  }

  async #update(...change: Parameters<SettingsEditor["updateQuickSettings"]>) {
    if (!(await this.editor.updateQuickSettings(...change)))
      throw new SetupStopped(
        "The model is running, but its settings could not be saved. Try again.",
      );
  }
}

function setupSteps(plan: LocalSetupPlan): LocalSetupStep[] {
  return [
    {
      id: "engine",
      label: `${plan.updateEngine ? "Update" : plan.installEngine ? "Install" : "Prepare"} ${plan.provider.name}`,
    },
    ...plan.downloads.map((model) => ({
      id: "model" as const,
      label: `Download ${model.name}`,
      model: model.id,
    })),
    ...(plan.start ? [{ id: "start" as const, label: "Start the model" }] : []),
    ...(plan.task ? [{ id: "use" as const, label: useLabel(plan.task) }] : []),
  ];
}
const useLabel = (task: LocalSetupTask) =>
  ({
    voice: "Use it for dictation",
    file: "Use it for audio files",
    cleanup: "Turn on cleanup",
    speech: "Use it for text to speech",
  })[task];
