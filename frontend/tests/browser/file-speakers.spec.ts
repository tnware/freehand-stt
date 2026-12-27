import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const optIn = (page: Page) =>
  page.getByRole("switch", { name: "Label speakers" });
const editor = (page: Page, index: number) =>
  page.getByRole("textbox", { name: `Rename Speaker ${index} for all turns` });
const turn = (page: Page, index: number) =>
  page.getByRole("combobox", {
    name: `Speaker for turn ${index}`,
    exact: true,
  });

async function selectFile(page: Page, scenario = "turns", history = "off") {
  await page.goto(
    `/tests/browser/app/?view=workspace&theme=dark&speakers=${scenario}&history=${history}`,
  );
  await button(page, "Audio file").click();
  await button(page, "Choose audio file").click();
  await expect(page.getByText("Plan.wav", { exact: true })).toBeVisible();
}

async function transcribe(page: Page) {
  await expect(optIn(page)).not.toBeChecked();
  await optIn(page).click();
  await expect(
    page.getByRole("switch", { name: "Stream partial results" }),
  ).toBeDisabled();
  await button(page, "Transcribe").click();
  await expect(editor(page, 1)).toBeVisible();
}

test("per-file speaker edits, timeline, copy and original words work with history off", async ({
  page,
}) => {
  await selectFile(page);
  await transcribe(page);
  const name = editor(page, 1);
  const preview = page.getByRole("textbox", { name: "Text to copy" });
  const clipboard = page.getByLabel("Fixture clipboard");
  await name.fill("Élodie");
  await name.press("Enter");
  await expect(
    turn(page, 4).getByRole("option", { name: "Élodie" }),
  ).toHaveCount(1);
  await editor(page, 2).fill("Discard");
  await editor(page, 2).press("Escape");
  await expect(editor(page, 2)).toHaveValue("");
  await button(page, "Preview copied text").click();
  await expect(preview).toContainText("[00:00] Élodie: Can we");
  await turn(page, 4).selectOption({ label: "Speaker 3" });
  await expect(
    page.getByRole("img", { name: /^Élodie, 1 timed/ }),
  ).toBeVisible();
  await expect(preview).toContainText("[00:12] Speaker 3: Great.");
  await expect(preview).toContainText("[00:00] Élodie: Can we");
  await page
    .getByRole("checkbox", { name: "Include timestamps in copy" })
    .click();
  await expect(preview).not.toContainText("[00:00]");
  await expect(clipboard).toBeEmpty();
  await button(page, "Copy").click();
  await expect(clipboard).toHaveText(await preview.innerText());
  await button(page, "Reset turn assignments").click();
  await expect(turn(page, 4)).toHaveValue("a");
  await expect(name).toHaveValue("Élodie");
  await page
    .getByRole("radio", { name: "Who spoke when", exact: true })
    .click();
  await expect(preview).toContainText("Élodie  00:00–00:04.6");
  await expect(preview).not.toContainText("Can we");
  await expect(page.getByText(/can include pauses/)).toBeVisible();
  const rows = page.getByRole("region", { name: "Speaker turns" });
  await expect(rows.getByText("00:00–00:04.6", { exact: true })).toBeVisible();
  await expect(rows.getByText("00:00", { exact: true })).toHaveCount(0);
  await page.getByRole("radio", { name: "Words only", exact: true }).click();
  await expect(preview).toContainText("Thursday? Yes, if");
  await expect(preview).not.toContainText("Élodie");
  await page.getByRole("radio", { name: "Combined", exact: true }).click();
  await button(page, "Reset name for Speaker 1").click();
  await expect(name).toHaveValue("");
  await button(page, "Change audio file").click();
  await expect(optIn(page)).not.toBeChecked();
  await expect(preview).toHaveCount(0);
});

test("copy commits a focused name and confirms the edited revision", async ({
  page,
}) => {
  await selectFile(page, "delayed");
  await transcribe(page);
  await editor(page, 1).fill("Jo");
  await button(page, "Copy").click();
  await expect(page.getByLabel("Fixture clipboard")).toContainText(
    "Jo: Can we",
  );
  await expect(button(page, "Copied")).toBeVisible();
});

