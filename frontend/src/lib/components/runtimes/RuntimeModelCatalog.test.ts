import { describe, expect, it, vi } from "vitest";
import { render } from "svelte/server";
import {
  ProviderID,
  type Model,
  type InstanceStatus,
} from "$bindings/managedruntime";
import { Role, ID as CompatibilityID } from "$bindings/compatibility";
import { ID } from "$bindings/modelprofile";
import { settings } from "$lib/stores/session-fixtures";
import { runtimePresentation } from "$lib/utils/managedRuntime";
import RuntimeModelCatalog from "./RuntimeModelCatalog.svelte";

describe("unavailable runtime model catalog", () => {
  it("keeps browsing read-only and never recommends installing an unsupported runtime", () => {
    const model: Model = {
      id: "small",
      name: "Whisper Small",
      description: "Completed transcription",
      sizeBytes: 1,
      installed: false,
      recommended: true,
      updateAvailable: false,
      requiresUpdate: false,
      realtime: false,
      profile: "generic",
      contracts: [],
    };
    const action = vi.fn();
    const html = render(RuntimeModelCatalog, {
      props: {
        models: [model],
        row: undefined,
        entry: {
          id: ProviderID.WhisperCPP,
          name: "whisper.cpp",
          version: "fixture",
          supported: false,
          unavailableReason: "No managed macOS binary is available.",
          backends: [],
          models: [model],
        },
        installed: false,
        locked: false,
        busy: false,
        cancelling: false,
        view: runtimePresentation(undefined),
        onRefresh: action,
        onUse: action,
        onRemove: action,
        onCancel: action,
        onDisableSpeech: action,
      },
    }).body;
    // Only disclosures remain: nothing here can download, choose or refresh.
    const buttons = html.match(/<button\b[^>]*>/g) ?? [];
    expect(buttons.filter((button) => !/aria-expanded=/.test(button))).toEqual(
      [],
    );
    // Models are a named section, separate from the surrounding runtime settings.
    const headingID = /<section[^>]*aria-labelledby="([^"]+)"/.exec(html)?.[1];
    expect(headingID).toBeDefined();
    expect(html).toContain(`<h3 id="${headingID}"`);
    // Family and model disclosure controls keep separate, connected children.
    const family = buttons.find((button) =>
      button.includes('aria-expanded="true"'),
    );
    const details = buttons.find((button) =>
      button.includes('aria-expanded="false"'),
    );
    const familyID = /aria-controls="([^"]+)"/.exec(family ?? "")?.[1];
    const detailsID = /aria-controls="([^"]+)"/.exec(details ?? "")?.[1];
    expect(familyID).toBeDefined();
    expect(detailsID).toBeDefined();
    expect(familyID).not.toEqual(detailsID);
    expect(html).toContain(`id="${familyID}"`);
    expect(html).toContain(`id="${detailsID}" hidden`);
    expect(action).not.toHaveBeenCalled();
  });
});

it.each(["stopped", "running"])(
  "offers to turn the speech model off while %s, but only once it is stopped",
  (state) => {
    const model: Model = {
      id: "magpie-tts",
      name: "Magpie",
      description: "Speech synthesis",
      sizeBytes: 1,
      installed: true,
      recommended: false,
      updateAvailable: false,
      requiresUpdate: false,
      realtime: false,
      profile: ID.MagpieTTS,
      contracts: [
        {
          role: Role.Speech,
          compatibilityProfile: CompatibilityID.NeMoSpeechV1,
          modelProfile: ID.MagpieTTS,
          behavior: settings.modelProfiles.speech![0],
        },
      ],
    };
    const row: InstanceStatus = {
      instance: {
        id: "nemo",
        name: "NeMo",
        provider: ProviderID.NeMoSpeechCPP,
        model: "asr",
        speechModel: model.id,
        autoStart: false,
      },
      activeModel: "",
      status: {
        acquisition: { phase: "", bytes: 0, totalBytes: 0 },
        operation: { id: 0, kind: "", model: "", outcome: "", error: "" },
        supported: true,
        state,
        enabled: true,
        selectedModel: "asr",
        selectedSpeechModel: model.id,
        realtime: false,
        backend: "cpu",
        version: "fixture",
        progress: 0,
        updateAvailable: false,
        phase: "",
        error: "",
        models: [model],
      },
    };
    const action = vi.fn();
    const html = render(RuntimeModelCatalog, {
      props: {
        models: [model],
        row,
        entry: {
          id: ProviderID.NeMoSpeechCPP,
          name: "NeMo",
          version: "fixture",
          supported: true,
          backends: [],
          models: [model],
        },
        installed: true,
        locked: false,
        busy: false,
        cancelling: false,
        view: runtimePresentation(row.status),
        onRefresh: action,
        onUse: action,
        onRemove: action,
        onCancel: action,
        onDisableSpeech: action,
      },
    }).body;
    const disable = (html.match(/<button\b[^>]*>/g) ?? []).find((button) =>
      button.includes('data-action="disable-speech"'),
    );
    expect(disable).toBeDefined();
    expect(/\sdisabled(?:\s|=|>)/.test(disable!)).toBe(state === "running");
    expect(action).not.toHaveBeenCalled();
  },
);
