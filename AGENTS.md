# Agent instructions

Freehand is a native Windows and macOS dictation client (Go, Wails 3, Svelte 5). It records speech, sends it to a server the user chose, and types the result into the app they were using. It is not a meeting recorder, notes app, model runner, or account platform.

This file holds rules only. Look up current behavior, versions, and supported models in the code and `site/src/content/docs/docs/`, and don't record them here.

## Never break these

1. **Typing goes only where recording started.** Capture the target when recording starts and check it again before every insertion. Never switch to a newly focused window, activate a window, or delete or rewrite text already typed. If the target is gone, offer Copy.
2. **Never run a model nobody selected.** Health checks and model discovery read metadata only. Live inference uses only a server and model the user explicitly chose. CI never runs inference.
3. **Credentials stay in Windows Credential Manager or macOS Keychain.** Never put them in files, SQLite, logs, arguments, events, or crash reports, and never return a stored one to the interface. A typed key lives only in its password field until it is saved or the page closes.
4. **Audio is never kept.** Delete temporary audio after every request, including failed and cancelled ones. History is off by default.
5. **Logs never contain** transcripts, audio, credentials, headers, model IDs, full paths, URL paths or queries, raw errors, or window identity. Keep Wails logging at `Info`; debug logging exposes all of these. See `site/src/content/docs/docs/safety/logging.md`.
6. **Never send the user's saved keys or headers to the managed local server**, and never fall back from a local server to a remote one.
7. **Report native behavior only after running it** on that system and architecture. Compiling or a browser test is not proof.

## Where things live

- `main.go` only wires things together. Go code lives in `internal/<feature>`; each feature owns its own state.
- `internal/platform` holds the Windows and macOS adapters. Shared code stays platform-neutral.
- `internal/settings` saves settings and credentials as one transaction. A running job keeps the settings it started with.
- `internal/storage` owns SQLite: goose migrations and sqlc queries. Published migrations never change; add a new one. Commit the generated queries.
- The separate `go.tnw.sh/freehand` module owns server protocols, model profiles, and local engine installation. Fix those there; don't copy them here.
- `frontend/src/lib` holds testable interface state. Keep components thin.

## Go and Wails

- Validate everything that comes from the interface in Go, including file paths.
- Use the generated Wails types directly. Use bindings for requests and events for progress, and unsubscribe on teardown.
- Background work derives from the service's startup context and stops within a bounded time at shutdown. Never start a `context.Background()` goroutine that can outlive it.
- Keep `AllowSimpleEventEmit` off and deny WebView permissions the app doesn't need.
- Closing the main window hides it. Only Quit ends the app.
- Never infer a model's behavior from its name or URL; use its explicit profile.
- Local engines use pinned official downloads with checksums, listen on `127.0.0.1` only, and are never built from source.
- On macOS, permission checks never prompt; ask only after a user action.

## Interface

- Svelte 5 runes only. Run the Svelte autofixer on each edited `.svelte` file.
- One main window with a left sidebar: no right sidebar, no menu inside a menu, no separate settings window.

## Tests

- **Test what the app does.** Never compare message or label wording, and never read our own source, workflow, or config files to check they contain certain text. The one exception is a safety or release rule nothing else can catch.
- **Never make speed decide a pass.** No short limits and no "finished within N seconds". Wait for the result with `internal/testwait`; its limit only stops a hang. A test that needs a timeout to expire uses `testing/synctest`.
- **Don't depend on the disk or the machine.** Database tests open the store with `storage.ForTests`. Don't start the Go compiler or another program when a function call would do.
- **One test per behavior, run once.** Before adding a test, look for one to extend. Don't run system-independent tests again on Windows and Mac.
- **A test that fails at random is a bug.** Fix or delete it before merging anything else; re-running until it passes is not a fix.

## Before a pull request

Run the checks in [CONTRIBUTING.md](CONTRIBUTING.md#validation) that match the change, and `git diff --check`. In the pull request, say what was tested by hand and what still needs a real Windows or macOS machine.

Update the docs when setup, usage, privacy, or troubleshooting changes. Batch small fixes into one pull request instead of opening several.
