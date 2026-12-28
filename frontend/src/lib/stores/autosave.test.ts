import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AUTOSAVE_DELAY_MS, Autosave } from "./autosave";

describe("Autosave", () => {
  let blocked = false;
  const editor = { runtimeDirty: true, save: vi.fn(async () => true) };
  let autosave: Autosave;
  const settle = () => vi.advanceTimersByTime(AUTOSAVE_DELAY_MS);
  beforeEach(() => {
    vi.useFakeTimers();
    blocked = false;
    editor.runtimeDirty = true;
    editor.save.mockClear();
    autosave = new Autosave(editor, () => blocked);
  });
  afterEach(() => {
    autosave.dispose();
    vi.useRealTimers();
  });

  it("saves several quick changes once", () => {
    autosave.changed();
    autosave.changed();
    expect(editor.save).not.toHaveBeenCalled();
    settle();
    expect(editor.save).toHaveBeenCalledOnce();
  });

  it("waits until a typed field is left", () => {
    autosave.typing(() => true);
    autosave.changed();
    settle();
    expect(editor.save).not.toHaveBeenCalled();
    autosave.committed();
    settle();
    expect(editor.save).toHaveBeenCalledOnce();
  });

  it("does not wait for a field that is no longer in use", () => {
    autosave.typing(() => false);
    autosave.changed();
    settle();
    expect(editor.save).toHaveBeenCalledOnce();
  });

  it("saves nothing without edits, or while keys are being recorded", () => {
    editor.runtimeDirty = false;
    autosave.changed();
    settle();
    editor.runtimeDirty = true;
    blocked = true;
    autosave.changed();
    settle();
    expect(editor.save).not.toHaveBeenCalled();
  });
});
