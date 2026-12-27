import { readFileSync } from "node:fs";
import { render } from "svelte/server";
import { describe, expect, it } from "vitest";
import TextToSpeech from "$lib/components/home/TextToSpeech.svelte";
import { TTSPhase, TTSSource, type TTSStatus } from "$lib/state";
import { settings } from "$lib/stores/session-fixtures";

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

const idleSpeech: TTSStatus = {
  generation: 0,
  phase: TTSPhase.Idle,
  positionMilliseconds: 0,
  durationMilliseconds: 0,
  canPause: false,
  canResume: false,
  canRestart: false,
  canSeek: false,
  canStop: false,
  canSave: false,
  canClear: false,
};

describe("home task presentation", () => {
  it("uses Freehand as the accessible document and updater title", () => {
    expect(read("../../index.html")).toContain("<title>Freehand</title>");
    expect(read("../../../internal/app/app.go")).toContain(
      'Title: "Freehand — Software Update"',
    );
  });

  it.each([undefined, TTSSource.SourceCompose])(
    "labels idle TTS as locally ready to generate (%s)",
    (source) => {
      const status: TTSStatus = { ...idleSpeech, source };
      const noop = () => {};
      const { body } = render(TextToSpeech, {
        props: {
          settings: {
            ...settings.textToSpeech,
            enabled: true,
            baseURL: "https://tts.test/v1",
            model: "speech",
            voice: "voice",
          },
          status,
          onSpeak: noop,
          onPause: noop,
          onResume: noop,
          onRestart: noop,
          onStop: noop,
          onSave: noop,
          onClear: noop,
          onOpenSettings: noop,
        },
      });
      expect(body).not.toContain('data-action="configure"');
    },
  );
  it("offers an accessible settings action when speech is unconfigured", () => {
    const noop = () => {};
    const { body } = render(TextToSpeech, {
      props: {
        settings: { ...settings.textToSpeech, enabled: false },
        status: idleSpeech,
        onSpeak: noop,
        onPause: noop,
        onResume: noop,
        onRestart: noop,
        onStop: noop,
        onSave: noop,
        onClear: noop,
        onOpenSettings: noop,
      },
    });
    expect(body).toContain('data-action="configure"');
  });
  it("enables a managed speech composer without requiring a saved endpoint URL", () => {
    const noop = () => {};
    const { body } = render(TextToSpeech, {
      props: {
        text: "A user-authored request",
        settings: {
          ...settings.textToSpeech,
          enabled: true,
          managedInstanceID: "nemo",
          baseURL: "",
          model: "magpie-tts",
          voice: "Sofia",
        },
        status: idleSpeech,
        onSpeak: noop,
        onPause: noop,
        onResume: noop,
        onRestart: noop,
        onStop: noop,
        onSave: noop,
        onClear: noop,
        onOpenSettings: noop,
      },
    });
    const speak = body
      .match(/<button\b[^>]*>/g)
      ?.find((button) => button.includes('title="Generate this text'));
    expect(speak).toBeDefined();
    expect(speak).not.toMatch(/\sdisabled(?:=|[ >])/);
    expect(body).not.toContain('data-action="configure"');
  });
});
