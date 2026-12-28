import { describe, expect, it } from "vitest";
import {
  ShellNavigation,
  saveConnectionAndContinue,
  acceptConnectionClose,
} from "./shell-navigation.svelte";
import { Purpose } from "$bindings/savedconnection";

describe("dedicated Settings navigation", () => {
  it("connection setup stays in Settings before returning to a task", () => {
    const shell = new ShellNavigation();
    shell.openConnection(
      { id: "", purpose: Purpose.Speech, create: true },
      "tts",
    );
    shell.returnFromConnection(Purpose.Speech);
    expect(shell.active).toBe("speech");
    expect(shell.open).toBe(true);
  });
  it("routes direct catalog use to its purpose instead of a stale task", () => {
    const shell = new ShellNavigation();
    shell.openSettings("processing", "voice");
    shell.openConnection({ id: "", purpose: Purpose.Speech, create: true });
    shell.returnFromConnection(Purpose.Speech);
    expect(shell.active).toBe("processing");
    shell.openSettings("connections");
    shell.returnFromConnection(Purpose.Speech);
    expect(shell.active).toBe("speech");
    expect(shell.origin).toBe("voice");
  });
  it("routes a first direct catalog visit to Speech", () => {
    const shell = new ShellNavigation();
    shell.openSettings("connections", "tts");
    shell.returnFromConnection(Purpose.Speech);
    expect(shell.active).toBe("speech");
  });
  it("returns connection setup to the original task and Done to its workspace", () => {
    const shell = new ShellNavigation();
    shell.openSettings("speech", "tts");
    shell.openConnection({ id: "", purpose: Purpose.Speech, create: true });
    shell.returnFromConnection(Purpose.Speech);
    expect(shell.active).toBe("speech");
    expect(shell.origin).toBe("tts");
    shell.done();
    expect(shell.open).toBe(false);
    expect(shell.origin).toBe("");
  });
});
describe("connection close Save", () => {
  it("rejects close during save before storing its continuation", () => {
    let stored = false;
    expect(
      acceptConnectionClose({ saving: true }, () => {
        stored = true;
      }),
    ).toBe(false);
    expect(stored).toBe(false);
  });
  it("preserves activation purpose and only continues after a successful transaction", async () => {
    const calls: unknown[] = [];
    await saveConnectionAndContinue(
      async (purpose) => {
        calls.push(purpose);
        return false;
      },
      Purpose.Speech,
      () => calls.push("leave"),
    );
    expect(calls).toEqual([Purpose.Speech]);
    await saveConnectionAndContinue(
      async (purpose) => {
        calls.push(purpose);
        return true;
      },
      Purpose.Speech,
      () => calls.push("leave"),
    );
    expect(calls).toEqual([Purpose.Speech, Purpose.Speech, "leave"]);
  });
});
