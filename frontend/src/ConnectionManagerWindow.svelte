<script lang="ts">
  import { onMount, tick } from "svelte";
  import type { Session } from "$lib/stores/session.svelte";
  import { saveConnectionAndContinue } from "$lib/shell-navigation.svelte";
  import { getWorkbenchLayout } from "$lib/workbench-layout.svelte";
  import SidebarContribution from "$lib/components/shell/SidebarContribution.svelte";
  import PaneHeader from "$lib/components/home/PaneHeader.svelte";
  import { Action, Purpose, type Connection } from "$bindings/savedconnection";
  import {
    connectionSection,
    connectionWorkflows,
  } from "$lib/utils/connectionChoices";
  import ServerSetupCard from "$lib/components/settings/ServerSetupCard.svelte";
  import ConnectionList from "$lib/components/settings/ConnectionList.svelte";
  import ProviderIcon from "$lib/components/ProviderIcon.svelte";
  import ConnectionSaveActions from "$lib/components/settings/ConnectionSaveActions.svelte";
  import PendingChangesDialog from "$lib/components/settings/PendingChangesDialog.svelte";
  import ConnectionDiagnostics from "$lib/components/settings/ConnectionDiagnostics.svelte";
  import { connectionStatusLabel } from "$lib/utils/connection";
  import { sectionByID } from "$lib/navigation";
  import CopyIcon from "@lucide/svelte/icons/copy";
  import Trash2Icon from "@lucide/svelte/icons/trash-2";
  import CheckIcon from "@lucide/svelte/icons/check";
  import ArrowLeftIcon from "@lucide/svelte/icons/arrow-left";
  import EllipsisIcon from "@lucide/svelte/icons/ellipsis";
  import ActivityIcon from "@lucide/svelte/icons/activity";
  import Disclosure from "$lib/components/common/Disclosure.svelte";
  import ServerIcon from "@lucide/svelte/icons/server";
  import * as Menu from "$lib/components/ui/dropdown-menu";
  import type { ConnectionManagerRequest } from "$bindings/windowing";

  import ConnectionsSection from "$lib/components/settings/sections/ConnectionsSection.svelte";
  import { Button } from "$lib/components/ui/button";
  import ActionDialog from "$lib/components/common/ActionDialog.svelte";
  import ButtonIcon from "$lib/components/ui/button/ButtonIcon.svelte";

  let {
    session,
    initialRequest,
    workbenchPage = false,
    onReturn,
    onCancelClose = () => {},
  }: {
    session: Session;
    initialRequest: ConnectionManagerRequest;
    workbenchPage?: boolean;
    onReturn: (purpose?: Purpose) => void;
    onCancelClose?: () => void;
  } = $props();
  const layout = getWorkbenchLayout();
  const fullPage = $derived(workbenchPage && !!layout);
  let request = $state<ConnectionManagerRequest | null>(null);
  let visible = $state(false);
  let loading = $state(false);
  let discardOpen = $state(false);
  let pendingAction = $state<(() => void) | null>(null);
  let selectedID = $state("");
  let activateFor = $state<Purpose | undefined>();
  let deleteOpen = $state(false);
  // A new server is checked before anything is saved, by the same card first
  // run uses. Entering every detail by hand remains for servers that are off.
  let adding = $state(false);
  let addingFor = $state<Purpose | null>(null);
  let addCard = $state<ServerSetupCard>();
  const inlineError = $derived(
    discardOpen || deleteOpen ? "" : session.messages.error,
  );
  const editor = $derived(session.editor);
  const busy = $derived(editor.saving || editor.managedConnectionTesting);
  const selected = $derived(
    editor.applied?.savedConnections.entries?.find(
      (connection) => connection.id === selectedID,
    ),
  );
  const activeUses = $derived(
    connectionWorkflows.filter(
      (role) =>
        editor.applied?.savedConnections.selected?.[role.id] === selectedID,
    ),
  );
  let revision = 0;
  const showingDetails = $derived(!!editor.connectionDraft || adding);
  const servers = $derived(
    (editor.applied?.savedConnections.entries ?? []).filter(
      (entry) => !entry.builtIn,
    ),
  );
  /** A check made anywhere for a feature using this server is about it too. */
  const checkResult = $derived(
    editor.savedConnectionChecks[selectedID] ??
      activeUses
        .map((role) => editor.connectionMetadataResult(role.id))
        .find(Boolean) ??
      null,
  );

  async function prepare() {
    request = initialRequest;
    visible = true;
    activateFor = undefined;
    if (request.create) startAdding(request.purpose || null);
    else if (request.id) {
      selectedID = request.id;
      const connection = editor.applied?.savedConnections.entries?.find(
        (c) => c.id === request?.id,
      );
      if (connection) editor.beginConnection(connection);
      else
        session.messages.reportFailure(
          "This server is no longer saved.",
        );
    } else {
      if (servers.length === 1) {
        selectedID = servers[0].id;
        editor.beginConnection(servers[0]);
      } else if (!servers.length) startAdding(Purpose.Voice);
    }
  }
  function startAdding(purpose: Purpose | null) {
    selectedID = "";
    activateFor = undefined;
    addingFor = purpose;
    adding = true;
  }
  function enterManually() {
    adding = false;
    activateFor = addingFor ?? undefined;
    editor.beginConnection(undefined, activateFor);
  }
  function added(id: string) {
    adding = false;
    if (addingFor) void openWorkflow(addingFor);
    else showSaved(id);
  }
  function showSaved(id: string) {
    selectedID = id;
    if (selected) editor.beginConnection(selected);
  }
  function clear() {
    revision++;
    adding = false;
    loading = false;
    visible = false;
    request = null;
    discardOpen = false;
    pendingAction = null;
    selectedID = "";
    activateFor = undefined;
    deleteOpen = false;
    session.editor.cancelConnectionEdit();
    session.editor.clearCredentialDraft();
  }
  async function close() {
    clear();
    onReturn();
  }
  function navigate(action: () => void) {
    if (busy) return;
    if (editor.connectionDirty || (adding && addCard?.touched())) {
      pendingAction = action;
      discardOpen = true;
    } else {
      adding = false;
      editor.cancelConnectionEdit();
      action();
    }
  }
  export function blocksReentry() {
    return (
      !!editor.connectionDraft ||
      adding ||
      busy ||
      loading ||
      discardOpen ||
      deleteOpen ||
      pendingAction !== null
    );
  }
  export function requestClose() {
    leave(true);
  }
  function leave(closeWindow: boolean) {
    navigate(() => {
      selectedID = "";
      activateFor = undefined;
      request = null;
      if (closeWindow) void close();
    });
  }
  // Cancel already says to drop the edits, so it does not ask again.
  function cancelEdit() {
    if (busy) return;
    session.messages.clear();
    editor.cancelConnectionEdit();
    request = null;
    activateFor = undefined;
    if (selected) editor.beginConnection(selected);
    else selectedID = "";
  }
  function select(connection: Connection) {
    if (connection.id === selectedID && editor.connectionDraft) {
      closeCatalog();
      return;
    }
    navigate(() => {
      request = null;
      selectedID = connection.id;
      activateFor = undefined;
      editor.beginConnection(connection);
      if (editor.connectionDraft?.id === connection.id)
        void closeCatalog();
    });
  }
  function add() {
    if (adding) return void closeCatalog();
    // Opened from a feature, a new server is most likely meant for it.
    const wanted = initialRequest.purpose || Purpose.Voice;
    navigate(() => {
      request = null;
      startAdding(
        initialRequest.purpose ||
          !editor.applied?.savedConnections.selected?.[wanted]
          ? wanted
          : null,
      );
      void closeCatalog();
    });
  }
  async function closeCatalog() {
    if (!fullPage || !layout?.compact.current || !layout.compactPrimaryOpen)
      return;
    // Let a save/discard dialog release its focus before closing the drawer.
    await tick();
    if (fullPage && layout.compact.current && layout.compactPrimaryOpen)
      layout.closePrimary();
  }
  function discard() {
    const action = pendingAction;
    pendingAction = null;
    discardOpen = false;
    adding = false;
    session.messages.clear();
    editor.cancelConnectionEdit();
    action?.();
  }
  async function saveAndContinue() {
    await saveConnectionAndContinue(
      (purpose) => editor.saveConnection(purpose),
      activateFor,
      discard,
    );
  }
  async function openWorkflow(purpose: Purpose) {
    clear();
    onReturn(purpose);
  }
  function use(purpose: Purpose) {
    const id = selectedID;
    navigate(() => {
      void (async () => {
        if (
          editor.applied?.savedConnections.selected?.[purpose] === id ||
          (await editor.changeConnection({
            action: Action.Select,
            purpose,
            id,
            name: "",
          }))
        )
          await openWorkflow(purpose);
        else if (selected) editor.beginConnection(selected);
      })();
    });
  }
  function saved(purpose?: Purpose, id?: string) {
    if (purpose) void openWorkflow(purpose);
    // Back to the feature this server was opened from, unless it is another one.
    else if (initialRequest.purpose && id && id === initialRequest.id) {
      clear();
      onReturn();
    } else if (id) showSaved(id);
  }
  function duplicate() {
    if (!selected || selected.builtIn) return;
    const connection = selected;
    navigate(() => {
      let prefix = connection.name;
      while (new TextEncoder().encode(prefix).length > 60)
        prefix = [...prefix].slice(0, -1).join("");
      let n = 1,
        name = `${prefix} copy`;
      while (
        editor.applied?.savedConnections.entries?.some(
          (entry) => entry.name.toLowerCase() === name.toLowerCase(),
        )
      )
        name = `${prefix} copy ${++n}`;
      void (async () => {
        if (
          !(await editor.changeConnection({
            action: Action.Duplicate,
            id: connection.id,
            name,
          }))
        ) {
          if (selected) editor.beginConnection(selected);
          return;
        }
        const copy = editor.applied?.savedConnections.entries?.find(
          (entry) => entry.name === name,
        );
        if (copy) {
          selectedID = copy.id;
          activateFor = undefined;
          editor.beginConnection(copy);
        }
      })();
    });
  }
  async function remove() {
    if (
      busy ||
      !selected ||
      selected.builtIn ||
      activeUses.length ||
      editor.connectionDirty
    )
      return;
    const id = selected.id;
    editor.cancelConnectionEdit();
    if (
      await editor.changeConnection({ action: Action.Delete, id, name: "" })
    ) {
      selectedID = "";
      deleteOpen = false;
    } else if (selected) {
      const error = session.messages.error;
      editor.beginConnection(selected);
      if (error) session.messages.reportFailure(error);
    }
  }
  onMount(() => {
    const releaseNotifications = layout?.claimNotifications("error");
    void prepare();
    void session.runtime.load();
    return () => {
      releaseNotifications?.();
      clear();
    };
  });
