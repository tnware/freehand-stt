import { describe, expect, it } from "vitest";
import { createRawSnippet } from "svelte";
import { render } from "svelte/server";
import {
  ProviderID,
  type InstanceStatus,
  type ProviderDescriptor,
} from "$bindings/managedruntime";
import { Role, ID as BackendID } from "$bindings/compatibility";
import { ID } from "$bindings/modelprofile";
import { Purpose } from "$bindings/savedconnection";
import { settings } from "$lib/stores/session-fixtures";
import { appReadiness } from "$lib/utils/readiness";
import ReadinessPanel from "./ReadinessPanel.svelte";

const provider: ProviderDescriptor = {
  id: ProviderID.NeMoSpeechCPP,
  name: "NeMo-Speech.cpp",
  supported: true,
  version: "0.1.0",
  backends: ["cpu"],
  models: [
    {
      id: "model",
      name: "Selected local model",
      description: "Fixture",
      sizeBytes: 0,
      installed: false,
      recommended: true,
      updateAvailable: false,
      requiresUpdate: false,
      realtime: false,
      profile: ID.Generic,
      contracts: [
        {
          role: Role.Transcription,
          compatibilityProfile: BackendID.NeMoSpeechV1,
          modelProfile: ID.Generic,
          behavior: settings.modelProfiles.transcription![0],
        },
      ],
    },
  ],
};
const instance: InstanceStatus = {
  instance: {
    id: "existing",
    name: "Existing speech",
    provider: provider.id,
    model: "model",
    autoStart: false,
  },
  activeModel: "",
  status: {
    supported: true,
    state: "installed",
    enabled: false,
    selectedModel: "model",
    realtime: false,
    backend: "cpu",
    version: "0.1.0",
    progress: -1,
    updateAvailable: false,
    phase: "",
    error: "",
    operation: { id: 0, kind: "", model: "", outcome: "", error: "" },
    acquisition: { phase: "", bytes: 0, totalBytes: 0 },
    models: provider.models,
  },
};
function view(
  config = structuredClone(settings),
  row = structuredClone(instance),
  options: { settingUp?: boolean } = {},
) {
  config.setupCompleted = false;
  const readiness = appReadiness(
    config,
    null,
    [{ id: "default", name: "Microphone", default: true }],
    false,
    "voice",
    row,
  );
  return render(ReadinessPanel, {
    props: {
      readiness,
      local: "available",
      localSetup: createRawSnippet(() => ({
        render: () => `<div data-local-setup></div>`,
      })),
      ...options,
      serverSetup: createRawSnippet(() => ({
        render: () => `<div data-server-setup></div>`,
      })),
      onTestConnection: () => {},
      onComplete: () => {},
      onDismiss: () => {},
      onOpenSettings: () => {},
    },
  }).body;
}

describe("first-run setup page", () => {
  it("leads with choosing a local model and offers a server second", () => {
    const config = structuredClone(settings);
    config.savedConnections = { entries: [], selected: {} };
    config.voiceTranscription.baseURL = "";
    config.voiceTranscription.model = "";
    const html = view(config);
    expect(html).toContain("data-local-setup");
    expect(html).toContain('data-step="connect-server"');
    expect(html).not.toContain('data-step="next"');
  });

  it("shows only the progress while a local model is being set up", () => {
    const config = structuredClone(settings);
    config.savedConnections = { entries: [], selected: {} };
    const html = view(config, undefined, { settingUp: true });
    expect(html).toContain("data-local-setup");
    expect(html).not.toContain('data-step="connect-server"');
  });

  it("keeps a selected remote connection needing a model ahead of an unrelated local installation", () => {
    const config = structuredClone(settings);
    config.voiceTranscription.baseURL = "https://remote.example.test/v1";
    config.voiceTranscription.model = "";
    config.savedConnections = {
      selected: { voice: "remote" },
      entries: [
        {
          id: "remote",
          name: "Chosen remote server",
          builtIn: false,
          hasCredential: false,
          uses: [Purpose.Voice],
          details: config.voiceTranscription,
        },
      ],
    };
    const html = view(config);
    expect(html).toContain('data-step="current"');
    expect(html).toContain("Chosen remote server");
    expect(html).not.toContain('data-step="connect-server"');
  });

  it("finishes a selected local model in place instead of sending people elsewhere", () => {
    const config = structuredClone(settings);
    config.voiceTranscription.managedInstanceID = "existing";
    const html = view(config);
    expect(html).toContain("data-local-setup");
    expect(html).not.toContain('data-step="next"');
  });
});
