import { describe, expect, it, vi } from "vitest";
import { CancellablePromise } from "@wailsio/runtime";
import { Action, Purpose } from "$bindings/savedconnection";
import { ID } from "$bindings/compatibility";
import { AuthenticationMode, type Settings } from "$lib/state";
import {
  createEditor,
  settings,
  idle,
  serviceWithStatus,
} from "./session-fixtures";

function configured(): Settings {
  return {
    ...structuredClone(settings),
    savedConnections: {
      selected: { stt: "first", cleanup: "cleanup", speech: "speech" },
      entries: [
        {
          id: "first",
          builtIn: false,
          name: "First",
          uses: [Purpose.Transcription],
          hasCredential: true,
          details: {
            compatibilityProfile: ID.Generic,
            baseURL: settings.baseURL,
            allowInsecureHTTP: false,
            authenticationMode: AuthenticationMode.AuthenticationModeAPIKey,
            healthPath: "",
            headers: {},
          },
        },
      ],
    },
  };
}
const select = {
  action: Action.Select,
  purpose: Purpose.Transcription,
  id: "second",
  name: "",
};

describe("built-in connection ownership", () => {
  function setup() {
    const config = configured();
    const builtin = { ...config.savedConnections.entries![0], builtIn: true };
    config.savedConnections.entries = [builtin];
    const SaveSettings = vi.fn(() => CancellablePromise.resolve(config));
    const { editor } = createEditor(
      serviceWithStatus(() => CancellablePromise.resolve(idle), {
        settings: { SaveSettings },
      }),
    );
    editor.applySettingsSnapshot(config);
    return { editor, builtin, SaveSettings };
  }
  it("does not open an editable or credential-bearing draft for a runtime-owned row", () => {
    const { editor, builtin } = setup();
    editor.beginConnection(builtin);
    expect(editor.connectionDraft).toBeNull();
    expect(editor.dirty).toBe(false);
  });
  it("allows selecting a built-in without creating another connection", async () => {
    const { editor, builtin, SaveSettings } = setup();
    expect(
      await editor.changeConnection({
        action: Action.Select,
        id: builtin.id,
        purpose: Purpose.Transcription,
        name: "",
      }),
    ).toBe(true);
    expect(SaveSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        connectionChange: expect.objectContaining({
          action: Action.Select,
          id: builtin.id,
        }),
      }),
    );
  });
});