test("measured silence has no turn fallback or empty copy action", async ({
  page,
}) => {
  await selectFile(page, "silence");
  await transcribe(page);
  await button(page, "Preview copied text").click();
  await page.getByRole("radio", { name: "Who spoke when" }).click();
  await expect(page.getByText("No speaker activity detected.")).toBeVisible();
  await expect(button(page, "Copy")).toBeDisabled();
  await expect(button(page, "Preview copied text")).toBeDisabled();
  await page.getByRole("radio", { name: "Combined" }).click();
  await expect(button(page, "Copy")).toBeEnabled();
});

test("activity shows independent, overlapping measurements and history keeps corrected labels and raw words", async ({
  page,
}) => {
  await selectFile(page, "activity", "on");
  await transcribe(page);
  await turn(page, 1).selectOption({ label: "Speaker 2" });
  await editor(page, 2).fill("Sam");
  await editor(page, 2).press("Enter");
  await page
    .getByRole("radio", { name: "Who spoke when", exact: true })
    .click();
  await expect(page.getByText(/Measured speaker activity/)).toBeVisible();
  await expect(page.getByText("00:00–00:03.4")).toBeVisible();
  await expect(page.getByText("00:02–00:05.5")).toBeVisible();
  await expect(turn(page, 1)).toHaveCount(0);
  await button(page, "History").click();
  const reader = page.getByRole("region", {
    name: "Selected transcript",
    exact: true,
  });
  await expect(reader).toContainText("Sam: Can we move");
  await reader.getByRole("button", { name: "Words only" }).click();
  await expect(reader).toContainText("Thursday? Yes, if");
  await expect(reader).not.toContainText("Sam:");
  await button(page, "Audio file").click();
  await page.getByRole("radio", { name: "Combined", exact: true }).click();
  await expect(turn(page, 1)).toHaveValue("b");
  await button(page, "Restore turn 1 to Speaker 1").click();
  await expect(turn(page, 1)).toHaveValue("a");
  await page.setViewportSize({ width: 540, height: 700 });
  const result = page.getByRole("region", { name: "Current result" });
  await expect(editor(page, 2)).toBeVisible();
  await expect
    .poll(() => result.evaluate((node) => node.scrollWidth - node.clientWidth))
    .toBe(0);
});

test("eight speakers can be renamed, reassigned and copied", async ({
  page,
}) => {
  await selectFile(page, "eight");
  await transcribe(page);
  await expect(editor(page, 8)).toBeVisible();
  await editor(page, 8).fill("Zoë");
  await editor(page, 8).press("Enter");
  await turn(page, 1).selectOption({ label: "Speaker 7" });
  await page.setViewportSize({ width: 540, height: 700 });
  const result = page.getByRole("region", { name: "Current result" });
  await expect
    .poll(() => result.evaluate((node) => node.scrollWidth - node.clientWidth))
    .toBe(0);
  await button(page, "Copy").click();
  const clipboard = page.getByLabel("Fixture clipboard");
  await expect(clipboard).toContainText("Speaker 7: Turn 1");
  await expect(clipboard).toContainText("Zoë: Turn 8");
});

test("unsupported profiles keep plain transcription only", async ({ page }) => {
  await selectFile(page, "unsupported");
  await expect(optIn(page)).toHaveCount(0);
  await expect(button(page, "Transcribe")).toBeEnabled();
});

test("untimed turns remain editable across pages without invented time ranges", async ({
  page,
}) => {
  await selectFile(page, "untimed");
  await transcribe(page);
  await expect(
    page.getByText(/This transcript has no timestamps/),
  ).toBeVisible();
  await expect(
    page.getByRole("checkbox", { name: "Include timestamps in copy" }),
  ).toHaveCount(0);
  await expect(turn(page, 65)).toHaveCount(0);
  await button(page, "Next").click();
  await turn(page, 65).selectOption({ label: "Unknown" });
  await button(page, "Previous").click();
  await expect(turn(page, 5)).toHaveValue("b");
  await button(page, "Preview copied text").click();
  const preview = page.getByRole("textbox", { name: "Text to copy" });
  await expect(preview).toContainText("Unknown: Turn 65");
  await expect(preview).not.toContainText("[00:00]");
});
