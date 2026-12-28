import {
  ProviderID,
  type BinaryOptions,
  type Instance,
  type InstanceStatus,
  type Model,
  type ProviderDescriptor,
} from "$bindings/managedruntime";
import { Role } from "$bindings/compatibility";
import { Purpose } from "$bindings/savedconnection";
import {
  isDiarizationRuntimeModel,
  isSpeechRuntimeModel,
  modelSize,
  selectedRuntimeModels,
  runtimeModelSelection,
} from "./managedRuntime";

/** What someone sets up a local model for. */
export type LocalSetupTask = "voice" | "file" | "cleanup" | "speech";

export const taskPurposes: Record<LocalSetupTask, Purpose> = {
  voice: Purpose.Voice,
  file: Purpose.Transcription,
  cleanup: Purpose.Cleanup,
  speech: Purpose.Speech,
};

// Dictation can also use a model that only transcribes while you speak.
const taskRoles: Record<LocalSetupTask, readonly Role[]> = {
  voice: [Role.Transcription, Role.Realtime],
  file: [Role.Transcription],
  cleanup: [Role.PostProcessing],
  speech: [Role.Speech],
};

type LocalSetupOption = {
  id: string;
  provider: ProviderDescriptor;
  model: Model;
  /** What choosing it gets you, without engine or file-format terms. */
  summary: string;
  recommended: boolean;
};

// Starting points for speech to text, best first. Everything else stays in the
// full catalog; ten Whisper variants are not a first-run question.
const starters: {
  provider: ProviderID;
  model: string;
  summary: string;
  voice?: string;
}[] = [
  {
    provider: ProviderID.NeMoSpeechCPP,
    model: "nemotron-3.5",
    summary: "Many languages.",
    voice: "Words appear while you speak. Many languages.",
  },
  {
    provider: ProviderID.WhisperCPP,
    model: "base",
    summary: "Small model. Many languages.",
    voice: "Small model. Text appears when you stop speaking.",
  },
  {
    provider: ProviderID.WhisperCPP,
    model: "large-v3-turbo",
    summary: "Larger and more accurate than Whisper Base.",
    voice:
      "Larger and more accurate than Whisper Base. Text appears when you stop speaking.",
  },
  {
    provider: ProviderID.NeMoSpeechCPP,
    model: "parakeet-tdt",
    summary: "25 languages.",
    voice: "25 languages. Text appears when you stop speaking.",
  },
  {
    provider: ProviderID.LlamaCPP,
    model: "qwen3-asr-0.6b",
    summary: "Detects the language. Follows your vocabulary.",
    voice:
      "Detects the language. Follows your vocabulary. Text appears when you stop speaking.",
  },
  {
    provider: ProviderID.LlamaCPP,
    model: "qwen3-asr-1.7b",
    summary: "Larger and more accurate than Qwen3-ASR 0.6B.",
    voice:
      "Larger and more accurate than Qwen3-ASR 0.6B. Text appears when you stop speaking.",
  },
  {
    provider: ProviderID.LlamaCPP,
    model: "voxtral-mini-realtime",
    summary: "Words appear while you speak. Dictation only, not audio files.",
  },
];
const summaries: Record<string, string> = {
  "s1-mini": "Fixes punctuation and removes filler words. English only.",
  "magpie-tts": "Five voices in several languages.",
};
const maximumChoices = 3;

export const localOptionID = (provider: string, model: string) =>
  `${provider}/${model}`;

export const servesTask = (model: Model, task: LocalSetupTask) =>
  !!model.contracts?.some((contract) =>
    taskRoles[task].includes(contract.role),
  );

export function localSetupOption(
  provider: ProviderDescriptor,
  model: Model,
  task: LocalSetupTask,
  recommended = false,
): LocalSetupOption {
  const known = starters.find(
    (entry) => entry.provider === provider.id && entry.model === model.id,
  );
  return {
    id: localOptionID(provider.id, model.id),
    provider,
    model,
    summary:
      (task === "voice" ? known?.voice : undefined) ??
      known?.summary ??
      summaries[model.id] ??
      model.description,
    recommended,
  };
}

/**
 * A short list to choose from, led by a model already set up for the task.
 * Reads metadata only and selects nothing.
 */
