import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const script = fileURLToPath(new URL("./validation.mjs", import.meta.url));

function git(cwd, ...args) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "freehand-ci-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  git(cwd, "init", "--quiet");
  writeFileSync(join(cwd, "README.md"), "Before\n");
  git(cwd, "add", ".");
  git(cwd, "-c", "user.name=CI test", "-c", "user.email=ci@example.invalid", "-c", "commit.gpgsign=false", "commit", "--quiet", "-m", "Base");
  return { cwd, base: git(cwd, "rev-parse", "HEAD") };
}

function runChanges(cwd, base, extra = {}) {
  return spawnSync(process.execPath, [script, "changes"], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, CI_BASE_SHA: base, CI_FORCE_FULL: "false", GITHUB_OUTPUT: join(cwd, "outputs"), ...extra },
  });
}

function commit(cwd) {
  git(cwd, "add", ".");
  git(cwd, "-c", "user.name=CI test", "-c", "user.email=ci@example.invalid", "-c", "commit.gpgsign=false", "commit", "--quiet", "--allow-empty", "-m", "Change");
}

test("README-only changes skip application and site workloads", (t) => {
  const { cwd, base } = fixture(t);
  writeFileSync(join(cwd, "README.md"), "After\n");
  git(cwd, "add", ".");
  git(cwd, "-c", "user.name=CI test", "-c", "user.email=ci@example.invalid", "-c", "commit.gpgsign=false", "commit", "--quiet", "-m", "Docs");
  const result = runChanges(cwd, base);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(join(cwd, "outputs"), "utf8"), 'app=false\nmacos=false\nwindows=["amd64"]\nsite=false\n');
});

for (const [path, app, site, macos = false, arm64 = false] of [
  ["site/src/pages/index.astro", false, true],
  ["site/src/content/docs/docs/guides/macos-setup.mdx", false, true],
  ["branding/README.md", false, false],
  ["AGENTS.md", false, false],
  ["CONTRIBUTING.md", false, false],
  ["THIRD_PARTY_NOTICES.md", true, false],
  ["frontend/src/App.svelte", true, false],
  ["frontend/tests/browser/app.spec.ts", true, false],
  ["frontend/package-lock.json", true, false],
  ["main.go", true, false],
  ["internal/dictation/status.go", true, false],
  ["internal/platform/input/input_darwin.m", true, false, true, true],
  ["internal/platform/audio/recorder.go", true, false, true, true],
  ["internal/credential/store.go", true, false, true, true],
  ["internal/app/permissions_darwin.go", true, false, true],
  ["internal/app/macos_test.go", true, false, true],
  ["build/darwin/Info.plist", true, false, true],
  ["build/scripts/releaseinfo/darwin.go", true, false, true],
  ["internal/storage/platform_windows.go", true, false, false, true],
  ["internal/storage/connections_windows_test.go", true, false, false, true],
  ["build/windows/nsis/project.nsi", true, false, false, true],
  [".github/workflows/scripts/install-arm64-toolchain.ps1", true, true, false, true],
  ["build/scripts/compatibility/catalog_test.go", true, true],
  ["build/scripts/compatibility/main.go", true, true],
  ["branding/freehand-mark.svg", true, true],
  ["branding/providers/provider.svg", true, true],
  ["go.mod", true, true],
  ["go.sum", true, true],
  [".github/workflows/ci.yml", true, true],
  [".github/actions/setup-go/action.yml", true, true],
  ["new/unknown-input.md", true, false],
]) {
  test(`selects relevant workloads for ${path}`, (t) => {
    const { cwd, base } = fixture(t);
    mkdirSync(dirname(join(cwd, path)), { recursive: true });
    writeFileSync(join(cwd, path), "Changed\n");
    commit(cwd);
    const result = runChanges(cwd, base);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(join(cwd, "outputs"), "utf8"), `app=${app}\nmacos=${macos}\nwindows=${arm64 ? '["amd64","arm64"]' : '["amd64"]'}\nsite=${site}\n`);
  });
}

test("renaming application input into docs still selects application checks", (t) => {
  const { cwd } = fixture(t);
  writeFileSync(join(cwd, "app.go"), "package app\n");
  commit(cwd);
  const base = git(cwd, "rev-parse", "HEAD");
  git(cwd, "rm", "README.md");
  git(cwd, "mv", "app.go", "README.md");
  commit(cwd);
  const result = runChanges(cwd, base);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(join(cwd, "outputs"), "utf8"), 'app=true\nmacos=false\nwindows=["amd64"]\nsite=false\n');
});

test("one native change alongside interface changes still selects macOS", (t) => {
  const { cwd, base } = fixture(t);
  mkdirSync(join(cwd, "frontend", "src"), { recursive: true });
  writeFileSync(join(cwd, "frontend", "src", "App.svelte"), "Changed\n");
  mkdirSync(join(cwd, "internal", "platform", "input"), { recursive: true });
  writeFileSync(join(cwd, "internal", "platform", "input", "input_darwin.go"), "package input\n");
  commit(cwd);
  const result = runChanges(cwd, base);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(join(cwd, "outputs"), "utf8"), 'app=true\nmacos=true\nwindows=["amd64","arm64"]\nsite=false\n');
});

