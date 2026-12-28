import { describe, expect, it } from "vitest";
import {
  matchingSettingsSections,
  SETTINGS_GROUPS,
  SETTINGS_SECTIONS,
} from "$lib/navigation";

describe("settings navigation", () => {
  it("lists sections in the order their groups appear", () => {
    const groups = SETTINGS_SECTIONS.map((section) =>
      SETTINGS_GROUPS.indexOf(section.group),
    );
    expect(groups).toEqual([...groups].sort((a, b) => a - b));
  });

  it("keeps section identifiers unique", () => {
    const ids = SETTINGS_SECTIONS.map((section) => section.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

it("finds model management and live typing by the words users search", () => {
  expect(
    matchingSettingsSections("model").map((section) => section.id),
  ).toEqual(
    expect.arrayContaining([
      "voice-transcription",
      "server",
      "processing",
      "speech",
      "local-runtime",
    ]),
  );
  expect(
    matchingSettingsSections("live typing").map((section) => section.id),
  ).toContain("delivery");
});
