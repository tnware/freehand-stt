import { test, expect } from "./fixtures";

test("the File menu waits for the selected engine's catalog check", async ({
  page,
}) => {
  await page.goto(
    "/tests/browser/app/?main&setup-ready&runtime&runtime-ready&runtime-diarization",
  );
  const menu = page
    .getByRole("menubar", { name: "Application menu" })
    .getByRole("menuitem", { name: "File", exact: true });
  const open = page.getByRole("menuitem", { name: /^Open audio file/ });
  await menu.click();
  await expect(open).toBeEnabled();
  await page.keyboard.press("Escape");
  await page.evaluate(() =>
    window.testRuntime.change("nemo-default", { phase: "catalog" }),
  );
  await menu.click();
  await expect(open).toBeDisabled();
  await page.keyboard.press("Escape");
  await page.evaluate(() =>
    window.testRuntime.change("nemo-default", { phase: "" }),
  );
  await menu.click();
  await expect(open).toBeEnabled();
});

test("the speaker model cannot replace transcription during first setup", async ({
  page,
}) => {
  await page.goto(
    "/tests/browser/app/?main&setup-ready&runtime&runtime-diarization",
  );
  await page.getByRole("button", { name: "Local models", exact: true }).click();
  await page.getByText("All models", { exact: true }).click();
  for (const name of ["Nemotron 3 Diarization", "Streaming Sortformer v2"]) {
    const speakers = page.getByRole("article", { name });
    await expect(speakers).toContainText(
      "Set up compatible transcription first",
    );
    await expect(
      speakers.getByRole("button", { name: /^Choose|^Download|^Use/ }),
    ).toHaveCount(0);
  }
  expect(await page.evaluate(() => window.testRuntime.snapshot())).toEqual([]);
  expect(
    await page.evaluate(() =>
      window.testRuntime.calls.filter(
        (call) => !call.startsWith("GetBinaryOptions:"),
      ),
    ),
  ).toEqual([]);
});

test("speaker labels require an explicit companion download and can be turned off independently", async ({
  page,
}) => {
  await page.goto(
    "/tests/browser/app/?main&setup-ready&runtime&runtime-ready&runtime-diarization",
  );
  await page.getByRole("button", { name: "Local models", exact: true }).click();
  const speakers = page.getByRole("article", {
    name: "Nemotron 3 Diarization",
  });
  await expect(speakers).toContainText("Recommended");
  await expect(speakers).toContainText("up to eight speakers");
  await expect(speakers).toContainText("108 MB");
  const snapshot = () => page.evaluate(() => window.testRuntime.snapshot()[0]);
  const download = speakers.getByRole("button", { name: /^Download and use / });
  await expect(download).toBeEnabled();
  const before = await snapshot();
  expect(before.instance.diarizationModel).toBeFalsy();
  expect(await page.evaluate(() => window.testRuntime.calls)).not.toContain(
    "DownloadModel:nemo-default:nemotron-3-diarization",
  );
  await download.click();
  await expect
    .poll(async () => (await snapshot()).status.operation)
    .toMatchObject({
      kind: "download",
      model: "nemotron-3-diarization",
      outcome: "running",
    });
  await page.evaluate(() => window.testRuntime.finishDownload("nemo-default"));
  await expect(speakers).toContainText("Running");
  expect((await snapshot()).instance).toMatchObject({
    ...before.instance,
    diarizationModel: "nemotron-3-diarization",
  });
  const turnOff = speakers.getByRole("button", {
    name: "Turn off",
    exact: true,
  });
  await expect(turnOff).toBeDisabled();
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await turnOff.click();
  await expect(speakers.getByRole("button", { name: /^Use / })).toBeEnabled();
  const after = await snapshot();
  expect(after.instance.diarizationModel).toBeFalsy();
  expect(after.instance.model).toEqual(before.instance.model);
  expect(
    after.status.models?.find((model) => model.id === "nemotron-3-diarization")
      ?.installed,
  ).toBe(true);
});

test("an existing speaker model stays selected until another replaces it", async ({
  page,
}) => {
  await page.goto(
    "/tests/browser/app/?main&setup-ready&runtime&runtime-ready&runtime-diarization",
  );
  await page.getByRole("button", { name: "Local models", exact: true }).click();
  const older = page.getByRole("article", { name: "Streaming Sortformer v2" });
  const newer = page.getByRole("article", { name: "Nemotron 3 Diarization" });
  const snapshot = () => page.evaluate(() => window.testRuntime.snapshot()[0]);
  const finish = () =>
    page.evaluate(() => window.testRuntime.finishDownload("nemo-default"));
  const downloading = (model: string) =>
    expect
      .poll(async () => (await snapshot()).status.operation)
      .toMatchObject({ kind: "download", model, outcome: "running" });
  await expect(older).toContainText("up to four speakers");
  await older.getByRole("button", { name: /^Download and use / }).click();
  await downloading("sortformer");
  await finish();
  await expect(older).toContainText("Running");
  await expect(newer).not.toContainText("Running");
  await newer.getByRole("button", { name: /^Download and use / }).click();
  await downloading("nemotron-3-diarization");
  await finish();
  await expect(newer).toContainText("Running");
  await expect(older).toContainText("Downloaded");
  expect((await snapshot()).instance).toMatchObject({
    model: "nemotron-3.5",
    diarizationModel: "nemotron-3-diarization",
  });
  await expect(older.getByRole("button", { name: /^Use / })).toBeEnabled();
});