export function localSetupOptions(
  providers: readonly ProviderDescriptor[],
  task: LocalSetupTask,
  instances: readonly InstanceStatus[] = [],
): LocalSetupOption[] {
  const available = providers.filter((provider) => provider.supported);
  const starting =
    task === "voice" || task === "file"
      ? starters.flatMap((entry) => {
          const provider = available.find((item) => item.id === entry.provider);
          const model = provider?.models?.find(
            (item) => item.id === entry.model && servesTask(item, task),
          );
          return provider && model ? [{ provider, model }] : [];
        })
      : [];
  // Outside the known starting points, offer each engine's own recommendation.
  const choices = starting.length
    ? starting
    : available.flatMap((provider) => {
        const models = provider.models?.filter((model) =>
          servesTask(model, task),
        );
        const model = models?.find((item) => item.recommended) ?? models?.[0];
        return model ? [{ provider, model }] : [];
      });
  const suggested = choices
    .slice(0, maximumChoices)
    .map(({ provider, model }, index) =>
      localSetupOption(provider, model, task, index === 0),
    );
  const current = available.flatMap((provider) =>
    instances
      .filter((row) => row.instance.provider === provider.id)
      .flatMap((row) => modelsInUse(provider, row.instance, [task]))
      .flatMap((id) => {
        const model = provider.models?.find((entry) => entry.id === id);
        return model ? [localSetupOption(provider, model, task)] : [];
      }),
  );
  const known = new Set(suggested.map((option) => option.id));
  return [
    ...new Map(
      current
        .filter((option) => !known.has(option.id))
        .map((option) => [option.id, option]),
    ).values(),
    ...suggested,
  ];
}

export type LocalSetupPlan = {
  task: LocalSetupTask | null;
  provider: ProviderDescriptor;
  instance: InstanceStatus | undefined;
  /** The model that was asked for. */
  target: Model;
  /** The durable selection this setup ends with. */
  model: string;
  speechModel: string;
  cleanupModel: string;
  diarizationModel: string;
  autoStart: boolean;
  /** Empty lets the engine choose, for engines without an explicit choice. */
  backend: string;
  installEngine: boolean;
  /** An older engine is replaced rather than installed for the first time. */
  updateEngine: boolean;
  /** Asked for as an update, not to use a particular model. */
  update: boolean;
  downloads: Model[];
  /** The engine must stop before its files or models can change. */
  stopFirst: boolean;
  start: boolean;
  engineBytes: number;
  totalBytes: number;
};

const catalog = (provider: ProviderDescriptor, row?: InstanceStatus) =>
  provider.models?.map(
    (model) =>
      row?.status.models?.find((entry) => entry.id === model.id) ?? model,
  ) ?? [];

/** Only what is still missing, so an interrupted setup carries on from there. */
export function localSetupPlan(
  option: Pick<LocalSetupOption, "provider" | "model">,
  instances: readonly InstanceStatus[],
  options: BinaryOptions | null,
  {
    task = null,
    backend,
    autoStart: startsAlone,
    update = false,
    start,
  }: {
    task?: LocalSetupTask | null;
    backend?: string;
    /** Leave out to keep what is saved, or start it for a new engine. */
    autoStart?: boolean;
    /** Replace older engine files and models even if they still work. */
    update?: boolean;
    /** Leave out to end with the model running. */
    start?: boolean;
  } = {},
): LocalSetupPlan {
  const { provider } = option;
  const instance = instances
    .filter((row) => row.instance.provider === provider.id)
    .toSorted((a, b) => a.instance.id.localeCompare(b.instance.id))[0];
  const autoStart = startsAlone ?? instance?.instance.autoStart ?? true;
  const models = catalog(provider, instance);
  const primary = provider.models?.filter(
    (model) =>
      !isSpeechRuntimeModel(model) && !isDiarizationRuntimeModel(model),
  );
  const selection = runtimeModelSelection(
    instance?.instance ?? {
      id: provider.id,
      name: provider.name,
      provider: provider.id,
      // A text-to-speech model only loads beside a speech-to-text one.
      model: isSpeechRuntimeModel(option.model)
        ? ((primary?.find((model) => model.recommended) ?? primary?.[0])?.id ??
          "")
        : "",
      autoStart,
    },
    option.model,
    provider.models ?? [],
  );
  const speechModel = selection.speechModel ?? "";
  const cleanupModel = selection.cleanupModel ?? "";
  const diarizationModel = selection.diarizationModel ?? "";
  const wanted = selectedRuntimeModels(selection);
  const missing = wanted.flatMap((id) => {
    const model = models.find((entry) => entry.id === id);
    return model && !model.installed ? [model] : [];
  });
  const status = instance?.status;
  // An older engine keeps working, but some models need the current one.
  const updateEngine =
    !!status?.backend &&
    status.updateAvailable &&
    (update || missing.some((model) => model.requiresUpdate));
  const installEngine = !status?.backend || updateEngine;
  // Older models may stop working with the new engine, so they move with it.
  const downloads = [
    ...missing,
    ...(update || updateEngine
      ? models.filter((model) => model.installed && model.updateAvailable)
      : []),
  ];
  const running = status?.state === "running";
  const changed =
    !instance ||
    instance.instance.model !== selection.model ||
    (instance.instance.speechModel ?? "") !== speechModel ||
    (instance.instance.cleanupModel ?? "") !== cleanupModel ||
    (instance.instance.diarizationModel ?? "") !== diarizationModel;
  const stopFirst =
    running && (changed || downloads.length > 0 || installEngine);
  const chosen =
    backend ||
    (updateEngine ? status.backend : "") ||
    (options?.provider === provider.id ? options.recommendedBackend : "");
  const engineBytes = installEngine
    ? engineDownloadBytes(provider, options, chosen)
    : 0;
  return {
    task,
    provider,
    instance,
    target: option.model,
    model: selection.model,
    speechModel,
    cleanupModel,
    diarizationModel,
    autoStart,
    backend: hasEngineBuilds(provider) ? chosen : "",
    installEngine,
    updateEngine,
    update,
    downloads,
    stopFirst,
    start: start ?? (!running || stopFirst),
    engineBytes,
    totalBytes:
      engineBytes + downloads.reduce((sum, model) => sum + model.sizeBytes, 0),
  };
}

