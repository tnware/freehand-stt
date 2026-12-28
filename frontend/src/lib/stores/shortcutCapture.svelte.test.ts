import { expect, it, vi } from "vitest";
import { ShortcutCaptureOutcome } from "$bindings/input";
import { copySettings } from "$lib/utils/settingsDraft";
import { ShortcutAction, shortcutValue } from "$lib/utils/shortcuts";
import { settings } from "./session-fixtures";
import { ShortcutCapture } from "./shortcutCapture.svelte";

it("puts recorded keys in the settings a save brought meanwhile", async () => {
  let draft = copySettings(settings);
  const capture = new ShortcutCapture({
    CaptureShortcut: vi.fn(async () => {
      draft = copySettings(draft);
      return {
        outcome: ShortcutCaptureOutcome.ShortcutCaptured,
        shortcut: "Ctrl+Alt+F9",
        message: "",
      };
    }),
  } as never);
  await capture.record(() => draft, ShortcutAction.ToggleRecording);
  expect(shortcutValue(draft, ShortcutAction.ToggleRecording)).toBe(
    "Ctrl+Alt+F9",
  );
});
