// One running local engine and a calm computer, for the website's pictures.
import { ID as CompatibilityID, Role } from "$bindings/compatibility";
import {
  ProviderID,
  type InstanceStatus,
  type Model,
  type ProviderDescriptor,
} from "$bindings/managedruntime";
import { ID, type Profile } from "$bindings/modelprofile";
import { CPUState, type Snapshot } from "$bindings/resources";
import type { ManagedRuntimeService } from "$lib/stores/managed-runtime.svelte";
import type { ResourceService } from "$lib/stores/resources.svelte";

const nemotron = {
  id: ID.Nemotron35,
  name: "Nemotron 3.5 ASR streaming",
  languages: [
    { code: "auto", label: "Automatic detection" },
    { code: "en-US", label: "English (United States)" },
  ],
  capabilities: {
    fileDiarization: true,
    nemoTranscriptionControls: true,
    realtime: true,
    languageHint: true,
  },
} as Profile;
const magpie = {
  id: ID.MagpieTTS,
  name: "MagpieTTS Multilingual 357M",
  languages: [
    { code: "en-US", label: "English" },
    { code: "fr-FR", label: "French" },
  ],
  voices: ["John", "Sofia", "Aria", "Jason", "Leo"],
  capabilities: { voiceDiscovery: true, speechLanguage: true },
} as Profile;

const model = (id: string, behavior: Profile, roles: Role[]) =>
  ({
    id,
    name: behavior.name,
    installed: true,
    behavior,
    profile: behavior.id,
    contracts: roles.map((role) => ({
      role,
      compatibilityProfile: CompatibilityID.NeMoSpeechV1,
      modelProfile: behavior.id,
      behavior,
    })),
  }) as Model;
const models = [
  model("nemotron-3.5", nemotron, [Role.Transcription, Role.Realtime]),
  model("magpie-tts", magpie, [Role.Speech]),
];

export const profiles = {
  transcription: [nemotron],
  speech: [magpie],
};
export const engine = {
  instance: {
    id: "nemo-default",
    name: "NeMo-Speech.cpp",
    provider: ProviderID.NeMoSpeechCPP,
    model: "nemotron-3.5",
    speechModel: "magpie-tts",
    autoStart: false,
  },
  activeModel: "nemotron-3.5",
  activeSpeechModel: "magpie-tts",
  status: {
    acquisition: { phase: "", bytes: 0, totalBytes: 0 },
    operation: { id: 0, kind: "", model: "", outcome: "", error: "" },
    supported: true,
    state: "running",
    enabled: true,
    selectedModel: "nemotron-3.5",
    selectedSpeechModel: "magpie-tts",
    backend: "cuda",
    progress: -1,
    phase: "",
    error: "",
    models,
  },
} as InstanceStatus;
const provider = {
  id: ProviderID.NeMoSpeechCPP,
  name: "NeMo-Speech.cpp",
  supported: true,
  backends: ["cpu", "cuda"],
  models,
} as ProviderDescriptor;

export const runtime = {
  GetInstances: async () => [structuredClone(engine)],
  GetProviders: async () => [structuredClone(provider)],
} as unknown as ManagedRuntimeService;

export const resources: ResourceService = {
  Current: async () =>
    ({
      sampledAt: Date.now(),
      cpuState: CPUState.CPUReady,
      cpuPercent: 8,
      memoryAvailable: true,
      memoryTotalBytes: 16 * 1024 ** 3,
      memoryAvailableBytes: 8 * 1024 ** 3,
      gpus: [
        {
          name: "NVIDIA GPU",
          utilizationAvailable: true,
          utilizationPercent: 12,
          memoryAvailable: true,
          memoryUsedBytes: 3 * 1024 ** 3,
          memoryTotalBytes: 12 * 1024 ** 3,
          sharedMemoryAvailable: false,
          sharedMemoryUsedBytes: 0,
          unifiedMemory: false,
        },
      ],
    }) as Snapshot,
};
