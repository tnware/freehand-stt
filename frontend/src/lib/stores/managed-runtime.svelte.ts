import type {
  BackendRequest,
  BinaryOptions,
  ProviderID,
  Instance,
  InstanceStatus,
  Operation as RuntimeOperation,
  ProviderDescriptor,
} from "$bindings/managedruntime";
import type * as Manager from "$bindings/managedruntime/manager";

export type ManagedRuntimeService = {
  [
    K in
      | "GetInstances"
      | "GetProviders"
      | "GetBinaryOptions"
      | "SetInstance"
      | "DeleteInstance"
      | "Install"
      | "InstallBackend"
      | "Remove"
      | "Start"
      | "Stop"
      | "Restart"
      | "Cancel"
      | "RefreshCatalog"
      | "DownloadModel"
      | "RemoveModel"
  ]: (
    ...args: Parameters<(typeof Manager)[K]>
  ) => Promise<Awaited<ReturnType<(typeof Manager)[K]>>>;
} & {
  OpenProcessOutput?: (
    request: Parameters<
      typeof import("$bindings/windowing/service").OpenProcessOutput
    >[0],
  ) => Promise<void>;
};
type Operation =
  "Install" | "Remove" | "Start" | "Stop" | "Restart" | "RefreshCatalog";

// A binding response, status event and inventory read can arrive in any
// order. Operation IDs increase across workers for the life of the process.
function newerOperation(a: RuntimeOperation, b: RuntimeOperation) {
  if (!a?.id || !b?.id) return false;
  if (a.id !== b.id) return a.id > b.id;
  return a.outcome !== "running" && b.outcome === "running";
}