describe("saved connection editor", () => {
  it("only marks changed connection fields or credential intent as dirty", () => {
    const { editor } = createEditor(
      serviceWithStatus(() => CancellablePromise.resolve(idle)),
    );
    editor.applySettingsSnapshot(configured());
    editor.beginConnection(editor.applied!.savedConnections.entries![0]);
    expect(editor.dirty).toBe(false);
    const form = editor.connectionDraft!;
    form.name = "Renamed";
    expect(editor.connectionDirty).toBe(true);
    form.name = "First";
    expect(editor.connectionDirty).toBe(false);
    form.uses.push(Purpose.Speech);
    expect(editor.connectionDirty).toBe(true);
    form.uses.pop();
    form.details.baseURL += "/changed";
    expect(editor.connectionDirty).toBe(true);
    form.details.baseURL = settings.baseURL;
    expect(editor.connectionDirty).toBe(false);
    form.credentialDraft = "transient-canary";
    expect(editor.dirty).toBe(true);
    form.credentialDraft = "";
    form.clearCredential = true;
    expect(editor.dirty).toBe(true);
    form.clearCredential = false;
    expect(editor.dirty).toBe(false);
    editor.cancelConnectionEdit();
    editor.beginConnection();
    expect(editor.dirty).toBe(false);
    editor.connectionDraft!.name = "New";
    expect(editor.dirty).toBe(true);
    editor.cancelConnectionEdit();
    expect(editor.connectionDraft).toBeNull();
    expect(editor.dirty).toBe(false);
  });
  it("saves edits first, then switches", async () => {
    const SaveSettings = vi.fn((request: { settings: Settings }) =>
      CancellablePromise.resolve({ ...configured(), ...request.settings }),
    );
    const { editor } = createEditor(
      serviceWithStatus(() => CancellablePromise.resolve(idle), {
        settings: { SaveSettings: SaveSettings as never },
      }),
    );
    editor.applySettingsSnapshot(configured());
    editor.draft!.language = "ja";
    expect(await editor.changeConnection(select)).toBe(true);
    expect(SaveSettings.mock.calls).toMatchObject([
      [{ settings: { language: "ja" } }],
      [{ settings: { language: "ja" }, connectionChange: select }],
    ]);
  });
  it("does not switch when the edits before it are refused", async () => {
    const SaveSettings = vi.fn(() =>
      CancellablePromise.reject(new Error("refused")),
    );
    const { editor } = createEditor(
      serviceWithStatus(() => CancellablePromise.resolve(idle), {
        settings: { SaveSettings },
      }),
    );
    editor.applySettingsSnapshot(configured());
    editor.draft!.language = "ja";
    expect(await editor.changeConnection(select)).toBe(false);
    expect(SaveSettings).toHaveBeenCalledOnce();
    expect(editor.draft!.language).toBe("ja");
  });
  it("saves an explicit connection draft without activating it or altering the runtime draft", async () => {
    const next = configured();
    const SaveSettings = vi.fn(() => CancellablePromise.resolve(next));
    const { editor } = createEditor(
      serviceWithStatus(() => CancellablePromise.resolve(idle), {
        settings: { SaveSettings },
      }),
    );
    editor.applySettingsSnapshot(configured());
    editor.beginConnection();
    editor.connectionDraft!.name = "Second";
    editor.connectionDraft!.details.baseURL = "https://second.example.test/v1";
    editor.connectionDraft!.credentialDraft = "draft-canary";
    expect(editor.dirty).toBe(true);
    expect(editor.runtimeDirty).toBe(false);
    expect(await editor.saveConnection()).toBe(true);
    expect(SaveSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        connectionChange: expect.objectContaining({
          action: Action.Create,
          name: "Second",
          details: expect.objectContaining({
            baseURL: "https://second.example.test/v1",
          }),
        }),
        connectionCredentialDraft: "draft-canary",
      }),
    );
    expect(editor.connectionDraft).toBeNull();
    expect(editor.applied?.savedConnections.selected?.stt).toBe("first");
  });
  it("keeps the applied connection when a switch fails", async () => {
    const { editor } = createEditor(
      serviceWithStatus(() => CancellablePromise.resolve(idle), {
        settings: {
          SaveSettings: () =>
            CancellablePromise.reject(new Error("fixture failure")),
        },
      }),
    );
    editor.applySettingsSnapshot(configured());
    expect(await editor.changeConnection(select)).toBe(false);
    expect(editor.applied?.savedConnections.selected?.stt).toBe("first");
    expect(editor.saving).toBe(false);
  });
});

describe("task connection creation", () => {
  it.each([
    [Purpose.Voice, [Purpose.Voice, Purpose.Transcription]],
    [Purpose.Transcription, [Purpose.Voice, Purpose.Transcription]],
    [Purpose.Cleanup, [Purpose.Cleanup]],
    [Purpose.Speech, [Purpose.Speech]],
  ])("preselects %s and requests one atomic save", async (purpose, uses) => {
    const next = configured();
    const SaveSettings = vi.fn(() => CancellablePromise.resolve(next));
    const { editor } = createEditor(
      serviceWithStatus(() => CancellablePromise.resolve(idle), {
        settings: { SaveSettings },
      }),
    );
    editor.applySettingsSnapshot(configured());
    editor.beginConnection(undefined, purpose);
    expect(editor.connectionDraft!.uses).toEqual(uses);
    editor.connectionDraft!.name = "New task server";
    editor.connectionDraft!.details.baseURL = "https://new.example.test/v1";
    expect(await editor.saveConnection(purpose)).toBe(true);
    expect(SaveSettings).toHaveBeenCalledTimes(1);
    expect(SaveSettings).toHaveBeenCalledWith(
      expect.objectContaining({
        connectionChange: expect.objectContaining({
          action: Action.Create,
          activateFor: purpose,
          uses,
        }),
      }),
    );
    expect(editor.connectionDraft).toBeNull();
  });
  it("retains a failed new-connection draft and the active selection for retry", async () => {
    const { editor } = createEditor(
      serviceWithStatus(() => CancellablePromise.resolve(idle), {
        settings: {
          SaveSettings: () =>
            CancellablePromise.reject(new Error("fixture save failure")),
        },
      }),
    );
    editor.applySettingsSnapshot(configured());
    editor.beginConnection(undefined, Purpose.Speech);
    editor.connectionDraft!.name = "New speech server";
    expect(await editor.saveConnection(Purpose.Speech)).toBe(false);
    expect(editor.connectionDraft!.name).toBe("New speech server");
    expect(editor.applied!.savedConnections.selected!.speech).toBe("speech");
    editor.cancelConnectionEdit();
    expect(editor.connectionDraft).toBeNull();
  });
});

