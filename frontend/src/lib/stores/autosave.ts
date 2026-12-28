import type { SettingsEditor } from "./editor.svelte";

/** Long enough that dragging a slider is one save, short enough to feel instant. */
export const AUTOSAVE_DELAY_MS = 300;

const TYPED =
  'textarea, input:not([type]), input:is([type="text"], [type="number"], [type="url"], [type="search"])';

/**
 * Whether a field is typed in, where half a value is not a choice. A list that
 * is searched by typing changes nothing until something in it is chosen.
 */
export const isTyped = (target: EventTarget | null): target is Element =>
  target instanceof Element &&
  target.matches(TYPED) &&
  target.getAttribute("role") !== "combobox";

/**
 * Saves a settings page as it is changed. A switch or a choice is saved at
 * once; text and numbers when the field is left.
 */
export class Autosave {
  #timer: ReturnType<typeof setTimeout> | undefined;
  /** Whether the field being typed in is still the one in use. */
  #typing: (() => boolean) | null = null;

  constructor(
    private readonly editor: Pick<SettingsEditor, "runtimeDirty" | "save">,
    private readonly blocked: () => boolean,
  ) {}

  /** Something on the page is different. */
  changed() {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      if (this.#typing?.()) return;
      this.#typing = null;
      if (this.editor.runtimeDirty && !this.blocked()) void this.editor.save();
    }, AUTOSAVE_DELAY_MS);
  }

  typing(inUse: () => boolean) {
    this.#typing = inUse;
  }

  /** A field was left, or Enter was pressed in it. */
  committed() {
    if (!this.#typing) return;
    this.#typing = null;
    this.changed();
  }

  dispose() {
    clearTimeout(this.#timer);
  }
}