export class ManagedRuntimeState {
  instances = $state<InstanceStatus[]>([]);
  providers = $state<ProviderDescriptor[]>([]);
  loading = $state(false);
  error = $state("");
  #pending = $state<Record<string, string>>({});
  #errors = $state<Record<string, string>>({});
  #retries = $state<Record<string, (() => Promise<boolean>) | undefined>>({});
  // Cancellation may replace a binding call before its result arrives.
  #attempts = new Map<string, symbol>();
  #revision = 0;
  #events = new Map<string, number>();
  #deleted = new Set<string>();
  #loadID = 0;
  #disposed = false;
  #waiters: { id: string; resolve: () => void }[] = [];
  constructor(
    private readonly service?: ManagedRuntimeService,
    private readonly canMutate: () => boolean = () => true,
    private readonly preferencesChanged: () => unknown = () => {},
  ) {}
  statusFor(id: string) {
    return this.instances.find((row) => row.instance.id === id);
  }
  pendingFor(id: string) {
    return this.#pending[id] ?? "";
  }
  errorFor(id: string) {
    return this.#errors[id] ?? "";
  }
  isBusy(id: string) {
    const status = this.statusFor(id)?.status;
    return (
      !!this.pendingFor(id) ||
      !!status?.phase ||
      ["installing", "starting", "stopping"].includes(status?.state ?? "")
    );
  }
  get busy() {
    return (
      Object.values(this.#pending).some(Boolean) ||
      this.instances.some((row) => this.isBusy(row.instance.id))
    );
  }
  /** Resolves once this instance has no pending or running operation. */
  async settled(id: string): Promise<InstanceStatus | undefined> {
    while (!this.#disposed && this.isBusy(id))
      await new Promise<void>((resolve) => this.#waiters.push({ id, resolve }));
    return this.statusFor(id);
  }
  #wake() {
    const idle = this.#waiters.filter(
      ({ id }) => this.#disposed || !this.isBusy(id),
    );
    if (!idle.length) return;
    this.#waiters = this.#waiters.filter((waiter) => !idle.includes(waiter));
    for (const waiter of idle) waiter.resolve();
  }
  /** A new attempt replaces what an earlier one reported. */
  dismissError(id: string) {
    this.#errors[id] = "";
    this.#retries[id] = undefined;
  }
  #canReinspect(id: string) {
    const status = this.statusFor(id)?.status;
    return (
      !!status?.supported &&
      !status.backend &&
      status.operation?.outcome === "failed" &&
      ["startup", "catalog"].includes(status.operation.kind)
    );
  }
  canRetry(id: string) {
    return this.#canReinspect(id) || !!this.#retries[id];
  }
  applyStatus(row: InstanceStatus) {
    const id = row.instance.id;
    if (this.#disposed || !id || this.#deleted.has(id)) return;
    const seen = this.statusFor(id)?.status.operation;
    if (seen && newerOperation(seen, row.status.operation)) return;
    this.#events.set(id, ++this.#revision);
    this.instances = [
      ...this.instances.filter((item) => item.instance.id !== id),
      row,
    ];
    this.#wake();
  }
  async load(target?: string): Promise<boolean> {
    if (!this.service || this.#disposed) return false;
    const revision = this.#revision,
      request = ++this.#loadID;
    this.loading = true;
    try {
      const [rows, providers] = await Promise.all([
        this.service.GetInstances(),
        this.service.GetProviders(),
      ]);
      if (this.#disposed || request !== this.#loadID) return false;
      const ids = new Set((rows ?? []).map((row) => row.instance.id));
      const merged = (rows ?? []).map((row) => {
        const id = row.instance.id,
          current = this.statusFor(id);
        this.#deleted.delete(id);
        if (!current) return row;
        if (target && target !== id) return current;
        if (newerOperation(row.status.operation, current.status.operation))
          return row;
        if (newerOperation(current.status.operation, row.status.operation))
          return current;
        return (this.#events.get(id) ?? 0) > revision ? current : row;
      });
      for (const current of this.instances) {
        const id = current.instance.id;
        if (!ids.has(id)) {
          if ((this.#events.get(id) ?? 0) > revision) merged.push(current);
          else this.#deleted.add(id);
        }
      }
      this.instances = merged;
      this.providers = providers ?? [];
      this.error = "";
      return true;
    } catch {
      if (!this.#disposed && request === this.#loadID)
        this.error = "Could not read runtime inventory. Refresh to try again.";
      return false;
    } finally {
      if (!this.#disposed && request === this.#loadID) {
        this.loading = false;
        this.#wake();
      }
    }
  }
  async #perform(
    id: string,
    label: string,
    action: () => Promise<void | RuntimeOperation>,
    inventory = false,
    cancel = false,
  ): Promise<boolean> {
    if (
      this.#disposed ||
      !this.service ||
      (!cancel && this.isBusy(id)) ||
      (cancel && this.pendingFor(id) === "Cancelling")
    )
      return false;
    if (!cancel && !this.canMutate()) {
      this.#errors[id] =
        "Save or discard your settings edits before changing this runtime.";
      return false;
    }
    if (!inventory && !this.statusFor(id)?.status.supported) return false;
    const attempt = Symbol();
    this.#attempts.set(id, attempt);
    const current = () => !this.#disposed && this.#attempts.get(id) === attempt;
    this.#pending[id] = label;
    this.#errors[id] = "";
    // Destructive retries require a fresh UI confirmation instead of an opaque retry.
    const retryable = !["Remove", "Remove model", "Delete instance"].includes(
      label,
    );
    this.#retries[id] = undefined;
    try {
      const result = await action();
      if (!current()) return false;
      if (inventory) await this.preferencesChanged();
      const refreshed = await this.load(inventory ? undefined : id);
      if (!current()) return false;
      if (result && result.outcome !== "succeeded") {
        this.#errors[id] =
          result.error ||
          (result.outcome === "cancelled"
            ? "Operation cancelled."
            : "The runtime operation did not finish. Try again.");
        return false;
      }
      return refreshed;
    } catch {
      if (current()) {
        this.#errors[id] =
          label === "Delete instance"
            ? "Could not delete it. Choose another server where it is used, let running work finish, then try again."
            : label === "Save instance"
              ? "Could not save the changes. Let running work finish, then try again."
              : "The runtime operation did not finish. Review its status and try again.";
        if (retryable)
          this.#retries[id] = () =>
            this.#perform(id, label, action, inventory, cancel);
        await this.load(id);
      }
      return false;
    } finally {
      if (current()) {
        this.#pending[id] = "";
        this.#attempts.delete(id);
      }
      this.#wake();
    }
  }
  async binaryOptions(provider: ProviderID): Promise<BinaryOptions | null> {
    if (!this.service || this.#disposed) return null;
    try {
      return await this.service.GetBinaryOptions({ provider });
    } catch {
      this.error = "Could not check runtime binary options. Try Install again.";
      return null;
    }
  }
  async openOutput(id: string): Promise<boolean> {
    if (this.#disposed || !this.statusFor(id)) return false;
    try {
      const open =
        this.service?.OpenProcessOutput ??
        (await import("$bindings/windowing/service")).OpenProcessOutput;
      await open({ instanceID: id });
      return true;
    } catch {
      this.#errors[id] = "Could not open the local model’s output. Try again.";
      return false;
    }
  }
  run(id: string, operation: Operation) {
    return this.#perform(id, operation, () =>
      this.service![operation]({ instanceID: id }),
    );
  }
  restart(id: string) {
    return this.run(id, "Restart");
  }
  installBackend(id: string, backend: BackendRequest["backend"]) {
    return this.#perform(id, "Switch runtime binary", () =>
      this.service!.InstallBackend({ instanceID: id, backend }),
    );
  }
  downloadModel(id: string, model: string) {
    return this.#perform(id, "Download model", () =>
      this.service!.DownloadModel({ instanceID: id, model }),
    );
  }
  removeModel(id: string, model: string) {
    return this.#perform(id, "Remove model", () =>
      this.service!.RemoveModel({ instanceID: id, model }),
    );
  }
  cancel(id: string) {
    return this.#perform(
      id,
      "Cancelling",
      () => this.service!.Cancel({ instanceID: id }),
      false,
      true,
    );
  }
  saveInstance(instance: Instance) {
    return this.#perform(
      instance.id,
      "Save instance",
      () => this.service!.SetInstance(instance),
      true,
    );
  }
  deleteInstance(id: string) {
    return this.#perform(
      id,
      "Delete instance",
      async () => {
        await this.service!.DeleteInstance({ instanceID: id });
        if (!this.#disposed) {
          this.#deleted.add(id);
          this.#events.set(id, ++this.#revision);
          this.instances = this.instances.filter(
            (row) => row.instance.id !== id,
          );
        }
      },
      true,
    );
  }
  retry(id: string) {
    // A second owner can block inspection before any backend is known.
    // Retry ownership and inspection only, never an install or model start.
    if (this.#canReinspect(id)) return this.run(id, "RefreshCatalog");
    return this.#retries[id]?.() ?? Promise.resolve(false);
  }
  dispose() {
    this.#disposed = true;
    this.#wake();
    ++this.#loadID;
    this.#retries = {};
  }
}
