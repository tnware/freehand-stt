# Contributing to Freehand

Freehand is an early desktop alpha for Windows and macOS,
maintained by one person. Bug reports,
compatibility results, documentation fixes, and focused code contributions are
welcome. For a substantial change, please open an
[issue](https://github.com/tnware/freehand-stt/issues) before investing in an
implementation.

Never include credentials, transcripts, private endpoint URLs, machine names,
personal paths, or unredacted logs in a public report.

## Development

The desktop app pins the [Freehand Go library](https://github.com/tnware/freehand)
in `go.mod`. A normal build needs only this checkout. For changes to both
projects, clone the library beside this repo as `../freehand` and run
`go work init . ../freehand` from this directory. Keep the workspace local.
Verify the pinned revision with `GOWORK=off` before submitting a change.

Shared development prerequisites:

- Go 1.27 or newer
- Node.js 22 or newer
- the Wails CLI version pinned by `go.mod`

### Windows

Use Windows 11, WebView2, and a compatible C toolchain.
Use MinGW-w64 GCC for x64 or LLVM-MinGW's `aarch64-w64-mingw32-clang` for ARM64.
Set `CC` to the compiler matching the target; native audio requires CGo.

```powershell
npm ci --prefix frontend
$wailsVersion = (go list -m -f '{{.Version}}' github.com/wailsapp/wails/v3).Trim()
go install "github.com/wailsapp/wails/v3/cmd/wails3@$wailsVersion"
wails3 generate bindings -clean=true -ts -i
wails3 task dev
```

### macOS

Use macOS 13 or newer with Xcode Command Line Tools, Go 1.27, Node.js 22+
and cgo enabled. Build the pinned Wails CLI with the same Go toolchain as the
application, rather than an older auto-selected toolchain:

```sh
export PATH="$HOME/go/bin:$PATH"
GOTOOLCHAIN=go1.27.0 go install github.com/wailsapp/wails/v3/cmd/wails3@v3.2.0
npm ci --prefix frontend
wails3 dev -config ./build/config.yml -port 9245
```

Use the native `bin/freehand.dev.app` for interactive testing. Frontend edits hot
reload; Go and native `.m`, `.h`, and `.c` edits rebuild and restart the app.
The development bundle has a separate permission identity from the packaged app.
If it is absent from Accessibility or Input Monitoring, add that bundle using
the **+** button in System Settings. Its display name is still **Freehand**.

Build a distributable bundle separately with `wails3 task package ARCH=arm64`.

Use `ARCH=amd64` for an Intel build. Packaging produces an app bundle and a
matching-architecture ZIP; launch the bundle, not a bare binary, for native
permission tests. A local ad-hoc signature is not Developer ID signing or
notarization. See the [macOS setup guide](site/src/content/docs/docs/guides/macos-setup.md).
Record real microphone, keyboard, insertion, Keychain, overlay and login behavior
separately from unit/browser tests and cross-compilation. Never invoke model
inventories to qualify a build.

## Validation

Before opening a pull request, run the checks relevant to the change.
The normal baseline is:

```powershell
gofmt -w main.go internal build/scripts
go run ./build/scripts/releaseinfo -root . sync
go test ./...
npm --prefix frontend test
npm --prefix frontend run check
npm --prefix frontend run build
npm --prefix frontend run test:browser
npm --prefix site run build
wails3 task build CGO_ENABLED=1 ARCH=amd64
git diff --check
```

Use `ARCH=arm64` for native Windows ARM64 and Apple Silicon builds. Pull requests
run Linux and Windows x64 checks, and add macOS or Windows ARM64 when their files
change. Every release checks all of them on matching native runners; deterministic checks do not establish
hardware acceptance. Release publication must use the complete Windows and macOS
artifacts from the same validated tagged run, with one complete `SHA256SUMS`.
See the [release contract](https://tnware.github.io/freehand-stt/docs/development/releases/).

Use a conventional commit prefix such as `feat:`, `fix:`, `docs:`, or
`refactor:` because release notes are generated from commit history. In the
pull request, explain what changed, how it was verified, and any native platform
behavior that still needs manual validation.

Test observable behavior at its owning boundary, including failure and cancellation
where relevant. Avoid tests that merely repeat implementation details.
`npm --prefix frontend run test:browser` drives the whole window through a few
everyday journeys over stand-in services; install its browser once with
`npx playwright install chromium` in `frontend`. Keep it to journeys, and put
detailed behavior in the unit tests. It cannot establish native desktop behavior.
Follow the [native acceptance procedure](site/src/content/docs/docs/safety/native-test-checklist.md)
for changes involving OS integration.

## Dependency updates

Dependabot checks weekly. Minor and patch updates are grouped by ecosystem and
package directory; major updates arrive as separate pull requests. Frontend
TypeScript and `svelte-check` updates have their own group so type-checking changes
can be reviewed separately from routine frontend updates.

For a major toolchain upgrade, check the peer dependency ranges and update coupled
packages together when needed. Run `npm ci --prefix frontend`, then the frontend
test, check, and build commands above before merging. Grouping does not establish
compatibility.

Wails upgrades are manual: update the Go module, `@wailsio/runtime`, and pinned CLI
references together, regenerate bindings, and validate Windows and macOS packages.
Dependabot ignores both Wails package entries to preserve that coordinated upgrade.

## Documentation

Update product guides when a change affects how someone uses Freehand. Keep
contributor pages focused on how to build, validate, generate, or release it.
Implementation details, decisions, test results, and remaining acceptance work
belong in the issue or pull request.
