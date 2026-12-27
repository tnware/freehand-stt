import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";

function changes() {
  const base = process.env.CI_BASE_SHA;
  if (process.env.CI_FORCE_FULL === "true" || !base || /^0+$/.test(base)) {
    appendFileSync(process.env.GITHUB_OUTPUT, "app=true\nmacos=true\nsite=true\n");
    return;
  }
  if (!/^[0-9a-f]{40}$/i.test(base)) throw new Error("Expected a full baseline commit SHA");
  // --no-renames includes both the old and new path; NULs preserve odd filenames.
  // Diff failure (including an unavailable baseline) fails the job, never skips it.
  const files = execFileSync("git", ["diff", "--no-renames", "--name-only", "-z", base, "HEAD", "--"], { encoding: "utf8" }).split("\0").filter(Boolean);
  // Only known prose/site inputs are exempt; unknown paths fail toward coverage.
  const prose = ["README.md", "AGENTS.md", "CONTRIBUTING.md", "SECURITY.md", "TRADEMARKS.md", "branding/README.md"];
  const app = files.some((path) => !path.startsWith("site/") && !prose.includes(path));
  // Mac runners are scarce. Interface source and its tests run in the Frontend job
  // and are packaged on Windows. Dependencies, build configuration, assets, native
  // code and releases still select macOS.
  const interfaceOnly = (path) => /^frontend\/(src|tests)\//.test(path) && !path.startsWith("frontend/src/lib/assets/");
  const macos = files.some((path) => !path.startsWith("site/") && !prose.includes(path) && !interfaceOnly(path));
  const site = files.some((path) =>
    ["site/", ".github/", "build/scripts/compatibility/", "branding/providers/"].some((prefix) => path.startsWith(prefix)) ||
    ["branding/freehand-mark.svg", "go.mod", "go.sum"].includes(path),
  );
  appendFileSync(process.env.GITHUB_OUTPUT, `app=${app}\nmacos=${macos}\nsite=${site}\n`);
}

function gate() {
  const needs = JSON.parse(process.env.CI_NEEDS);
  if (needs.changes?.result !== "success") throw new Error("Workload selection did not succeed");
  const { app, macos, site } = needs.changes.outputs;
  if (![app, macos, site].every((value) => value === "true" || value === "false")) {
    throw new Error("Missing or invalid workload selection");
  }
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
