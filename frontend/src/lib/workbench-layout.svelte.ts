import { getContext, setContext, type Snippet } from "svelte";
import { MediaQuery, SvelteSet } from "svelte/reactivity";

export type SidebarID =
  "workflow" | "settings" | "history" | "runtimes" | "connections";
export type WorkbenchTab = "recent" | "output" | "diagnostics";
const key = Symbol("workbench-layout");
const storageKey = "freehand-workbench-layout-v1";

/** Presentation preferences only. Transcript and output data never enter storage. */
export class WorkbenchLayout {
  #bottomPanelOwners = new SvelteSet<symbol>();
  bottomSuppressed = $derived(this.#bottomPanelOwners.size > 0);
  #modalNotificationOwners = new SvelteSet<symbol>();
  #inlineErrorOwners = new SvelteSet<symbol>();
  notificationsPaused = $derived(this.#modalNotificationOwners.size > 0);
  errorOwned = $derived(this.#inlineErrorOwners.size > 0);
  primaryOpen = $state(true);
  /** Closed until asked for: it holds history and diagnostics, not the task. */
  bottomOpen = $state(false);
  compactPrimaryOpen = $state(false);
  tab = $state<WorkbenchTab>("recent");
  bottomSize = $state(30);
  outputInstanceID = $state("");
  /** An explicit Manage action, consumed when the runtime inventory opens. */
  runtimeInstanceID = $state("");
  /** An explicit setup recommendation; navigation only, never installation. */
  runtimeProviderID = $state("");
  /** One-use navigation intent. Never persisted or applied to runtime settings. */
  diagnosticWorkflow = $state<"voice" | "file">("voice");
  sidebars = $state<Partial<Record<SidebarID, Snippet>>>({});
  compact = new MediaQuery("(max-width: 699px)");
  bottomAvailable = new MediaQuery("(min-height: 560px)");
  primaryVisible = $derived(
    this.compact.current ? this.compactPrimaryOpen : this.primaryOpen,
  );
  bottomVisible = $derived(
    this.bottomOpen && this.bottomAvailable.current && !this.bottomSuppressed,
  );

  /** Temporarily make room for setup without changing saved panel preferences. */
  suppressBottomPanel(): () => void {
    const owner = Symbol("bottom-panel");
    this.#bottomPanelOwners.add(owner);
    return () => {
      this.#bottomPanelOwners.delete(owner);
    };
  }

  /** Presentation ownership only; releasing an owner never dismisses its message. */
  claimNotifications(scope: "modal" | "error"): () => void {
    const owners =
      scope === "modal"
        ? this.#modalNotificationOwners
        : this.#inlineErrorOwners;
    const owner = Symbol(scope);
    owners.add(owner);
    return () => {
      owners.delete(owner);
    };
  }

  togglePrimary() {
    if (this.compact.current)
      this.compactPrimaryOpen = !this.compactPrimaryOpen;
    else this.primaryOpen = !this.primaryOpen;
  }
  toggleBottom() {
    if (this.bottomSuppressed) return;
    this.bottomOpen = !this.bottomOpen;
  }
  closePrimary() {
    if (!this.compact.current) return;
    this.compactPrimaryOpen = false;
    document
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Toggle primary sidebar"]',
      )
      ?.focus();
  }
  showOutput(id: string) {
    this.outputInstanceID = id;
    this.tab = "output";
    this.bottomOpen = true;
  }
  restore() {
    try {
      const value = JSON.parse(localStorage.getItem(storageKey) ?? "null");
      if (!value || typeof value !== "object") return;
      for (const field of ["primaryOpen", "bottomOpen"] as const)
        if (typeof value[field] === "boolean") this[field] = value[field];
      if (["recent", "output", "diagnostics"].includes(value.tab))
        this.tab = value.tab;
      if (Number.isFinite(value.bottomSize))
        this.bottomSize = Math.max(18, Math.min(55, value.bottomSize));
    } catch {
      /* Layout storage is optional. */
    }
  }
  save() {
    const value = {
      primaryOpen: this.primaryOpen,
      bottomOpen: this.bottomOpen,
      tab: this.tab,
      bottomSize: this.bottomSize,
    };
    try {
      localStorage.setItem(storageKey, JSON.stringify(value));
    } catch {
      /* Optional. */
    }
  }
}

export function provideWorkbenchLayout(layout: WorkbenchLayout) {
  setContext(key, layout);
}
/** Only the main window has a workbench; its pages all render inside it. */
export function getWorkbenchLayout(): WorkbenchLayout {
  const layout = getContext<WorkbenchLayout | undefined>(key);
  if (!layout) throw new Error("the workbench layout is missing");
  return layout;
}
