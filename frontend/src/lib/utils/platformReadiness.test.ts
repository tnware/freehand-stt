import { expect, it } from "vitest";
import { settings, connectionResult } from "$lib/stores/session-fixtures-data";
import { ConnectionErrorKind } from "$lib/state";
import { appReadiness } from "./readiness";
import { connectionDescription } from "./connection";

it("points at the right credential store on macOS, and files need no microphone", () => {
  const mac = { ...settings, platform: "darwin", credentialConfigured: true };
  expect(
    connectionDescription(
      {
        ...connectionResult,
        errorKind: ConnectionErrorKind.ConnectionErrorCredentialUnavailable,
      },
      mac.platform,
    ),
  ).toContain("macOS Keychain");
  expect(
    appReadiness(mac, null, [], false, "file").steps.map((s) => s.id),
  ).not.toContain("microphone");
});
