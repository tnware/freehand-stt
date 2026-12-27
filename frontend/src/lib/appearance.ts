import { platformPresentation } from "$lib/platform";
import { AppearanceMode, type Settings } from "$lib/state";

export type RendererAppearanceMode = "system" | "light" | "dark";

/** The mode pages show now. Mica is system material, so its pages follow it. */
export function pageAppearanceMode(
  settings: Pick<Settings, "micaActive" | "appearanceMode"> | null | undefined,
): RendererAppearanceMode {
  if (settings?.micaActive) return "system";
  switch (settings?.appearanceMode) {
    case AppearanceMode.AppearanceModeLight:
      return "light";
    case AppearanceMode.AppearanceModeDark:
      return "dark";
    default:
      return "system";
  }
}

/** Only the window material is fixed when Freehand starts. */
export function appearanceRestartRequired(
  settings: Pick<Settings, "platform" | "useMica" | "micaActive">,
): boolean {
  return (
    !platformPresentation(settings.platform).mac &&
    settings.useMica !== settings.micaActive
  );
}
