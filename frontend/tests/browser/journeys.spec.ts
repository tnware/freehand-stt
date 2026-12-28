import { expect, test, type Page } from "@playwright/test";
import type { Backend } from "./app/main";

declare const backend: Backend;

const idle = {
  live: false,
  liveCaptions: false,
  state: "idle",
  generation: 1,
  canCancel: false,
  canCopy: false,
};

async function open(page: Page, query = "") {
  await page.goto(`/tests/browser/app/${query}`);
  await expect(page.getByRole("main").first()).toBeVisible();
}
const go = (page: Page, place: string) =>
  page
    .getByRole("navigation", { name: "Workspace" })
    .getByRole("button", { name: place, exact: true })
    .click();
const emit = (page: Page, name: string, data: unknown) =>
  page.evaluate(([n, d]) => backend.emit(n as string, d), [name, data]);
const calls = (page: Page) => page.evaluate(() => backend.calls);
const settings = (page: Page) => page.evaluate(() => backend.settings());

test("a first server becomes ready to dictate with the model chosen", async ({
  page,
}) => {
  await open(page, "?fresh");
  await page.getByRole("button", { name: "Connect to a server" }).click();
  await page.getByLabel("Server address").fill("https://new.test");
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  const use = page.getByRole("button", { name: "Use this server" });
  // Nothing is assumed about a model the user has not described.
  await expect(use).toBeDisabled();
  await page.getByRole("radio", { name: /Nemotron 3.5/ }).check();
  await use.click();
  await expect(
    page.getByRole("button", { name: "Start recording" }),
  ).toBeEnabled();
  const saved = await settings(page);
  expect(saved.voiceTranscription.model).toBe("nemotron");
  expect(saved.voiceTranscription.modelProfile).toBe("nemotron-3.5-streaming");
});

test("a dictation shows its words, then its result, and copies", async ({
  page,
}) => {
  await open(page);
  await page.getByRole("button", { name: "Start recording" }).click();
  await emit(page, "dictation:status", {
    ...idle,
    state: "recording",
    live: true,
    liveFinal: "Hello there",
    canCancel: true,
  });
  await expect(page.getByLabel("Live transcript")).toContainText("Hello there");
  await page.getByRole("button", { name: "Stop recording" }).click();
  await emit(page, "dictation:status", {
    ...idle,
    transcript: "Hello there, everyone.",
  });
  await expect(page.getByLabel("Current transcript")).toHaveText(
    "Hello there, everyone.",
  );
  await page.getByRole("button", { name: "Copy", exact: true }).click();
  expect(await calls(page)).toEqual(
    expect.arrayContaining(["StartRecording", "StopRecording", "CopyCurrent"]),
  );
});

test("a failed dictation keeps the transcript before it", async ({ page }) => {
  await open(page);
  await emit(page, "dictation:status", { ...idle, transcript: "Kept words" });
  await emit(page, "dictation:status", {
    ...idle,
    generation: 2,
    state: "failed",
    message: "the server refused",
    transcript: "Kept words",
    transcriptKept: true,
  });
  await expect(page.getByLabel("Current transcript")).toHaveText("Kept words");
  await expect(
    page.getByRole("button", { name: "Start recording" }),
  ).toBeEnabled();
});

test("a setting is saved by changing it", async ({ page }) => {
  await open(page);
  await go(page, "Settings");
  const toggle = page.getByRole("switch", { name: /Start with Windows/ });
  await toggle.click();
  await expect
    .poll(async () => (await settings(page)).startWithWindows)
    .toBe(true);
  await go(page, "Voice transcription");
  await go(page, "Settings");
  await expect(toggle).toBeChecked();
});

test("a file is transcribed and saved", async ({ page }) => {
  await open(page);
  await go(page, "Audio file");
  await page
    .getByRole("button", { name: /Choose/ })
    .first()
    .click();
  await expect(page.getByText("interview.wav")).toBeVisible();
  await page.getByRole("button", { name: "Transcribe", exact: true }).click();
  await emit(page, "file-transcription:status", {
    generation: 1,
    phase: "completed",
    fileName: "interview.wav",
    fileSize: 2048,
    transcript: "First question.",
    transcriptRevision: 1,
    canStart: true,
    canCopy: true,
  });
  await expect(page.getByLabel("Current transcript")).toHaveText(
    "First question.",
  );
  await page.getByRole("button", { name: "Save", exact: true }).click();
  expect(await calls(page)).toEqual(
    expect.arrayContaining(["StartFileTranscription", "SaveFileTranscript"]),
  );
});

test("speech keeps its player on every page", async ({ page }) => {
  await open(page);
  await go(page, "Text to speech");
  await page.getByLabel("Text to speak").fill("Read this");
  await page.getByRole("button", { name: /Speak/ }).click();
  expect(await calls(page)).toContain("SpeakText");
  await emit(page, "tts:status", {
    generation: 1,
    phase: "playing",
    source: "compose",
    positionMilliseconds: 500,
    durationMilliseconds: 3000,
    canPause: true,
    canSave: true,
    canStop: true,
  });
  const player = page.getByLabel("Speech playback", { exact: true });
  await expect(player.getByRole("button", { name: "Pause" })).toBeVisible();
  await go(page, "History");
  await expect(player.getByRole("button", { name: "Pause" })).toBeVisible();
});

test("history is cleared only after asking", async ({ page }) => {
  await open(page);
  await go(page, "History");
  await page.getByRole("button", { name: /Turn on/ }).click();
  await expect
    .poll(async () => (await settings(page)).historyEnabled)
    .toBe(true);
  await page.evaluate(() => {
    backend.keep("An earlier thought");
  });
  await emit(page, "dictation:status", idle);
  await expect(page.getByText("An earlier thought").first()).toBeVisible();
  const clear = page
    .getByRole("complementary", { name: "History browser" })
    .getByRole("button", { name: "Clear history" });
  await clear.click();
  const dialog = page.getByRole("alertdialog").or(page.getByRole("dialog"));
  await dialog.getByRole("button", { name: "Cancel" }).click();
  expect(await calls(page)).not.toContain("ClearHistory");
  await clear.click();
  await dialog.getByRole("button", { name: "Clear history" }).click();
  await expect(page.getByText("An earlier thought")).toHaveCount(0);
  expect(await calls(page)).toContain("ClearHistory");
});

test("search opens the page a setting lives on", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Control+k");
  await page.keyboard.type("names");
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Names and phrases")).toBeVisible();
});
