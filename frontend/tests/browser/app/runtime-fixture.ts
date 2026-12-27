import type {
  Instance,
  InstanceStatus,
  Status,
  ProviderDescriptor,
  Model,
} from "$bindings/managedruntime";
import type { ManagedRuntimeService } from "$lib/stores/managed-runtime.svelte";
import { ID, type Profile } from "$bindings/modelprofile";
import { ProviderID, ModelAcquisitionMethod } from "$bindings/managedruntime";
import { ID as CompatibilityID, Role } from "$bindings/compatibility";

// Small UI-only contract fixture; production catalog metadata comes from Go.
const nemotron: Profile = {
  id: ID.Nemotron35,
  name: "Nemotron 3.5",
  description: "Streaming transcription",
  reasoningOffRequired: false,
  realtimeLanguageHint: true,
  languages: [
    { code: "auto", label: "Automatic detection" },
    { code: "en-US", label: "English (United States)" },
    { code: "fr-FR", label: "French (France)" },
  ],
  capabilities: {
    fileDiarization: false,
    nemoTranscriptionControls: true,
    realtime: true,
    serverLoadedModel: true,
    vllmTranscriptionEvents: false,
    cleanupOutputLimit: false,
    cleanupDisableReasoning: false,
    fileStreaming: false,
    typedTranscriptionEvents: false,
    legacyTranscriptionSegments: false,
    languageHint: true,
    voiceDiscovery: false,
    speechInstructions: false,
    speechLanguage: false,
    speechSpeed: false,
    transcriptionPrompt: false,
    transcriptionHotwords: false,
    transcriptionTemperature: false,
  },
};
const parakeet: Profile = {
  ...nemotron,
  id: ID.ParakeetTDT,
  name: "Parakeet v3",
  realtimeLanguageHint: false,
  languages: [{ code: "auto", label: "Automatic detection" }],
  capabilities: {
    ...nemotron.capabilities,
    realtime: false,
    languageHint: false,
  },
};

