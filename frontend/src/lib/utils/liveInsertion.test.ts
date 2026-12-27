import { describe, expect, it } from "vitest";
import { ID as Backend } from "$bindings/compatibility";
import { ID as ModelProfile } from "$bindings/modelprofile";
import { settings } from "$lib/stores/session-fixtures";
import {
  liveInsertionUnavailableReason,
  realtimeDeliverySummary,
} from "./liveInsertion";

const eligible = () => ({
  ...structuredClone(settings),
  liveInsert: true,
  autoInsert: true,
  postProcessing: { ...settings.postProcessing, enabled: false },
  voiceTranscription: {
    ...settings.voiceTranscription,
    realtime: true,
    compatibilityProfile: Backend.NeMoSpeechV1,
    modelProfile: ModelProfile.Nemotron35,
  },
});

describe("live phrase insertion availability", () => {
  it("allows only the explicitly qualified realtime combination", () => {
    expect(liveInsertionUnavailableReason(eligible())).toBe("");
    const value = eligible();
    value.voiceTranscription.modelProfile = ModelProfile.Generic;
    expect(liveInsertionUnavailableReason(value)).not.toBe("");
  });
  it.each([
    [
      "manual copy",
      (s: ReturnType<typeof eligible>) => {
        s.autoInsert = false;
      },
    ],
    [
      "cleanup",
      (s: ReturnType<typeof eligible>) => {
        s.postProcessing.enabled = true;
      },
    ],
    [
      "completed mode",
      (s: ReturnType<typeof eligible>) => {
        s.voiceTranscription.realtime = false;
      },
    ],
    [
      "vLLM",
      (s: ReturnType<typeof eligible>) => {
        s.voiceTranscription.compatibilityProfile = Backend.VLLM;
      },
    ],
  ] as const)(
    "explains %s without erasing the saved choice",
    (_name, change) => {
      const value = eligible();
      change(value);
      expect(liveInsertionUnavailableReason(value)).not.toBe("");
      expect(value.liveInsert).toBe(true);
    },
  );
  it("keeps existing users opted out", () => {
    expect(settings.liveInsert).toBe(false);
  });
});

it("promises typing while recording only when live insertion really applies", () => {
  const value = eligible();
  const live = realtimeDeliverySummary(value);
  value.liveInsert = false;
  const afterStop = realtimeDeliverySummary(value);
  expect(afterStop).not.toBe(live);
  value.liveInsert = true;
  value.voiceTranscription.compatibilityProfile = Backend.VLLM;
  expect(realtimeDeliverySummary(value)).toBe(afterStop);
  value.postProcessing.enabled = true;
  const cleaned = realtimeDeliverySummary(value);
  value.autoInsert = false;
  const copied = realtimeDeliverySummary(value);
  expect(new Set([live, afterStop, cleaned, copied]).size).toBe(4);
});
