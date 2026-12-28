import type { ConnectionResult, Settings } from "$lib/state";
import type { Purpose } from "$bindings/savedconnection";
import { connectionModelsForPurpose } from "$lib/utils/connectionModels";
import {
  managedServerState,
  type RuntimeMetadataSource,
} from "$lib/utils/managedServerState";

export type ServerCheckStatus =
  "idle" | "loading" | "ready" | "empty" | "failed";

interface Check {
  /** What was checked. A server that has changed since has no result. */
  key: string;
  run: number;
  busy: boolean;
  /** Null while checking, or when the check itself could not run. */
  result: ConnectionResult | null;
}

/**
 * What is known about each saved server, once per server however many features
 * use it. Checks read metadata with the saved address and key; none runs a
 * model, so choosing another model says nothing new about the server.
 */
export class ServerChecks {
  #checks = $state<Record<string, Check>>({});
  /** Counts key changes, which the interface is never shown. */
  #rotations = $state<Record<string, number>>({});
  #runs = 0;

  constructor(
    private readonly test: (id: string) => Promise<ConnectionResult>,
    private readonly settings: () => Settings | null,
    private readonly blocked: () => boolean,
    private readonly runtime?: RuntimeMetadataSource,
  ) {}

  #server(id: string) {
    return this.settings()?.savedConnections.entries?.find(
      (entry) => entry.id === id,
    );
  }

  selectedID(purpose: Purpose): string {
    return this.settings()?.savedConnections.selected?.[purpose] ?? "";
  }

  /** Changes whenever an earlier answer from this server no longer counts. */
  identity(id: string): string {
    const server = this.#server(id);
    return server
      ? JSON.stringify([
          server.details,
          server.hasCredential,
          this.#rotations[id] ?? 0,
          this.runtimeOf(id)?.key,
        ])
      : "";
  }

  #current(id: string): Check | null {
    const check = this.#checks[id];
    return check && check.key === this.identity(id) ? check : null;
  }

  /** The local engine behind this server, or null for one on the network. */
  runtimeOf(id: string) {
    return managedServerState(
      this.#server(id)?.details.managedInstanceID,
      this.runtime,
    );
  }

  result(id: string): ConnectionResult | null {
    return this.#current(id)?.result ?? null;
  }

  busy(id: string): boolean {
    return this.#current(id)?.busy ?? false;
  }

  status(id: string): ServerCheckStatus {
    const check = this.#current(id);
    if (!check) return "idle";
    if (check.busy) return "loading";
    if (!check.result?.reachable || check.result.errorKind) return "failed";
    return check.result.modelIDs?.length ? "ready" : "empty";
  }

  /** The same answer, listing only the models that suit this feature. */
  resultFor(purpose: Purpose): ConnectionResult | null {
    const result = this.result(this.selectedID(purpose));
    return result && connectionModelsForPurpose(result, purpose);
  }

  busyFor(purpose: Purpose): boolean {
    return this.busy(this.selectedID(purpose));
  }

  statusFor(purpose: Purpose): ServerCheckStatus {
    const status = this.status(this.selectedID(purpose));
    return status === "ready" && !this.resultFor(purpose)?.modelIDs?.length
      ? "empty"
      : status;
  }

  runtimeFor(purpose: Purpose) {
    return this.runtimeOf(this.selectedID(purpose));
  }

  async check(id: string): Promise<void> {
    const key = this.identity(id);
    if (
      !key ||
      this.blocked() ||
      this.busy(id) ||
      this.runtimeOf(id)?.ready === false
    )
      return;
    const run = ++this.#runs;
    this.#checks[id] = { key, run, busy: true, result: null };
    let result: ConnectionResult | null = null;
    try {
      result = await this.test(id);
    } catch {
      // Reported as a failed check, beside the server it is about.
    }
    if (this.#checks[id]?.run === run)
      this.#checks[id] = { key, run, busy: false, result };
  }

  checkFor(purpose: Purpose): Promise<void> {
    return this.check(this.selectedID(purpose));
  }

  /**
   * Checks a server nobody has checked since it last changed. A failure stays
   * until someone asks again: opening a list of models counts, a page does not.
   */
  async ensure(purpose: Purpose, asked = false): Promise<void> {
    const status = this.statusFor(purpose);
    if (status === "idle" || (asked && status === "failed"))
      await this.checkFor(purpose);
  }

  /** Records what a server answered just before it was saved. */
  record(id: string, result: ConnectionResult) {
    const key = this.identity(id);
    if (key) this.#checks[id] = { key, run: ++this.#runs, busy: false, result };
  }

  /** Drops what is known about a server whose key may have changed. */
  forget(id: string) {
    this.#rotations[id] = (this.#rotations[id] ?? 0) + 1;
  }

  dispose() {
    this.#checks = {};
  }
}
