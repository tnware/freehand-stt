import { describe, expect, it, vi } from "vitest";
import { CancellablePromise } from "@wailsio/runtime";
import { ID } from "$bindings/compatibility";
import { ID as ModelType } from "$bindings/modelprofile";
import { Action, Purpose, type Change } from "$bindings/savedconnection";
import {
  AuthenticationMode,
  ConnectionErrorKind,
  type ConnectionResult,
} from "$lib/state";
import type { SettingsDTO } from "$bindings/settings";
import {
  createEditor,
  idle,
  serviceWithStatus,
  settings,
} from "./session-fixtures";
import { ServerSetup, serverAddresses } from "./server-setup.svelte";

const answer = (extra: Partial<ConnectionResult> = {}): ConnectionResult =>
  ({
    reachable: true,
    errorKind: ConnectionErrorKind.$zero,
    httpStatus: 200,
    modelIDs: ["whisper-1", "other"],
    ...extra,
  }) as ConnectionResult;
const missing = answer({
  errorKind: ConnectionErrorKind.ConnectionErrorHTTP,
  httpStatus: 404,
  modelIDs: null,
});

function prepare(purpose = Purpose.Voice, answers = [answer()]) {
  const applied = structuredClone(settings) as SettingsDTO;
  applied.savedConnections = { entries: [], selected: {} };
  const editor = {
    applied,
    checks: { record: vi.fn() },
    probeServer: vi.fn(async (..._: unknown[]) => answers.shift() ?? missing),
    changeConnection: vi.fn(async (..._: unknown[]) => true),
    reuseConnection: vi.fn(async (..._: unknown[]) => true),
    modelTypesFor: vi.fn(async (..._: unknown[]): Promise<unknown[]> => []),
    setUpModel: vi.fn(async (..._: unknown[]) => true),
  };
  const setup = new ServerSetup(editor as never, () => purpose);
  return { editor, setup };
}

