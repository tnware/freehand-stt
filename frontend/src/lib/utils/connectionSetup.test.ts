import { describe, expect, it } from "vitest";
import { Purpose } from "$bindings/savedconnection";
import { ID } from "$bindings/compatibility";
import { AuthenticationMode, type Settings } from "$lib/state";
import { settings } from "$lib/stores/session-fixtures";
import {
  completeServerURL,
  defaultConnectionUses,
  plainHTTPReach,
  reusableConnection,
  suggestedConnectionName,
} from "./connectionSetup";

describe("server addresses", () => {
  it.each([
    ["http://localhost:8000/v1", "computer"],
    ["http://127.0.0.1:8000/v1", "computer"],
    ["http://[::1]:8000/v1", "computer"],
    ["http://192.168.1.20:8000/v1", "network"],
    ["http://localhost.example.com/v1", "network"],
    ["http://127.0.0.1.example.com/v1", "network"],
    ["https://speech.example.com/v1", null],
    ["not a url", null],
  ])("reports where %s leads", (url, reach) => {
    expect(plainHTTPReach(url)).toBe(reach);
  });

  it.each([
    ["localhost:8000/v1", "http://localhost:8000/v1"],
    ["192.168.1.20:8000/v1", "http://192.168.1.20:8000/v1"],
    ["speech.example.com/v1", "https://speech.example.com/v1"],
    [" https://speech.example.com/v1 ", "https://speech.example.com/v1"],
    ["http:/127.0.0.1:8000/v1", "http://127.0.0.1:8000/v1"],
    ["", ""],
    ["two words", "two words"],
  ])("completes %s", (typed, url) => {
    expect(completeServerURL(typed)).toBe(url);
  });

  it("suggests a name that is not already used", () => {
    const server = (baseURL: string, compatibilityProfile = ID.Generic) => ({
      baseURL,
      compatibilityProfile,
    });
    expect(suggestedConnectionName(server("http://127.0.0.1:81/v1"), [])).toBe(
      "127.0.0.1:81",
    );
    expect(
      suggestedConnectionName(server("http://localhost:81", ID.VLLM), [], {
        transcription: [{ id: ID.VLLM, label: "vLLM" }],
      } as unknown as Settings["compatibilityProfiles"]),
    ).toBe("vLLM");
    expect(
      suggestedConnectionName(server("https://speech.example.com/v1"), [
        "Speech.example.com",
        "speech.example.com 2",
      ]),
    ).toBe("speech.example.com 3");
    expect(suggestedConnectionName(server(""), [])).toBe("");
  });
});

describe("sharing a server between Voice and Audio file", () => {
  function configured(): Settings {
    const next = structuredClone(settings);
    next.compatibilityProfiles = {
      ...next.compatibilityProfiles,
      transcription: [
        { id: ID.Generic, available: true },
      ] as unknown as Settings["compatibilityProfiles"]["transcription"],
    };
    next.voiceTranscription.model = "speech/one";
    next.voiceTranscription.realtime = false;
    next.savedConnections = {
      selected: { voice: "server" },
      entries: [
        {
          id: "server",
          builtIn: false,
          name: "My server",
          uses: [Purpose.Voice],
          hasCredential: false,
          details: {
            compatibilityProfile: ID.Generic,
            baseURL: "https://speech.example.com/v1",
            allowInsecureHTTP: false,
            authenticationMode: AuthenticationMode.AuthenticationModeNone,
            healthPath: "",
            headers: {},
          },
        },
      ],
    };
    return next;
  }

  it("offers a new speech server to both, and other tasks to themselves", () => {
    expect(defaultConnectionUses(Purpose.Voice)).toEqual([
      Purpose.Voice,
      Purpose.Transcription,
    ]);
    expect(defaultConnectionUses(Purpose.Cleanup)).toEqual([Purpose.Cleanup]);
  });

  it("offers the server and model the other workflow already uses", () => {
    expect(
      reusableConnection(configured(), Purpose.Transcription),
    ).toMatchObject({
      connection: { id: "server" },
      model: "speech/one",
      from: Purpose.Voice,
    });
  });

  it("does not carry a realtime model over to audio files", () => {
    const next = configured();
    next.voiceTranscription.realtime = true;
    expect(reusableConnection(next, Purpose.Transcription)?.model).toBe("");
  });

  it("offers nothing when the task is set up or the server cannot do it", () => {
    const selected = configured();
    selected.savedConnections.selected!.stt = "server";
    expect(reusableConnection(selected, Purpose.Transcription)).toBeNull();
    const unsupported = configured();
    unsupported.compatibilityProfiles!.transcription = [];
    expect(reusableConnection(unsupported, Purpose.Transcription)).toBeNull();
    expect(reusableConnection(configured(), Purpose.Speech)).toBeNull();
  });
});