/** Everything older on this computer, or nothing to do. */
export function localUpdatePlan(
  provider: ProviderDescriptor,
  row: InstanceStatus | undefined,
  options: BinaryOptions | null,
): LocalSetupPlan | null {
  if (!row?.status.backend) return null;
  const models = catalog(provider, row);
  if (
    !row.status.updateAvailable &&
    !models.some((model) => model.installed && model.updateAvailable)
  )
    return null;
  const model =
    models.find((entry) => entry.id === row.instance.speechModel) ??
    models.find((entry) => entry.id === row.instance.model);
  if (!model) return null;
  return localSetupPlan({ provider, model }, [row], options, {
    autoStart: row.instance.autoStart,
    update: true,
    start: row.status.state === "running",
  });
}

/** Whether this computer's builds of the engine are known by name. */
export const hasEngineBuilds = (provider: ProviderDescriptor) =>
  !!provider.backends?.length;

/** Exact for a known build; otherwise the largest one it could be. */
function engineDownloadBytes(
  provider: ProviderDescriptor,
  options: BinaryOptions | null,
  backend: string,
): number {
  const builds = new Map<string, number>();
  for (const artifact of provider.source?.artifacts ?? []) {
    if (
      options &&
      (artifact.os !== options.os ||
        artifact.architecture !== options.architecture)
    )
      continue;
    if (!provider.backends?.includes(artifact.backend)) continue;
    const key = `${artifact.os}/${artifact.architecture}/${artifact.backend}`;
    builds.set(key, (builds.get(key) ?? 0) + artifact.sizeBytes);
  }
  if (options && backend)
    return builds.get(`${options.os}/${options.architecture}/${backend}`) ?? 0;
  return Math.max(0, ...builds.values());
}

export function planSize(plan: LocalSetupPlan): string {
  if (!plan.totalBytes) return "";
  const size = modelSize(plan.totalBytes);
  // An engine that picks its own build can turn out smaller than this.
  return plan.installEngine && !plan.updateEngine && !plan.backend
    ? `Up to ${size}`
    : size;
}

/** The one button, named for what is left to do. */
export function planAction(plan: LocalSetupPlan): string {
  if (plan.installEngine && !plan.updateEngine) return "Download and set up";
  if (plan.downloads.length) return "Download and use";
  return plan.start ? "Start and use" : "Use this model";
}

/** The task at hand when this model can do it, otherwise its own. */
export function modelTask(
  model: Model,
  preferred: LocalSetupTask,
): LocalSetupTask {
  if (servesTask(model, preferred)) return preferred;
  return (
    (["voice", "cleanup", "speech"] as const).find((task) =>
      servesTask(model, task),
    ) ?? preferred
  );
}

/** The task at hand when this engine can do it, otherwise what it is for. */
export function providerTask(
  provider: ProviderDescriptor,
  preferred: LocalSetupTask,
): LocalSetupTask {
  const can = (task: LocalSetupTask) =>
    !!provider.models?.some((model) => servesTask(model, task));
  return can(preferred)
    ? preferred
    : ((["voice", "cleanup", "speech"] as const).find(can) ?? preferred);
}

/** The selected models that these tasks depend on. */
export function modelsInUse(
  provider: ProviderDescriptor,
  selection: Instance | undefined,
  tasks: readonly LocalSetupTask[],
): string[] {
  return selectedRuntimeModels(selection).filter((id) => {
    const model = provider.models?.find((entry) => entry.id === id);
    return !!model && tasks.some((task) => servesTask(model, task));
  });
}

/** What the loaded models can do, in the order the workflows appear. */
export function runningTasks(
  provider: ProviderDescriptor,
  row: InstanceStatus,
): { task: LocalSetupTask; model: Model }[] {
  if (row.status.state !== "running") return [];
  const loaded = selectedRuntimeModels(row.instance).flatMap(
    (id) => provider.models?.find((model) => model.id === id) ?? [],
  );
  return (["voice", "file", "cleanup", "speech"] as const).flatMap((task) => {
    const model = loaded.find((entry) => servesTask(entry, task));
    return model ? [{ task, model }] : [];
  });
}