/** UI boundary fixture only; no native installation or inference acceptance. */
export function createRuntimeFixture(
  supported: boolean,
  preferencesChanged: (
    instances: Instance[],
    providers: ProviderDescriptor[],
  ) => void,
  ready = true,
  providerID = ProviderID.NeMoSpeechCPP,
  instanceName = "Local speech",
) {
  const macOS = new URLSearchParams(location.search).has("runtime-macos");
  const backends = macOS ? ["cpu", "metal"] : ["cpu", "cuda"];
  const combined = new URLSearchParams(location.search).has("runtime-combined");
  let models: Model[] = [
    {
      id: "nemotron-3.5",
      name: "Nemotron 3.5 Streaming",
      description: "Multilingual speech recognition with realtime dictation.",
      sizeBytes: 0,
      installed: false,
      recommended: true,
      updateAvailable: false,
      requiresUpdate: false,
      realtime: true,
      profile: "nemotron-3.5-streaming",
      behavior: nemotron,
      contracts: [Role.Transcription, Role.Realtime].map((role) => ({
        role,
        compatibilityProfile: CompatibilityID.NeMoSpeechV1,
        modelProfile: ID.Nemotron35,
        behavior: nemotron,
      })),
    },
    {
      id: "parakeet-tdt",
      name: "Parakeet TDT v3",
      description: "Multilingual completed speech recognition.",
      sizeBytes: 0,
      installed: false,
      recommended: false,
      updateAvailable: false,
      requiresUpdate: false,
      realtime: false,
      profile: "parakeet-tdt-v3",
      behavior: parakeet,
      contracts: [
        {
          role: Role.Transcription,
          compatibilityProfile: CompatibilityID.NeMoSpeechV1,
          modelProfile: ID.ParakeetTDT,
          behavior: parakeet,
        },
      ],
    },
  ];
  if (new URLSearchParams(location.search).has("runtime-diarization")) {
    models = structuredClone(models);
    for (const model of models) {
      for (const contract of model.contracts ?? []) {
        if (contract.role === Role.Transcription)
          contract.behavior.capabilities.fileDiarization = true;
      }
    }
    const base = models[1];
    for (const speaker of [
      {
        id: "nemotron-3-diarization",
        profile: ID.Nemotron3Diarization,
        name: "Nemotron 3 Diarization",
        description:
          "Optional speaker labels for up to eight speakers on audio files.",
        sizeBytes: 107_012_128,
        maxSpeakers: 8,
      },
      {
        id: "sortformer",
        profile: ID.Sortformer,
        name: "Streaming Sortformer v2",
        description:
          "Optional speaker labels for up to four speakers on audio files.",
        sizeBytes: 147_075_776,
        maxSpeakers: 4,
      },
    ]) {
      const { id, profile, name, description, sizeBytes, maxSpeakers } =
        speaker;
      const behavior = {
        ...parakeet,
        id: profile,
        name,
        description,
        maxSpeakers,
      };
      models.push({
        ...base,
        id,
        name,
        description,
        sizeBytes,
        recommended: maxSpeakers === 8,
        profile,
        behavior,
        contracts: [
          {
            role: Role.Diarization,
            compatibilityProfile: CompatibilityID.NeMoSpeechV1,
            modelProfile: profile,
            behavior,
          },
        ],
      });
    }
  }
  if (combined) {
    const magpie: Profile = {
      ...parakeet,
      id: ID.MagpieTTS,
      name: "Magpie TTS Multilingual",
      languages: [
        { code: "en-US", label: "English" },
        { code: "fr-FR", label: "French" },
        { code: "ja-JP", label: "Japanese" },
      ],
      voices: ["John", "Sofia", "Aria", "Jason", "Leo"],
      capabilities: {
        ...parakeet.capabilities,
        nemoTranscriptionControls: false,
        voiceDiscovery: true,
        speechLanguage: true,
      },
    };
    models.push({
      id: "magpie-tts",
      name: "Magpie TTS Multilingual",
      description: "Speech generation in the same runtime.",
      sizeBytes: 560_982_368,
      installed: false,
      recommended: false,
      updateAvailable: false,
      requiresUpdate: false,
      realtime: false,
      profile: ID.MagpieTTS,
      behavior: magpie,
      contracts: [
        {
          role: Role.Speech,
          compatibilityProfile: CompatibilityID.NeMoSpeechV1,
          modelProfile: ID.MagpieTTS,
          behavior: magpie,
        },
      ],
    });
  }
  const ggml = providerID !== ProviderID.NeMoSpeechCPP;
  if (ggml) {
    const llama = providerID === ProviderID.LlamaCPP;
    const behavior = {
      ...parakeet,
      id: llama ? ID.S1Mini : ID.Generic,
      name: llama ? "S1-mini" : "Whisper Small",
    };
    models = [
      {
        ...models[0],
        id: llama ? "s1-mini" : "whisper-small",
        name: behavior.name,
        description: "Downloaded GGML model for browser interaction tests.",
        realtime: false,
        profile: behavior.id,
        behavior,
        contracts: [
          {
            role: llama ? Role.PostProcessing : Role.Transcription,
            compatibilityProfile: llama
              ? CompatibilityID.LlamaCPP
              : CompatibilityID.WhisperCPP,
            modelProfile: behavior.id,
            behavior,
          },
        ],
      },
    ];
  }
  // Source fixtures exercise presentation/ownership only; Go tests verify real pins.
  const upstream =
    providerID === ProviderID.NeMoSpeechCPP
      ? "NVIDIA/NeMo-Speech.cpp"
      : `ggml-org/${providerID === ProviderID.LlamaCPP ? "llama.cpp" : "whisper.cpp"}`;
  const repository =
    providerID === ProviderID.LlamaCPP
      ? "superwhisper/s1-mini-GGUF"
      : "ggerganov/whisper.cpp";
  models = models.map((model) => ({
    ...model,
    source: {
      acquisitionMethod: ggml
        ? ModelAcquisitionMethod.FreehandHuggingFace
        : ModelAcquisitionMethod.NeMoModelManager,
      metadataOrigin: ggml
        ? "freehand_pinned_catalog"
        : "nemo_release_model_index",
      repository: ggml ? repository : "fixture-index-repository",
      repositoryURL: ggml ? `https://huggingface.co/${repository}` : undefined,
      revision: "fixture-revision",
      filename: `${model.id}.bin`,
      sha256: "fixture-checksum",
    },
  }));
  const providers: ProviderDescriptor[] = [
    {
      id: providerID,
      name:
        providerID === ProviderID.LlamaCPP
          ? "llama.cpp"
          : providerID === ProviderID.WhisperCPP
            ? "whisper.cpp"
            : "NeMo-Speech.cpp",
      version: "0.1.0",
      supported,
      backends: supported ? backends : [],
      models,
      source: {
        repositoryURL: `https://github.com/${upstream}`,
        releaseURL: `https://github.com/${upstream}/releases/tag/fixture-release`,
        artifacts: backends.map((backend) => ({
          os: macOS ? "darwin" : "windows",
          architecture: macOS ? "arm64" : "amd64",
          backend,
          filename: `fixture-${backend}.zip`,
          url: `https://github.com/${upstream}/releases/download/fixture-release/fixture-${backend}.zip`,
          sha256: "fixture-checksum",
          sizeBytes: 1024,
        })),
      },
    },
  ];
  const initial = (instance: Instance): InstanceStatus => ({
    instance,
    activeModel: "",
    status: {
      acquisition: { phase: "", bytes: 0, totalBytes: 0 },
      operation: { id: 0, kind: "", model: "", outcome: "", error: "" },
      supported,
      state: "not_installed",
      enabled: false,
      realtime: false,
      selectedModel: instance.model,
      selectedSpeechModel: instance.speechModel,
      backend: "",
      version: "",
      progress: -1,
      updateAvailable: false,
      phase: "",
      error: "",
      models: structuredClone(models),
    },
  });
  let rows: InstanceStatus[] = ready
    ? [
        initial({
          id: ggml ? `${providerID}-default` : "nemo-default",
          name: instanceName,
          provider: providers[0].id,
          model: models[0].id,
          speechModel: combined ? "magpie-tts" : "",
          autoStart: false,
        }),
      ]
    : [];
  if (ready)
    rows[0] = {
      ...rows[0],
      activeModel: models[0].id,
      status: {
        ...rows[0].status,
        state: combined ? "stopped" : "running",
        backend: "cpu",
        version: "0.1.0",
        models: models.map((m) => ({
          ...m,
          installed:
            !(combined && m.id === "magpie-tts") && !m.behavior?.maxSpeakers,
        })),
      },
    };
  if (ready && new URLSearchParams(location.search).has("runtime-starting")) {
    rows[0].activeModel = "";
    rows[0].status = {
      ...rows[0].status,
      state: "starting",
      phase: "startup",
      operation: {
        id: 1,
        kind: "startup",
        model: "",
        outcome: "running",
        error: "",
      },
      startupProgress: {
        phase: "loading_warming",
        startedAt: Date.now() - 3000,
      },
    };
  }
  const preferences = () =>
    preferencesChanged(
      structuredClone(rows.map((r) => r.instance)),
      structuredClone(providers),
    );
  preferences();
  const calls: string[] = [];
  const downloading = new Map<string, string>();
  let holdRemoval = false;
  let removal:
    | { acknowledge: () => void; complete: (success: boolean) => void }
    | undefined;
  const performRemoval = (id: string, kind: string, work: () => void) => {
    if (!holdRemoval) {
      work();
      return Promise.resolve();
    }
    return new Promise<void>((resolve, reject) => {
      let acknowledged = false;
      let sequence = 0;
      removal = {
        acknowledge: () => {
          acknowledged = true;
          sequence = ++operationID;
          change(id, {
            phase: kind,
            operation: {
              id: sequence,
              kind,
              model: "",
              error: "",
              outcome: "running",
            },
          });
          resolve();
        },
        complete: (success) => {
          if (success) work();
          if (acknowledged) {
            change(id, {
              phase: "",
              operation: {
                id: sequence,
                kind,
                model: "",
                outcome: success ? "succeeded" : "failed",
                error: success ? "" : "Fixture removal failed. Try again.",
              },
            });
          } else if (success) resolve();
          else reject(new Error("Fixture removal failed"));
        },
      };
    });
  };
  let failStop = false;
  let failCancel = false;
  let holdLifecycle = false;
  const lifecycle = new Map<
    string,
    { kind: "start" | "stop" | "restart"; acknowledge: () => void }
  >();
  let operationID = 0;
  let publish: (row: InstanceStatus) => void = () => {};
  const get = (id: string) => {
    const row = rows.find((r) => r.instance.id === id);
    if (!row) throw new Error("Unknown fixture instance");
    return row;
  };
  const change = (id: string, patch: Partial<Status>) => {
    const row = get(id);
    row.status = { ...row.status, ...patch };
    row.activeModel = row.status.state === "running" ? row.instance.model : "";
    row.activeSpeechModel =
      row.status.state === "running" ? row.instance.speechModel : "";
    publish(structuredClone(row));
  };
  const runLifecycle = (id: string, kind: "start" | "stop" | "restart") => {
    if (!holdLifecycle) {
      change(id, {
        state: kind === "stop" ? "stopped" : "running",
        phase: "",
        progress: -1,
      });
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      lifecycle.set(id, {
        kind,
        acknowledge: () => {
          change(id, {
            state: kind === "start" ? "starting" : "stopping",
            phase: kind,
            progress: -1,
            updateAvailable: false,
            error: "",
            operation: {
              id: ++operationID,
              kind,
              model: "",
              outcome: "running",
              error: "",
            },
          });
          resolve();
        },
      });
    });
  };
  const service: ManagedRuntimeService = {
    GetInstances: async () => structuredClone(rows),
    GetProviders: async () => structuredClone(providers),
    GetBinaryOptions: async ({ provider }) => {
      calls.push(`GetBinaryOptions:${provider}`);
      const cpuOnly = new URLSearchParams(location.search).has(
        "runtime-cpu-only",
      );
      return {
        provider,
        os: macOS ? "darwin" : "windows",
        architecture: macOS ? "arm64" : "amd64",
        supported: true,
        recommendedBackend: cpuOnly ? "cpu" : macOS ? "metal" : "cuda",
        reason: cpuOnly
          ? "No compatible NVIDIA GPU is available; CPU is recommended."
          : macOS
            ? "Apple Silicon GPU available."
            : "Compatible NVIDIA GPU detected.",
        options: backends.map((backend) => ({
          backend,
          supported: true,
          available: !cpuOnly || backend === "cpu",
          reason:
            cpuOnly && backend !== "cpu"
              ? "No compatible GPU available"
              : "Available",
        })),
      };
    },
    OpenProcessOutput: async ({ instanceID }) => {
      calls.push(`OpenProcessOutput:${instanceID}`);
    },
    SetInstance: async (instance) => {
      calls.push(`SetInstance:${instance.id}`);
      const old = rows.find((r) => r.instance.id === instance.id);
      const row = old ?? initial(instance);
      row.status.selectedModel = instance.model;
      row.status.selectedSpeechModel = instance.speechModel;
      row.status.selectedDiarizationModel = instance.diarizationModel;
      if (
        old &&
        (old.instance.model !== instance.model ||
          old.instance.speechModel !== instance.speechModel ||
          old.instance.diarizationModel !== instance.diarizationModel)
      ) {
        row.status.state = "stopped";
        row.activeModel = "";
        row.activeSpeechModel = "";
      }
      row.instance = structuredClone(instance);
      if (!old) rows.push(row);
      preferences();
      publish(structuredClone(row));
    },
    DeleteInstance: async ({ instanceID }) => {
      calls.push(`DeleteInstance:${instanceID}`);
      await performRemoval(instanceID, "delete", () => {
        rows = rows.filter((r) => r.instance.id !== instanceID);
        preferences();
      });
    },
    Install: async ({ instanceID }) => {
      calls.push(`Install:${instanceID}`);
      change(instanceID, {
        state: "installed",
        backend: "cpu",
        version: "0.1.0",
      });
    },
    InstallBackend: async ({ instanceID, backend }) => {
      calls.push(`InstallBackend:${instanceID}:${backend}`);
      if (get(instanceID).status.state === "running")
        throw new Error("Stop the runtime before changing its binary");
      change(instanceID, { state: "installed", backend });
    },
    Start: async ({ instanceID }) => {
      calls.push(`Start:${instanceID}`);
      await runLifecycle(instanceID, "start");
    },
    Stop: async ({ instanceID }) => {
      calls.push(`Stop:${instanceID}`);
      if (failStop) {
        failStop = false;
        throw new Error("Fixture stop failure");
      }
      await runLifecycle(instanceID, "stop");
    },
    Restart: async ({ instanceID }) => {
      calls.push(`Restart:${instanceID}`);
      if (failStop) {
        failStop = false;
        throw new Error("Fixture stop failure");
      }
      await runLifecycle(instanceID, "restart");
    },
    Cancel: async ({ instanceID }) => {
      calls.push(`Cancel:${instanceID}`);
      if (failCancel) {
        failCancel = false;
        throw new Error("Fixture cancellation failure");
      }
      lifecycle.delete(instanceID);
      downloading.delete(instanceID);
      change(instanceID, {
        state: "installed",
        phase: "",
        progress: -1,
        operation: {
          ...get(instanceID).status.operation,
          outcome: "cancelled",
        },
      });
    },
    RefreshCatalog: async ({ instanceID }) => {
      calls.push(`RefreshCatalog:${instanceID}`);
    },
    Remove: async ({ instanceID }) => {
      calls.push(`Remove:${instanceID}`);
      await performRemoval(instanceID, "remove", () =>
        change(instanceID, {
          state: "not_installed",
          backend: "",
          version: "",
          models:
            get(instanceID).status.models?.map((m) => ({
              ...m,
              installed: false,
            })) ?? [],
        }),
      );
    },
    DownloadModel: async ({ instanceID, model }) => {
      calls.push(`DownloadModel:${instanceID}:${model}`);
      downloading.set(instanceID, model);
      change(instanceID, {
        state: "installing",
        phase: "download",
        progress: 0,
        operation: {
          id: ++operationID,
          kind: "download",
          model,
          outcome: "running",
          error: "",
        },
        acquisition: {
          phase: "downloading",
          bytes: 0,
          totalBytes: 1_000_000_000,
        },
      });
    },
    RemoveModel: async ({ instanceID, model }) => {
      calls.push(`RemoveModel:${instanceID}:${model}`);
      await performRemoval(instanceID, "remove_model", () =>
        change(instanceID, {
          state: "installed",
          models:
            get(instanceID).status.models?.map((m) =>
              m.id === model ? { ...m, installed: false } : m,
            ) ?? [],
        }),
      );
    },
  };
  const control = {
    holdRemoval: () => {
      holdRemoval = true;
    },
    acknowledgeRemoval: () => {
      if (!removal) throw new Error("No pending removal");
      removal.acknowledge();
    },
    completeRemoval: (success: boolean) => {
      if (!removal) throw new Error("No pending removal");
      const pending = removal;
      removal = undefined;
      pending.complete(success);
    },
    holdLifecycle: () => {
      holdLifecycle = true;
    },
    acknowledgeLifecycle: (id: string) => {
      const operation = lifecycle.get(id);
      if (!operation) throw new Error("No pending fixture lifecycle operation");
      operation.acknowledge();
    },
    finishLifecycle: (
      id: string,
      outcome: "succeeded" | "failed" = "succeeded",
    ) => {
      const operation = lifecycle.get(id);
      if (!operation) throw new Error("No pending fixture lifecycle operation");
      const error =
        outcome === "failed"
          ? "Runtime could not start. Check setup and try again."
          : "";
      change(id, {
        state:
          outcome === "failed"
            ? "error"
            : operation.kind === "stop"
              ? "stopped"
              : "running",
        phase: "",
        startupProgress: undefined,
        error,
        operation: { ...get(id).status.operation, outcome, error },
      });
      lifecycle.delete(id);
    },
    calls,
    change,
    useWhisperVariantCatalog: () => {
      if (providerID !== ProviderID.WhisperCPP)
        throw new Error("Whisper variants require the Whisper fixture");
      const template = models[0];
      // Known family names exercise presentation only; these are not download pins.
      const variants = [
        [
          "tiny",
          "Whisper Tiny",
          "Multilingual model for lightweight completed transcription.",
        ],
        [
          "tiny.en-q5_1",
          "Whisper Tiny English Q5_1",
          "English-only Q5_1 variant with a smaller download and memory footprint.",
        ],
        [
          "base",
          "Whisper Base",
          "Multilingual baseline for completed transcription, balancing size and accuracy.",
        ],
        [
          "base-q8_0",
          "Whisper Base Q8_0",
          "Multilingual Q8_0 variant with reduced model size.",
        ],
        [
          "base.en-q5_1",
          "Whisper Base English Q5_1",
          "English-only Q5_1 variant with reduced model size.",
        ],
        [
          "small",
          "Whisper Small",
          "Multilingual model with more capacity than Base.",
        ],
        [
          "small.en",
          "Whisper Small English",
          "English-only model for completed transcription.",
        ],
        [
          "large-v3-turbo-q8_0",
          "Whisper Large v3 Turbo Q8_0",
          "Multilingual Turbo Q8_0 variant with faster decoding than the full Large model.",
        ],
      ];
      models = variants.map(([id, name, description], index) => ({
        ...template,
        id,
        name,
        description,
        recommended: id === "base",
        updateAvailable: false,
        requiresUpdate: false,
        installed: false,
        sizeBytes: 75_000_000 * (index + 1),
        source: template.source
          ? { ...template.source, filename: `ggml-${id}.bin` }
          : undefined,
      }));
      providers[0].models = structuredClone(models);
      for (const row of rows.filter(
        (item) => item.instance.provider === providerID,
      )) {
        row.instance.model = "base";
        change(row.instance.id, {
          selectedModel: "base",
          models: models.map((model) => ({
            ...model,
            installed: ready && model.id === "base",
          })),
        });
      }
      preferences();
    },
    failNextStop: () => {
      failStop = true;
    },
    failNextCancel: () => {
      failCancel = true;
    },
    addDuplicate: (id: string) => {
      const duplicate = structuredClone(rows[0]);
      duplicate.instance.id = id;
      duplicate.instance.name = "Duplicate speech";
      duplicate.status.state = "stopped";
      duplicate.activeModel = "";
      rows.push(duplicate);
      preferences();
      publish(structuredClone(duplicate));
    },
    addSecondProvider: () => {
      const provider = structuredClone(providers[0]);
      provider.id = ProviderID.WhisperCPP;
      provider.name = "Second speech provider";
      providers.push(provider);
      const row = structuredClone(rows[0]);
      row.instance.id = "other-speech";
      row.instance.provider = provider.id;
      row.instance.name = provider.name;
      rows.push(row);
      preferences();
      publish(structuredClone(row));
    },
    snapshot: () => structuredClone(rows),
    removeInstance: (instanceID: string) => {
      rows = rows.filter((row) => row.instance.id !== instanceID);
      preferences();
    },
    finishDownload: (instanceID: string) => {
      const model = downloading.get(instanceID);
      if (!model) throw new Error("No pending fixture download");
      change(instanceID, {
        state: "installed",
        operation: {
          ...get(instanceID).status.operation,
          outcome: "succeeded",
        },
        phase: "",
        progress: -1,
        models:
          get(instanceID).status.models?.map((m) =>
            m.id === model ? { ...m, installed: true } : m,
          ) ?? [],
      });
      downloading.delete(instanceID);
    },
  };
  return {
    service,
    providers,
    control,
    subscribe: (callback: (row: InstanceStatus) => void) => {
      publish = callback;
    },
  };
}
declare global {
  interface Window {
    testRuntime: ReturnType<typeof createRuntimeFixture>["control"];
  }
}