describe("saving a connection form", () => {
  function editorWith(
    SaveSettings = vi.fn(() => CancellablePromise.resolve(configured())),
  ) {
    const { editor, messages } = createEditor(
      serviceWithStatus(() => CancellablePromise.resolve(idle), {
        settings: { SaveSettings },
      }),
    );
    editor.applySettingsSnapshot(configured());
    return { editor, messages, SaveSettings };
  }
  function lastChange(SaveSettings: ReturnType<typeof vi.fn>) {
    return SaveSettings.mock.lastCall![0].connectionChange;
  }

  it("names an unnamed server and permits HTTP only on this computer", async () => {
    const { editor, SaveSettings } = editorWith();
    editor.beginConnection();
    editor.connectionDraft!.details.baseURL = "http://127.0.0.1:8000/v1";
    await editor.saveConnection();
    expect(lastChange(SaveSettings)).toMatchObject({
      name: "127.0.0.1:8000",
      details: { allowInsecureHTTP: true },
    });
    editor.beginConnection();
    editor.connectionDraft!.details.baseURL = "http://192.168.1.20:8000/v1";
    await editor.saveConnection();
    expect(lastChange(SaveSettings)).toMatchObject({
      name: "192.168.1.20",
      details: { allowInsecureHTTP: false },
    });
  });

  it("enables, selects and sets the model when Voice reuses the file server", async () => {
    const start = configured();
    start.compatibilityProfiles.transcription = [
      {
        ...start.compatibilityProfiles.transcription![0],
        id: ID.Generic,
        available: true,
      },
    ];
    let current = start;
    const SaveSettings = vi.fn(
      (request: {
        settings: Settings;
        connectionChange?: { action: Action; uses?: Purpose[] | null };
      }) => {
        const next = structuredClone(
          $state.snapshot(request.settings),
        ) as Settings;
        const change = request.connectionChange;
        if (change?.action === Action.Update)
          next.savedConnections.entries![0].uses = [...change.uses!];
        if (change?.action === Action.Select)
          next.savedConnections.selected!.voice = "first";
        current = next;
        return CancellablePromise.resolve(next);
      },
    );
    const { editor } = createEditor(
      serviceWithStatus(() => CancellablePromise.resolve(idle), {
        settings: { SaveSettings: SaveSettings as never },
      }),
    );
    editor.applySettingsSnapshot(start);
    expect(await editor.reuseConnection(Purpose.Voice)).toBe(true);
    expect(
      SaveSettings.mock.calls.map(([r]) => r.connectionChange?.action),
    ).toEqual([Action.Update, Action.Select, undefined]);
    expect(current.savedConnections.entries![0].uses).toEqual([
      Purpose.Transcription,
      Purpose.Voice,
    ]);
    expect(current.voiceTranscription.model).toBe(start.model);
  });
});

it("keeps a half-written server and its key when settings change elsewhere", () => {
  const { editor } = createEditor(
    serviceWithStatus(() => CancellablePromise.resolve(idle)),
  );
  editor.applySettingsSnapshot(configured());
  editor.beginConnection(undefined, Purpose.Transcription);
  editor.connectionDraft!.name = "Unfinished server";
  editor.connectionDraft!.credentialDraft = "transient-canary";
  const changed = configured();
  changed.savedConnections.selected!.stt = "other-window";
  changed.model = "other-model";
  editor.applySettingsSnapshot(changed);
  expect(editor.connectionDraft!.name).toBe("Unfinished server");
  expect(editor.connectionDraft!.credentialDraft).toBe("transient-canary");
  expect(editor.applied!.savedConnections.selected!.stt).toBe("other-window");
  expect(editor.draft!.model).toBe("other-model");
});