describe("connecting a server", () => {
  it("saves nothing until the server answers and a model is chosen", async () => {
    const { editor, setup } = prepare();
    setup.address = "https://speech.example/v1";
    setup.apiKey = " key ";
    expect(await setup.connect()).toBe(true);
    expect(setup.models).toEqual(["whisper-1", "other"]);
    expect(await setup.finish()).toBe(false);
    expect(editor.changeConnection).not.toHaveBeenCalled();

    setup.model = "whisper-1";
    expect(await setup.finish()).toBe(true);
    expect(editor.changeConnection).toHaveBeenCalledWith(
      expect.objectContaining({
        action: Action.Create,
        activateFor: Purpose.Voice,
        name: "speech.example",
        details: expect.objectContaining({
          baseURL: "https://speech.example/v1",
          authenticationMode: AuthenticationMode.AuthenticationModeAPIKey,
        }),
      }),
      "key",
    );
    expect(editor.setUpModel).toHaveBeenCalledWith(
      Purpose.Voice,
      "whisper-1",
      null,
    );
    expect(editor.reuseConnection).toHaveBeenCalledWith(Purpose.Transcription);
    expect(setup.apiKey).toBe("");
  });

  it("keeps every answer when its page goes away after the first save", async () => {
    const { editor, setup } = prepare(Purpose.Voice, [
      answer({ modelIDs: ["speech-model"] }),
    ]);
    editor.modelTypesFor.mockResolvedValue([
      { id: ModelType.Generic },
      { id: ModelType.Nemotron35 },
    ]);
    editor.changeConnection.mockImplementation(async () => {
      setup.clear();
      return true;
    });
    setup.address = "https://speech.example/v1";
    await setup.connect();
    setup.type = ModelType.Nemotron35;
    expect(await setup.finish()).toBe(true);
    expect(editor.setUpModel).toHaveBeenCalledWith(
      Purpose.Voice,
      "speech-model",
      ModelType.Nemotron35,
    );
    expect(editor.reuseConnection).toHaveBeenCalledWith(Purpose.Transcription);
    expect(editor.checks.record).toHaveBeenCalled();
  });

  it("can save a server that nothing uses yet", async () => {
    const { editor } = prepare();
    editor.applied.compatibilityProfiles = {
      transcription: [{ id: ID.Generic, available: true }],
    } as never;
    const setup = new ServerSetup(editor as never, () => null);
    setup.address = "https://speech.example/v1";
    await setup.connect();
    expect(await setup.finish()).toBe(true);
    const change = editor.changeConnection.mock.calls[0][0] as Change;
    expect(change.activateFor).toBeUndefined();
    expect(change.uses).toContain(Purpose.Voice);
    expect(editor.setUpModel).not.toHaveBeenCalled();
    expect(editor.reuseConnection).not.toHaveBeenCalled();
  });

  it("does not add the server twice when only its model failed to save", async () => {
    const { editor, setup } = prepare();
    editor.setUpModel.mockResolvedValueOnce(false);
    setup.address = "https://speech.example/v1";
    await setup.connect();
    setup.model = "other";
    expect(await setup.finish()).toBe(false);
    expect(await setup.finish()).toBe(true);
    expect(editor.changeConnection).toHaveBeenCalledTimes(1);
  });

  it("finds the API below a bare address", async () => {
    const { editor, setup } = prepare(Purpose.Voice, [missing, answer()]);
    setup.address = "127.0.0.1:8000";
    expect(await setup.connect()).toBe(true);
    expect(setup.address).toBe("http://127.0.0.1:8000/v1");
    expect(editor.probeServer).toHaveBeenCalledTimes(2);
  });

  it("lets a model be typed when the server lists none", async () => {
    const { setup } = prepare(Purpose.Cleanup, [missing]);
    setup.address = "https://speech.example/v1";
    expect(await setup.connect()).toBe(true);
    expect(setup.models).toBeNull();
  });

  it("explains a refused key and stays on the address", async () => {
    const refused = answer({
      errorKind: ConnectionErrorKind.ConnectionErrorHTTP,
      httpStatus: 401,
    });
    const { editor, setup } = prepare(Purpose.Voice, [refused, refused]);
    setup.address = "https://speech.example";
    expect(await setup.connect()).toBe(false);
    expect(setup.error).toBe("This server needs an API key.");
    // A refusal is an answer; no other address is tried with it.
    expect(editor.probeServer).toHaveBeenCalledTimes(1);
  });

  it("needs permission before sending anything unencrypted over a network", async () => {
    const { editor, setup } = prepare();
    setup.address = "http://192.168.1.20:8000/v1";
    expect(await setup.connect()).toBe(false);
    expect(editor.probeServer).not.toHaveBeenCalled();
    setup.allowUnencrypted = true;
    expect(await setup.connect()).toBe(true);
  });

  it("asks which model it is when Freehand knows several, and never guesses", async () => {
    const { editor, setup } = prepare(Purpose.Voice, [
      answer({ modelIDs: ["nemotron-3.5"] }),
    ]);
    editor.modelTypesFor.mockResolvedValue([
      { id: ModelType.Generic },
      { id: ModelType.Nemotron35 },
    ]);
    setup.address = "http://127.0.0.1:8080";
    setup.profile = ID.NeMoSpeechV1;
    await setup.connect();
    expect(editor.modelTypesFor).toHaveBeenCalledWith(
      ID.NeMoSpeechV1,
      Purpose.Voice,
    );
    expect(setup.model).toBe("nemotron-3.5");
    expect(setup.complete).toBe(false);
    expect(await setup.finish()).toBe(false);

    setup.type = ModelType.Nemotron35;
    expect(await setup.finish()).toBe(true);
    expect(editor.setUpModel).toHaveBeenCalledWith(
      Purpose.Voice,
      "nemotron-3.5",
      ModelType.Nemotron35,
    );
  });

  it("only guesses at an address without a path", () => {
    expect(serverAddresses("host.example", ID.Generic)).toEqual([
      "https://host.example",
      "https://host.example/v1",
    ]);
    expect(serverAddresses("https://host.example/api", ID.Generic)).toEqual([
      "https://host.example/api",
    ]);
    expect(serverAddresses("host.example", ID.WhisperCPP)).toHaveLength(1);
  });
});

describe("checking a server nobody has saved", () => {
  it("sends only the address and key typed for it", async () => {
    const TestServer = vi.fn((_: unknown) =>
      CancellablePromise.resolve(answer()),
    );
    const { editor } = createEditor(
      serviceWithStatus(() => CancellablePromise.resolve(idle), {
        connection: { TestServer },
      }),
    );
    const details = {
      baseURL: "https://new.example/v1",
      compatibilityProfile: ID.Generic,
      allowInsecureHTTP: false,
      authenticationMode: AuthenticationMode.AuthenticationModeAPIKey,
      healthPath: "",
      headers: {},
    };
    await editor.probeServer(Purpose.Cleanup, details, "typed");
    expect(TestServer).toHaveBeenCalledExactlyOnceWith({
      purpose: Purpose.Cleanup,
      details,
      credentialDraft: "typed",
    });
  });
});
