// Capture real production components with illustrative, service-boundary data.
// Requires npm ci in frontend and site, Playwright Chromium, and generated
// frontend bindings (from the repository root: wails3 generate bindings -ts -i).
import { chromium } from "../../frontend/node_modules/playwright/index.mjs";
import { spawn } from "node:child_process";
import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { join, basename, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const frontend = fileURLToPath(new URL("../../frontend/", import.meta.url));
const origin = "http://127.0.0.1:9363";
// Serve the site-owned fixture from a temporary frontend entry so imports share
// the production Vite/Svelte graph. No fixture files remain in the app tree.
const fixtureParent = realpathSync(join(frontend, "tests/browser"));
const fixture = mkdtempSync(join(fixtureParent, ".homepage-"));
const fixtureURL = `${origin}/tests/browser/${basename(fixture)}/homepage.html`;
const server = spawn(
  process.execPath,
  [
    "node_modules/vite/bin/vite.js",
    "--config",
    "tests/browser/vite.config.ts",
    "--port",
    "9363",
  ],
  {
    cwd: frontend,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
    env: { ...process.env, PLAYWRIGHT_PORT: "9363" },
  },
);
let serverLog = "";
server.stdout.on("data", (chunk) => {
  serverLog = (serverLog + chunk).slice(-32768);
});
server.stderr.on("data", (chunk) => {
  serverLog = (serverLog + chunk).slice(-32768);
});
let browser;
try {
  for (const name of ["homepage.html", "homepage.ts", "local.ts"]) {
    copyFileSync(
      new URL(`./app-preview/${name}`, import.meta.url),
      join(fixture, name),
    );
  }
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) throw new Error(serverLog);
    try {
      if ((await fetch(fixtureURL)).ok) break;
    } catch {}
    if (attempt === 99)
      throw new Error("Screenshot server did not start: " + serverLog);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || undefined,
  });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 820 },
    deviceScaleFactor: 2,
    colorScheme: "dark",
    reducedMotion: "reduce",
  });
  await context.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin
      ? route.continue()
      : route.abort(),
  );
  // Window, menu and shortcut requests have no owner in a browser. The window
  // counts as visible, so the status bar reads the computer's resources.
  const windowing = readFileSync(
    join(
      frontend,
      "bindings/github.com/tnware/freehand-stt/internal/windowing/service.ts",
    ),
    "utf8",
  );
  const mainVisible = windowing.match(/MainVisible\(\)[^}]*ByID\((\d+)/)[1];
  await context.route("**/wails/**", (route) =>
    route.fulfill({
      json: (route.request().postData() ?? "").includes(mainVisible) || null,
    }),
  );
  for (const task of ["transcription", "speech"]) {
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => {
      errors.push(error.message);
      console.error(error.message);
    });
    await page.goto(`${fixtureURL}?task=${task}`);
    await page
      .getByRole("navigation", { name: "Workspace", exact: true })
      .getByRole("button", {
        name: task === "speech" ? "Text to speech" : "Audio file",
        exact: true,
      })
      .click();
    const bottom = page.getByRole("button", {
      name: "Toggle bottom panel",
      exact: true,
    });
    if ((await bottom.getAttribute("aria-pressed")) === "true")
      await bottom.click();
    if (task === "speech") {
      const composer = page.getByRole("region", {
        name: "Speech composer",
        exact: true,
      });
      await composer.getByRole("textbox").waitFor();
      assert.match(
        await composer.getByRole("textbox").inputValue(),
        /^Take the scenic route\./,
      );
      await page.getByRole("button", { name: /Resume/ }).waitFor();
      await page
        .getByRole("button", { name: /^Text to speech server status:/ })
        .click();
      await page
        .getByRole("button", { name: /^Check (again|now)$/ })
        .click();
      await page
        .getByRole("button", {
          name: "Text to speech server status: Reachable",
          exact: true,
        })
        .waitFor();
      await page.keyboard.press("Escape");
    } else {
      await page.getByText("Trip planning.m4a", { exact: true }).waitFor();
      await page
        .getByText(/Are we still leaving on Friday morning/)
        .waitFor();
    }
    await page.evaluate(() => document.fonts.ready);
    // A neutral pointer click removes keyboard focus left by closing a popover.
    await page
      .getByRole("heading", {
        name: task === "speech" ? "Text to speech" : "Audio file",
        exact: true,
      })
      .click();
    await page.mouse.move(1279, 819);
    assert.equal(
      await page.getByRole("dialog").count(),
      0,
      "no open setup or connection panels",
    );
    await page
      .getByRole("button", { name: "Open About", exact: true })
      .waitFor();
    await page
      .getByRole("button", {
        name: "This computer: CPU 8%, RAM 50%, GPU 12%",
        exact: true,
      })
      .waitFor();
    assert.ok(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          document.documentElement.scrollHeight <= innerHeight,
      ),
      "window fits",
    );
    assert.doesNotMatch(
      await page.locator("body").innerText(),
      /Example connection|Synthetic|sample text for reviewing|composer keeps its place/,
    );
    assert.deepEqual(errors, [], "no uncaught browser errors");
    const path = fileURLToPath(
      new URL(`../src/assets/app-${task}-review.png`, import.meta.url),
    );
    await page.screenshot({ path, animations: "disabled", caret: "hide" });
    console.log(`Captured ${task}: ${path}`);
    await page.close();
  }
} finally {
  try {
    await browser?.close();
  } finally {
    server.kill();
    const cleanup = realpathSync(fixture);
    assert.equal(
      dirname(cleanup),
      fixtureParent,
      "cleanup must stay inside the browser fixture directory",
    );
    assert.ok(
      basename(cleanup).startsWith(".homepage-"),
      "cleanup must target this capture fixture",
    );
    rmSync(cleanup, { recursive: true, force: true });
  }
}
