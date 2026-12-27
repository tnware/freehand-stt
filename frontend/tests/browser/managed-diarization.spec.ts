import { test, expect } from "./fixtures";

test("the speaker model cannot replace transcription during first setup", async ({
  page,
}) => {
  await page.goto(
    "/tests/browser/app/?main&setup-ready&runtime&runtime-diarization",
  );
  await page.getByRole("button", { name: "Local models", exact: true }).click();
  await page.getByText("All models", { exact: true }).click();
  const speakers = page.getByRole("article", {
    name: "Streaming Sortformer v2",
  });
  await expect(speakers).toContainText("Set up compatible transcription first");
  await expect(
    speakers.getByRole("button", { name: /^Choose|^Download|^Use/ }),
  ).toHaveCount(0);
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
    name: "Streaming Sortformer v2",
  });
  const snapshot = () => page.evaluate(() => window.testRuntime.snapshot()[0]);
  const download = speakers.getByRole("button", { name: /^Download and use / });
  await expect(download).toBeEnabled();
  const before = await snapshot();
  expect(before.instance.diarizationModel).toBeFalsy();
  expect(await page.evaluate(() => window.testRuntime.calls)).not.toContain(
    "DownloadModel:nemo-default:sortformer",
  );
  await download.click();
  await expect
    .poll(async () => (await snapshot()).status.operation)
    .toMatchObject({
      kind: "download",
      model: "sortformer",
      outcome: "running",
    });
  await page.evaluate(() => window.testRuntime.finishDownload("nemo-default"));
  await expect(speakers).toContainText("Running");
  expect((await snapshot()).instance).toMatchObject({
    ...before.instance,
    diarizationModel: "sortformer",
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
    after.status.models?.find((model) => model.id === "sortformer")?.installed,
  ).toBe(true);
});
