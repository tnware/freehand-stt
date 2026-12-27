import { describe, expect, it } from "vitest";
import { AppearanceMode } from "$lib/state";
import { appearanceRestartRequired, pageAppearanceMode } from "$lib/appearance";

describe("appearance", () => {
  it("shows the saved color mode without a restart", () => {
    const page = (appearanceMode: AppearanceMode) =>
      pageAppearanceMode({ micaActive: false, appearanceMode });
    expect(page(AppearanceMode.AppearanceModeSystem)).toBe("system");
    expect(page(AppearanceMode.AppearanceModeLight)).toBe("light");
    expect(page(AppearanceMode.AppearanceModeDark)).toBe("dark");
    expect(pageAppearanceMode(null)).toBe("system");
  });

  it("follows the system while Mica is showing", () => {
    expect(
      pageAppearanceMode({
        micaActive: true,
        appearanceMode: AppearanceMode.AppearanceModeDark,
      }),
    ).toBe("system");
  });

  it("requires a restart only to change the Windows material", () => {
    const required = (platform: string, useMica: boolean, micaActive = false) =>
      appearanceRestartRequired({ platform, useMica, micaActive });
    expect(required("windows", false)).toBe(false);
    expect(required("windows", true)).toBe(true);
    expect(required("windows", false, true)).toBe(true);
    expect(required("windows", true, true)).toBe(false);
    // Imported settings can carry the Windows switch to a Mac.
    expect(required("darwin", true)).toBe(false);
  });
});
