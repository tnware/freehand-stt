import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";

const everyWindows = '["amd64","arm64"]';
const usualWindows = '["amd64"]';

// Go files, native sources and packaging for one system. Shared folders hold the
// adapters of both systems, so a change there selects both.
const nativeFolders = ["internal/platform/", "internal/credential/", "internal/resources/"];
const macFile = (path) =>
  nativeFolders.some((folder) => path.startsWith(folder)) || path.startsWith("build/darwin/") || /(darwin|macos|mac_version)[^/]*$/.test(path);
const windowsFile = (path) =>
  nativeFolders.some((folder) => path.startsWith(folder)) || path.startsWith("build/windows/") || /(_windows(_test)?\.go|arm64[^/]*|nsis\.ps1|verify-pe[^/]*)$/.test(path);

function changes() {
  const base = process.env.CI_BASE_SHA;
  if (process.env.CI_FORCE_FULL === "true" || !base || /^0+$/.test(base)) {
    appendFileSync(process.env.GITHUB_OUTPUT, `app=true\nmacos=true\nwindows=${everyWindows}\nsite=true\n`);
    return;
  }
  if (!/^[0-9a-f]{40}$/i.test(base)) throw new Error("Expected a full baseline commit SHA");
  // --no-renames includes both the old and new path; NULs preserve odd filenames.
  // Diff failure (including an unavailable baseline) fails the job, never skips it.
  const files = execFileSync("git", ["diff", "--no-renames", "--name-only", "-z", base, "HEAD", "--"], { encoding: "utf8" }).split("\0").filter(Boolean);
  // Only known prose/site inputs are exempt; unknown paths fail toward coverage.
  const prose = ["README.md", "AGENTS.md", "CONTRIBUTING.md", "SECURITY.md", "TRADEMARKS.md", "branding/README.md"];
  const app = files.some((path) => !path.startsWith("site/") && !prose.includes(path));
  // Linux and Windows x64 check every application change. macOS and Windows ARM64
  // runners are scarce or slow, so a PR waits for them only when it touches their
  // own files. Releases and manual runs check everything.
  const macos = files.some((path) => !path.startsWith("site/") && macFile(path));
  const windows = files.some((path) => !path.startsWith("site/") && windowsFile(path)) ? everyWindows : usualWindows;
  const site = files.some((path) =>
    ["site/", ".github/", "build/scripts/compatibility/", "branding/providers/"].some((prefix) => path.startsWith(prefix)) ||
    ["branding/freehand-mark.svg", "go.mod", "go.sum"].includes(path),
  );
  appendFileSync(process.env.GITHUB_OUTPUT, `app=${app}\nmacos=${macos}\nwindows=${windows}\nsite=${site}\n`);
}

function gate() {
  const needs = JSON.parse(process.env.CI_NEEDS);
  if (needs.changes?.result !== "success") throw new Error("Workload selection did not succeed");
  const { app, macos, windows, site } = needs.changes.outputs;
  if (![app, macos, site].every((value) => value === "true" || value === "false")) {
    throw new Error("Missing or invalid workload selection");
  }
  if (![everyWindows, usualWindows].includes(windows)) throw new Error("Missing or invalid Windows selection");
  if (macos === "true" && app !== "true") throw new Error("macOS cannot be selected without the application");
  for (const job of ["go", "storage", "frontend", "windows", "macos", "site"]) {
    const selected = ({ macos, site }[job] ?? app) === "true";
    const expected = selected ? "success" : "skipped";
    if (needs[job]?.result !== expected) throw new Error(`${job}: expected ${expected}, got ${needs[job]?.result}`);
  }
  console.log("All selected validation jobs passed.");
}

if (process.argv[2] === "changes") {
  changes();
} else if (process.argv[2] === "gate") {
  gate();
} else {
  throw new Error("Expected changes or gate command");
}