test("site and prose together do not trigger packaging", (t) => {
  const { cwd, base } = fixture(t);
  mkdirSync(join(cwd, "site"));
  writeFileSync(join(cwd, "site", "index.mdx"), "Docs\n");
  writeFileSync(join(cwd, "README.md"), "Updated\n");
  commit(cwd);
  const result = runChanges(cwd, base);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(readFileSync(join(cwd, "outputs"), "utf8"), 'app=false\nmacos=false\nwindows=["amd64"]\nsite=true\n');
});

for (const [label, base, extra] of [
  ["manual run", "", {}],
  ["initial push", "0".repeat(40), {}],
  ["release", "", { CI_FORCE_FULL: "true" }],
]) {
  test(`${label} always selects full validation`, (t) => {
    const { cwd } = fixture(t);
    const result = runChanges(cwd, base, extra);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(join(cwd, "outputs"), "utf8"), 'app=true\nmacos=true\nwindows=["amd64","arm64"]\nsite=true\n');
  });
}

for (const label of ["manual", "release"]) {
  test(`${label} full validation overrides an unchanged baseline`, (t) => {
    const { cwd, base } = fixture(t);
    const result = runChanges(cwd, base, { CI_FORCE_FULL: "true" });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(join(cwd, "outputs"), "utf8"), 'app=true\nmacos=true\nwindows=["amd64","arm64"]\nsite=true\n');
  });
}

test("CI validates PRs without repeating every merge or scheduling extra runs", () => {
  const workflow = readFileSync(new URL("../ci.yml", import.meta.url), "utf8");
  const triggers = workflow.split("\npermissions:")[0];
  for (const trigger of ["pull_request", "workflow_dispatch", "workflow_call"]) {
    assert.match(triggers, new RegExp(`^  ${trigger}:`, "m"));
  }
  assert.doesNotMatch(triggers, /^  push:/m);
  assert.doesNotMatch(triggers, /^  schedule:/m);
  assert.match(workflow, /CI_FORCE_FULL:.*inputs\.ref != ''.*github\.event_name == 'workflow_dispatch'/);
});

test("only a release publishes the app and the website", () => {
  const pages = readFileSync(new URL("../pages.yml", import.meta.url), "utf8");
  assert.doesNotMatch(pages.split("\npermissions:")[0], /^  push:/m);
  const release = readFileSync(new URL("../release.yml", import.meta.url), "utf8");
  assert.match(release.split("\npermissions:")[0], /  push:\n    branches: \[main\]/);
  assert.match(release, /uses: \.\/\.github\/workflows\/ci\.yml/);
  assert.match(release, /needs: \[release-please, publish\][\s\S]*uses: \.\/\.github\/workflows\/pages\.yml/);
  assert.match(release, /ref: \$\{\{ needs\.release-please\.outputs\.tag-name \}\}/);
  assert.match(release, /expected-version: \$\{\{ needs\.release-please\.outputs\.version \}\}/);
});

test("an unavailable baseline fails rather than silently skipping work", (t) => {
  const { cwd } = fixture(t);
  assert.notEqual(runChanges(cwd, "f".repeat(40)).status, 0);
});

function needs(app, site, macos = app, windows = '["amd64","arm64"]') {
  return {
    changes: { result: "success", outputs: { app: String(app), macos: String(macos), windows, site: String(site) } },
    ...Object.fromEntries(["go", "storage", "frontend", "windows"].map((job) => [job, { result: app ? "success" : "skipped" }])),
    macos: { result: macos ? "success" : "skipped" },
    site: { result: site ? "success" : "skipped" },
  };
}

function gate(input) {
  return spawnSync(process.execPath, [script, "gate"], {
    encoding: "utf8", env: { ...process.env, CI_NEEDS: JSON.stringify(input) },
  });
}

for (const [app, site] of [[true, true], [true, false], [false, true], [false, false]]) {
  test(`gate accepts successful selected jobs and intentional skips (app=${app}, site=${site})`, () => {
    const result = gate(needs(app, site));
    assert.equal(result.status, 0, result.stderr);
  });
}

for (const job of ["changes", "go", "storage", "frontend", "windows", "macos", "site"]) {
  for (const result of ["failure", "cancelled", "skipped"]) {
    test(`gate rejects ${result} for required ${job}`, () => {
      const input = needs(true, true);
      input[job].result = result;
      assert.notEqual(gate(input).status, 0);
    });
  }
}

test("gate accepts an application change without macOS or Windows ARM64", () => {
  const result = gate(needs(true, false, false, '["amd64"]'));
  assert.equal(result.status, 0, result.stderr);
});

test("gate rejects macOS selected without the application", () => {
  assert.notEqual(gate(needs(false, false, true)).status, 0);
});

for (const output of ["app", "macos", "windows", "site"]) {
  test(`gate rejects a missing ${output} selection`, () => {
    const input = needs(false, false);
    delete input.changes.outputs[output];
    assert.notEqual(gate(input).status, 0);
  });
}

test("gate rejects a Windows selection without the usual architecture", () => {
  for (const windows of ["[]", '["arm64"]']) assert.notEqual(gate(needs(true, false, false, windows)).status, 0);
});

test("gate rejects an unexpected job failure even if the job was not selected", () => {
  const input = needs(false, false);
  input.windows.result = "failure";
  assert.notEqual(gate(input).status, 0);
});