</script>

<svelte:window
  onkeydown={(event) => {
    if (
      event.key === "Escape" &&
      !event.defaultPrevented &&
      !layout?.compactPrimaryOpen &&
      !discardOpen &&
      !deleteOpen
    ) {
      event.preventDefault();
      leave(true);
    }
  }}
/>

<div
  class="flex min-h-0 flex-1 flex-col overflow-hidden bg-transparent text-foreground"
>
  <PaneHeader title="Servers" icon={ServerIcon}>
    {#snippet actions()}
      {#if fullPage && !layout?.primaryVisible}
        <Button
          variant="outline"
          size="xs"
          onclick={() => layout?.togglePrimary()}
        >
          Show servers
        </Button>
      {/if}
      {#if showingDetails && !fullPage}<Button
          variant="ghost"
          size="xs"
          disabled={busy}
          onclick={() => leave(false)}><ArrowLeftIcon />All servers</Button
        >{/if}
      {#if !editor.connectionDraft?.creating && !adding && (!fullPage || initialRequest.purpose)}<Button
          variant="outline"
          size="xs"
          disabled={busy}
          onclick={() => leave(true)}>Done</Button
        >{/if}
    {/snippet}
  </PaneHeader>
  {#if loading}<p class="px-5 py-3 text-[13px] text-muted-foreground">
      Loading servers…
    </p>
  {:else if visible && editor.applied}
    {#if !editor.connectionDraft && inlineError}<p
        role="alert"
        class="px-5 py-2 text-[13px] text-destructive"
      >
        {inlineError}
      </p>{/if}
    <div class={["manager-body", { editing: showingDetails }]}>
      {#if fullPage}
        <SidebarContribution id="connections">
          <ConnectionList
            catalog={editor.applied.savedConnections}
            instances={session.runtime.instances}
            pendingFor={(id) => session.runtime.pendingFor(id)}
            errorFor={(id) => session.runtime.errorFor(id)}
            selected={selectedID}
            creating={editor.connectionDraft?.creating}
            {busy}
            sidebar
            onSelect={select}
            onAdd={add}
          />
        </SidebarContribution>
      {:else}
        <aside class="connection-list bg-background">
          <ConnectionList
            catalog={editor.applied.savedConnections}
            instances={session.runtime.instances}
            pendingFor={(id) => session.runtime.pendingFor(id)}
            errorFor={(id) => session.runtime.errorFor(id)}
            selected={selectedID}
            creating={editor.connectionDraft?.creating}
            {busy}
            onSelect={select}
            onAdd={add}
          />
        </aside>
      {/if}
      {#if adding}<section
          aria-label="Add a server"
          class="min-h-0 min-w-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-5 py-5"
        >
          <h2 class="content-section-title">Add a server</h2>
          <p class="content-meta max-w-lg">
            Your own server or an online provider. Freehand checks that it
            answers before saving anything, without running a model.
          </p>
          <div class="max-w-xl">
            <ServerSetupCard
              bind:this={addCard}
              {session}
              purpose={addingFor}
              onChoosePurpose={(purpose) => (addingFor = purpose)}
              onBack={servers.length || initialRequest.create
                ? () => leave(!!initialRequest.create)
                : undefined}
              onManual={enterManually}
              onDone={added}
            />
          </div>
        </section>
      {:else if showingDetails}<section
          aria-label="Server editor"
          class="flex min-h-0 min-w-0 flex-1 flex-col"
        >
          <div class="workbench-toolbar min-h-[34px] justify-between">
            <div class="flex min-w-0 items-center gap-2.5">
              <ProviderIcon
                profile={editor.connectionDraft?.details.compatibilityProfile ??
                  selected?.details.compatibilityProfile}
                size={16}
              />
              <h2 class="content-section-title truncate">
                {editor.connectionDraft?.creating
                  ? "New server"
                  : (selected?.name ?? "Edit server")}
              </h2>
            </div>
            {#if selected}<div class="flex items-center gap-1">
                <Menu.Root
                  ><Menu.Trigger disabled={busy}>
                    {#snippet child({ props })}<Button
                        {...props}
                        size="xs"
                        variant="ghost">Use for…</Button
                      >{/snippet}
                  </Menu.Trigger><Menu.Content
                    align="end"
                    class="w-80 max-w-[calc(100vw-24px)] p-1.5"
                  >
                    {#each connectionWorkflows.filter( (role) => selected?.uses?.includes(role.id) ) as role (role.id)}
                      {const Icon = $derived(sectionByID(role.section).icon)}
                      {const current =
                        $derived(editor.applied.savedConnections.selected?.[role.id] ===
                        selected.id)}
                      <Menu.Item
                        onSelect={() => use(role.id)}
                        class="gap-2 px-2 py-1.5 text-[13px]"
                      >
                        <Icon />
                        <span class="flex-1 whitespace-nowrap"
                          >{role.label}</span
                        >
                        <span
                          class="flex size-4 shrink-0 items-center justify-center text-primary"
                        >
                          {#if current}<CheckIcon /><span class="sr-only"
                              >In use now</span
                            >{/if}
                        </span>
                      </Menu.Item>
                    {/each}
                  </Menu.Content></Menu.Root
                >
                <Menu.Root
                    ><Menu.Trigger disabled={busy}>
                      {#snippet child({ props })}<Button
                          {...props}
                          size="icon-xs"
                          variant="ghost"
                          aria-label="Server actions"
                          ><EllipsisIcon /></Button
                        >{/snippet}
                    </Menu.Trigger><Menu.Content
                      align="end"
                      class="w-56 max-w-[calc(100vw-24px)] p-1.5"
                    >
                      <Menu.Item
                        class="gap-2 px-2 py-1.5 text-[13px]"
                        disabled={(editor.applied.savedConnections.entries
                          ?.length ?? 0) >= 96}
                        onSelect={duplicate}><CopyIcon />Duplicate</Menu.Item
                      >
                      <Menu.Separator />
                      <Menu.Item
                        class="gap-2 px-2 py-1.5 text-[13px]"
                        variant="destructive"
                        disabled={!!activeUses.length || editor.connectionDirty}
                        onSelect={() => {
                          deleteOpen = true;
                        }}
                      >
                        <Trash2Icon /><span class="flex-1">Delete</span>
                        {#if activeUses.length}<span
                            class="text-xs text-muted-foreground">In use</span
                          >
                          <span class="sr-only"
                            >Choose something else in its active workflows
                            before deleting.</span
                          >
                        {:else if editor.connectionDirty}<span
                            class="text-xs text-muted-foreground"
                            >Unsaved edits</span
                          >{/if}
                      </Menu.Item>
                    </Menu.Content></Menu.Root
                  >
              </div>{/if}
          </div>
          <main
            class="connection-fields @container min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-5 py-3"
          >
            <ConnectionsSection
                {editor}
                runtime={session.runtime}
                bind:activateFor
                chooseWorkflow={!request?.purpose || !request.create}
                formID="connection-editor"
                externalActions
                onBack={cancelEdit}
                onSaved={saved}
              />
            {#if selected}<Disclosure
                title={`Server check · ${connectionStatusLabel(checkResult)}`}
                icon={ActivityIcon}
                class="border-t border-hairline"
              >
                <div class="space-y-3 pb-3">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onclick={() => editor.testSavedConnection(selected.id)}
                    >{editor.managedConnectionTesting
                      ? "Checking…"
                      : "Check server"}</Button
                  >
                  <p class="content-meta">
                    Checks metadata without running a model.
                  </p>
                  {#if editor.savedConnectionCheckErrors[selected.id]}<p
                      role="alert"
                      class="text-xs text-destructive"
                    >
                      {editor.savedConnectionCheckErrors[selected.id]}
                    </p>{/if}
                  {#if checkResult}<ConnectionDiagnostics
                      result={checkResult}
                    />{/if}
                </div>
              </Disclosure>{/if}
          </main>
          <footer
              class="shrink-0 border-t border-hairline px-5 py-2"
            >
              {#if inlineError}<p
                  role="alert"
                  class="pb-2 text-[13px] text-destructive"
                >
                  {inlineError}
                </p>{/if}
              <ConnectionSaveActions
                {editor}
                {activateFor}
                formID="connection-editor"
                onBack={cancelEdit}
              />
            </footer>
        </section>
      {:else if fullPage}
        <section
          aria-label="Connection details"
          class="min-h-0 flex-1 overflow-y-auto px-5 py-5"
        >
          <h2 class="content-section-title flex items-center gap-2">
            <ServerIcon class="content-section-icon" aria-hidden="true" />Choose
            a server
          </h2>
          <p class="content-meta mt-2 max-w-lg">
            Pick one from the list to change it, check it, or choose what uses
            it. Models that run on this computer are under Local models.
          </p>
        </section>
      {/if}
    </div>
  {:else if inlineError}<div class="p-5">
      <p role="alert" class="text-sm text-destructive">
        {inlineError}
      </p>
      <Button class="mt-3" variant="outline" onclick={prepare}>Try again</Button
      >
    </div>{/if}
</div>
<PendingChangesDialog
  open={discardOpen}
  {busy}
  title={adding ? "Stop adding this server?" : "Save server changes?"}
  description={adding
    ? "The address and key you typed are not saved yet."
    : "Your edits will be kept until you save or discard them."}
  error={session.messages.error}
  errorClass="text-sm text-destructive"
  onKeepEditing={() => {
    discardOpen = false;
    pendingAction = null;
    onCancelClose();
  }}
  onDiscard={discard}
  onSave={adding ? undefined : saveAndContinue}
/>
<ActionDialog
  open={deleteOpen}
  {busy}
  icon={Trash2Icon}
  tone="danger"
  title="Delete server?"
  description={`Remove “${selected?.name}” and its unused stored credential.`}
  error={session.messages.error}
  ondismiss={() => (deleteOpen = false)}
>
  {#snippet actions()}
    <Button
      variant="outline"
      disabled={busy}
      data-dialog-initial-focus
      onclick={() => (deleteOpen = false)}>Cancel</Button
    >
    <Button variant="destructive" disabled={busy} onclick={remove}>
      <ButtonIcon icon={Trash2Icon} {busy} />
      {busy ? "Deleting…" : "Delete server"}
    </Button>
  {/snippet}
</ActionDialog>

<style>
  .manager-body {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }
  .connection-list {
    width: 100%;
    min-height: 0;
  }
  /* The table keeps the full width and the detail sits under it, so the
     columns that matter - endpoint, provider, used by - stay readable while
     one connection is open. */
  .editing .connection-list {
    flex: 0 1 auto;
    max-height: 46%;
    border-bottom: 1px solid var(--hairline);
  }
  @media (max-height: 620px) {
    /* Not enough height for both: the detail wins, as it did before. */
    .editing .connection-list {
      display: none;
    }
  }
</style>
