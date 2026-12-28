import {
  copySettings,
  mergeSettings,
  quickSettingsDraft,
  type QuickSettingsPatch,
} from "$lib/utils/settingsDraft";
import { VoiceScope, type VoicesResult } from "$bindings/inference";
import type { RuntimeMetadataSource } from "$lib/utils/managedServerState";
import { connectionModelsForPurpose } from "$lib/utils/connectionModels";
import type { Edit } from "$bindings/modelsettings";
import type { SaveSettingsRequest } from "$bindings/settings";
import {
  Action,
  Purpose,
  type Change,
  type Connection,
} from "$bindings/savedconnection";
import {
  applyModelOptions,
  applyModel,
  applyModelType,
  modelFor,
  modelOptions,
  savedModelOptions,
  knownFirst,
  modelTypes,
} from "$lib/utils/modelSettings";
import {
  liveDictationBlocked,
  liveDictationPatch,
} from "$lib/utils/liveDictation";
import {
  defaultConnectionUses,
  manualConnectionNames,
  plainHTTPReach,
  reusableConnection,
  suggestedConnectionName,
} from "$lib/utils/connectionSetup";
import { AuthenticationMode } from "$lib/state";
import { ID } from "$bindings/compatibility";
import { ID as ModelProfile, type Profile } from "$bindings/modelprofile";
import type {
  Settings,
  ConnectionResult,
  Device,
  ProfileDescriptor,
} from "$lib/state";
import { appearanceRestartRequired } from "$lib/appearance";
import {
  settingsValidationIssue,
  type SettingsValidationIssue,
} from "$lib/utils/settingsValidation";
import {
  microphoneChoiceFor,
  microphoneIDFor,
  microphoneMissing,
  usableDevices,
} from "$lib/utils/microphone";
import type { SessionMessages } from "./messages.svelte";
import { ServerChecks } from "./server-checks.svelte";
import type * as SettingsBindings from "$bindings/settings/service";
import type * as InputBindings from "$bindings/input/service";
import type * as ConnectionBindings from "$bindings/connection/service";
export interface SettingsEditorServices {
  settings: Pick<
    typeof SettingsBindings,
    | "GetSettings"
    | "GetPostProcessingProfiles"
    | "ModelProfilesFor"
    | "RetryConfiguration"
    | "ResetConfiguration"
    | "SaveSettings"
  >;
  input: Pick<typeof InputBindings, "ListMicrophones">;
  connection: Pick<
    typeof ConnectionBindings,
    "ListSpeechVoices" | "TestSavedConnection" | "TestServer"
  >;
}

type QuickSettingsField =
  | "speech-controls"
  | "voice-transcription"
  | "microphone"
  | "vad-enabled"
  | "silence-splitting"
  | "delivery"
  | "history-enabled"
  | "appearance"
  | "overlay-enabled"
  | "stt-model"
  | "stt-language"
  | "processing-enabled"
  | "processing-model"
  | "processing-profile"
  | "processing-controls";

const PURPOSES = [
  Purpose.Voice,
  Purpose.Transcription,
  Purpose.Cleanup,
  Purpose.Speech,
];

/**
 * The saved settings, the edits not saved yet, and the one server being
 * edited. Changes are sent one at a time, each built from the newest saved
 * settings, so a slow save never undoes something chosen while it ran.
 */
export class SettingsEditor {
  /** What Go confirmed last. */
  applied = $state<Settings | null>(null);
  /** What the settings pages edit. It differs only until the next save. */
  draft = $state<Settings | null>(null);
  #modelDrafts = $state<Edit[]>([]);
  connectionDraft = $state<
    | (Pick<Connection, "id" | "name" | "details" | "hasCredential"> & {
        uses: Purpose[];
        creating: boolean;
        credentialDraft: string;
        clearCredential: boolean;
      })
    | null
  >(null);
  #connectionBaseline = "";

  validationIssue = $state<SettingsValidationIssue | null>(null);
  /** The last save of the draft failed; the edits are still here. */
  saveFailed = $state(false);
  /** Edits are on their way. Pages stay usable. */
  savingDraft = $state(false);
  /** A change that others must wait for, such as a server or a model list. */
  saving = $state(false);
  setupCompleting = $state(false);
  configurationRetrying = $state(false);
  configurationResetting = $state(false);
  quickSettingsPending = $state<QuickSettingsField[]>([]);

  processingProfiles = $state<ProfileDescriptor[]>([]);
  #profilesReadID = 0;
  devices = $state<Device[]>([]);
  devicesBusy = $state(false);
  /** Before the first list arrives, an empty one says nothing. */
  devicesListed = $state(false);
  voicesBusy = $state(false);
  #voices = $state<VoicesResult | null>(null);
  #voicesInput = $state("");

  /** What is known about each saved server. */
  readonly checks: ServerChecks;
  readonly #service: SettingsEditorServices;
  readonly #messages: SessionMessages;
  readonly #refreshHistory: () => Promise<void>;
  #changes: Promise<unknown> = Promise.resolve();
  /** The edits being saved right now. */
  #sent: Settings | null = null;
  #disposed = false;

  constructor(
    service: SettingsEditorServices,
    messages: SessionMessages,
    refreshHistory: () => Promise<void>,
    runtime?: RuntimeMetadataSource,
  ) {
    this.#service = service;
    this.#messages = messages;
    this.#refreshHistory = refreshHistory;
    this.checks = new ServerChecks(
      (id) => service.connection.TestSavedConnection(id),
      () => this.applied,
      () => this.saving || !!this.applied?.configuration.recoveryRequired,
      runtime,
    );
  }

  /** Nothing else may change settings while one of these is running. */
  get busy(): boolean {
    return (
      this.saving ||
      this.setupCompleting ||
      this.configurationRetrying ||
      this.configurationResetting ||
      this.quickSettingsPending.length > 0
    );
  }

  /** The draft as one comparable value; it changes with every edit. */
  draftKey = $derived(JSON.stringify([this.draft, this.#modelDrafts]));
  /** There are edits on the settings pages that are not saved yet. */
  runtimeDirty = $derived(
    this.#modelDrafts.length > 0 ||
      JSON.stringify(this.draft) !== JSON.stringify(this.applied),
  );

  get dirty(): boolean {
    return this.runtimeDirty || this.connectionDirty;
  }

  // Only non-credential fields enter the comparison snapshot. A replacement
  // key stays solely in the transient form and is checked for presence.
  #connectionFields(): string {
    const form = this.connectionDraft;
    return form
      ? JSON.stringify({
          name: form.name,
          uses: [...form.uses].sort(),
          details: form.details,
        })
      : "";
  }

  get connectionDirty(): boolean {
    const form = this.connectionDraft;
    return (
      form !== null &&
      (form.credentialDraft !== "" ||
        form.clearCredential ||
        this.#connectionFields() !== this.#connectionBaseline)
    );
  }

  /** Runs one settings change after those already asked for. */
  #next<T>(change: () => Promise<T>): Promise<T> {
    const result = this.#changes.then(change);
    this.#changes = result.catch(() => undefined);
    return result;
  }

  #send(
    settings: Settings,
    change: Omit<SaveSettingsRequest, "settings"> = {},
  ): Promise<Settings> {
    if (this.#disposed) return Promise.reject(new Error("The window closed."));
    const connections = this.applied?.savedConnections;
    return this.#service.settings.SaveSettings({
      ...(connections?.entries?.length
        ? { expectedConnections: { ...connections.selected } }
        : {}),
      ...change,
      settings,
    });
  }

  /**
   * Takes settings confirmed by Go, keeping edits made since `base`. Answers
   * and events can arrive out of order, so an older one is ignored.
   */
  #adopt(
    saved: Settings,
    base = this.applied,
    sent = this.#sent ?? base ?? undefined,
  ) {
    if (this.#disposed) return;
    if (this.applied && saved.revision < this.applied.revision) return;
    const next = copySettings(saved);
    this.draft =
      base && this.draft && !next.configuration.recoveryRequired
        ? mergeSettings(base, copySettings(this.draft), next, sent)
        : copySettings(next);
    this.applied = next;
  }

  /** Settings that replace everything on screen, edits included. */
  #replace(saved: Settings) {
    if (this.#disposed) return;
    this.#modelDrafts = [];
    this.validationIssue = null;
    this.saveFailed = false;
    this.applied = copySettings(saved);
    this.draft = copySettings(saved);
    this.cancelConnectionEdit();
  }

  /** Settings changed somewhere else, or were read again. */
  applySettingsSnapshot(settings: Settings) {
    if (settings.configuration.recoveryRequired) this.#replace(settings);
    else this.#adopt(settings);
  }

  /**
   * Saves the edits made so far, after any change already on its way. True
   * means nothing is left to save.
   */
  save(): Promise<boolean> {
    return this.#next(() => this.#saveDraft());
  }

  async #saveDraft(): Promise<boolean> {
    if (this.#disposed || !this.draft || !this.applied) return false;
    if (this.saveFailed) this.#messages.dismissError();
    this.saveFailed = false;
    this.validationIssue = null;
    for (const purpose of PURPOSES) this.#retainModelDraft(purpose);
    if (!this.runtimeDirty) return true;
    const sent = copySettings(this.draft);
    const modelEdits = $state.snapshot(this.#modelDrafts);
    const sentEdits = new Set(modelEdits.map((edit) => JSON.stringify(edit)));
    const previous = this.applied;
    this.savingDraft = true;
    this.#sent = sent;
    try {
      const saved = await this.#send(sent, { modelEdits });
      if (this.#disposed) return false;
      this.#adopt(saved, sent, sent);
      this.#modelDrafts = this.#modelDrafts.filter(
        (edit) => !sentEdits.has(JSON.stringify(edit)),
      );
      if (
        appearanceRestartRequired(saved) &&
        !appearanceRestartRequired(previous)
      )
        this.#messages.announce(
          "Restart the app to apply the appearance change.",
        );
      if (saved.historyEnabled !== previous.historyEnabled)
        await this.#refreshHistory();
      return true;
    } catch (cause) {
      if (!this.#disposed) {
        this.saveFailed = true;
        this.validationIssue = settingsValidationIssue(cause);
        if (!this.validationIssue) this.#messages.fail(cause);
      }
      return false;
    } finally {
      this.#sent = null;
      this.savingDraft = false;
    }
  }

  /** Drops edits that cannot be saved. */
  discardSettingsDraft() {
    if (this.saveFailed) this.#messages.dismissError();
    this.saveFailed = false;
    this.validationIssue = null;
    this.#modelDrafts = [];
    if (this.applied) this.draft = copySettings(this.applied);
  }

  /**
   * One change that must finish before the next, starting from everything
   * edited so far. The fields wait for it.
   */
  async #exclusive(
    change: () => Promise<Settings>,
    done?: (saved: Settings) => void,
  ): Promise<boolean> {
    if (this.#disposed || this.saving || !this.applied) return false;
    this.saving = true;
    try {
      if (!(await this.save())) return false;
      const saved = await this.#next(change);
      if (this.#disposed) return false;
      this.#adopt(saved);
      done?.(saved);
      return true;
    } catch (cause) {
      if (!this.#disposed) this.#messages.fail(cause);
      return false;
    } finally {
      this.saving = false;
    }
  }

  isQuickSettingsPending(field: QuickSettingsField): boolean {
    return this.quickSettingsPending.includes(field);
  }

  /** Changes one thing from the main window, apart from any edits. */
  async updateQuickSettings(
    patch: QuickSettingsPatch,
    field: QuickSettingsField,
  ): Promise<boolean> {
    if (this.#disposed || !this.applied || this.isQuickSettingsPending(field))
      return false;
    this.quickSettingsPending = [...this.quickSettingsPending, field];
    this.#messages.dismissError();
    try {
      const saved = await this.#next(() =>
        this.#send(quickSettingsDraft(this.applied!, patch)),
      );
      if (this.#disposed) return false;
      this.#adopt(saved);
      return true;
    } catch (cause) {
      if (!this.#disposed) this.#messages.fail(cause);
      return false;
    } finally {
      this.quickSettingsPending = this.quickSettingsPending.filter(
        (pending) => pending !== field,
      );
    }
  }

  async completeSetup(): Promise<boolean> {
    if (this.#disposed || !this.applied || this.setupCompleting) return false;
    this.setupCompleting = true;
    this.#messages.dismissError();
    try {
      const saved = await this.#next(() =>
        this.#send({ ...copySettings(this.applied!), setupCompleted: true }),
      );
      this.#adopt(saved);
      return !this.#disposed;
    } catch (cause) {
      if (!this.#disposed) this.#messages.fail(cause);
      return false;
    } finally {
      this.setupCompleting = false;
    }
  }

  get microphoneChoice(): string {
    return microphoneChoiceFor(this.draft?.microphoneID);
  }

  chooseMicrophone(choice: string) {
    if (this.draft) this.draft.microphoneID = microphoneIDFor(choice);
  }

  async refreshDevices() {
    if (this.#disposed || this.devicesBusy) return;
    this.#messages.dismissError();
    this.devicesBusy = true;
    try {
      const devices = await this.#service.input.ListMicrophones();
      if (!this.#disposed) {
        this.devices = usableDevices(devices);
        this.devicesListed = true;
      }
    } catch (cause) {
      if (!this.#disposed) this.#messages.fail(cause);
    } finally {
      this.devicesBusy = false;
    }
  }

  /** The microphone dictation would use is not connected. */
  get microphoneUnavailable(): boolean {
    return (
      this.devicesListed &&
      !this.devicesBusy &&
      !!this.applied &&
      (!this.devices.length ||
        microphoneMissing(
          microphoneChoiceFor(this.applied.microphoneID),
          this.devices,
        ))
    );
  }

  /**
   * Looks again when the list says the chosen microphone is missing, since it
   * may be back, or when a recording just lost its microphone. It works behind
   * the page, so it reports nothing and leaves a good list alone.
   */
  async recheckDevices(lost = false): Promise<void> {
    if (this.#disposed || this.devicesBusy || !this.applied) return;
    if (this.devicesListed && !this.microphoneUnavailable && !lost) return;
    try {
      const devices = await this.#service.input.ListMicrophones();
      if (!this.#disposed && !this.devicesBusy)
        this.devices = usableDevices(devices);
      this.devicesListed = true;
    } catch {
      // The warning already on screen, or the failed recording, says enough.
    }
  }

  async load(): Promise<boolean> {
    if (this.#disposed) return false;
    const results = await Promise.all([
      this.refresh(),
      this.#loadProcessingProfiles(),
    ]);
    return results.every(Boolean);
  }

  async #loadProcessingProfiles(): Promise<boolean> {
    const readID = ++this.#profilesReadID;
    try {
      const processingProfiles =
        await this.#service.settings.GetPostProcessingProfiles();
      if (this.#disposed || readID !== this.#profilesReadID) return false;
      this.processingProfiles = processingProfiles ?? [];
      return true;
    } catch (cause) {
      if (!this.#disposed && readID === this.#profilesReadID)
        this.#messages.fail(cause);
      return false;
    }
  }

  /** Reads the settings again after Go changed them. */
  async refresh(): Promise<boolean> {
    if (this.#disposed) return false;
    try {
      const settings = await this.#service.settings.GetSettings();
      if (this.#disposed) return false;
      this.applySettingsSnapshot(settings);
      return true;
    } catch (cause) {
      if (!this.#disposed) this.#messages.fail(cause);
      return false;
    }
  }

  async retryConfiguration(): Promise<boolean> {
    if (
      this.#disposed ||
      this.configurationRetrying ||
      this.configurationResetting
    )
      return false;
    this.configurationRetrying = true;
    this.#messages.dismissError();
    try {
      const settings = await this.#service.settings.RetryConfiguration();
      if (this.#disposed) return false;
      this.#replace(settings);
      if (settings.configuration.recoveryRequired) return false;
      this.#messages.announce("Saved settings loaded successfully.");
      await Promise.all([this.refreshDevices(), this.#refreshHistory()]);
      return true;
    } catch (cause) {
      if (!this.#disposed) this.#messages.fail(cause);
      return false;
    } finally {
      this.configurationRetrying = false;
    }
  }

  async resetConfiguration(): Promise<boolean> {
    if (
      this.#disposed ||
      this.configurationRetrying ||
      this.configurationResetting
    )
      return false;
    this.configurationResetting = true;
    this.#messages.dismissError();
    try {
      const settings = await this.#service.settings.ResetConfiguration();
      if (this.#disposed) return false;
      this.#replace(settings);
      this.#messages.announce(
        "Settings reset. Review the setup before starting transcription.",
      );
      await Promise.all([this.refreshDevices(), this.#refreshHistory()]);
      return true;
    } catch (cause) {
      if (!this.#disposed) this.#messages.fail(cause);
      return false;
    } finally {
      this.configurationResetting = false;
    }
  }

  beginConnection(connection?: Connection, purpose = Purpose.Voice) {
    if (this.#disposed || this.saving || connection?.builtIn) return;
    this.#messages.clear();
    this.connectionDraft = {
      id: connection?.id ?? "",
      name: connection?.name ?? "",
      uses: connection
        ? [...(connection.uses ?? [])]
        : defaultConnectionUses(purpose),
      hasCredential: connection?.hasCredential ?? false,
      creating: !connection,
      details: connection
        ? { ...connection.details, headers: { ...connection.details.headers } }
        : {
            compatibilityProfile: ID.Generic,
            baseURL: "",
            allowInsecureHTTP: false,
            authenticationMode: AuthenticationMode.AuthenticationModeNone,
            healthPath: "",
            headers: {},
          },
      credentialDraft: "",
      clearCredential: false,
    };
    this.#connectionBaseline = this.#connectionFields();
  }

  cancelConnectionEdit() {
    this.connectionDraft = null;
    this.#connectionBaseline = "";
  }

  async saveConnection(activateFor?: Purpose): Promise<boolean> {
    const form = this.connectionDraft;
    if (!form) return false;
    const reach = plainHTTPReach(form.details.baseURL);
    return this.changeConnection(
      {
        action: form.creating ? Action.Create : Action.Update,
        ...(activateFor ? { activateFor } : {}),
        uses: [...form.uses],
        id: form.id,
        name:
          form.name.trim() ||
          suggestedConnectionName(
            form.details,
            manualConnectionNames(this.applied?.savedConnections),
            this.applied?.compatibilityProfiles,
          ),
        // Plain HTTP that never leaves this computer needs no extra permission,
        // and an encrypted address does not keep one given earlier.
        details: {
          ...form.details,
          allowInsecureHTTP:
            reach === "network"
              ? form.details.allowInsecureHTTP
              : reach === "computer",
        },
      },
      form.credentialDraft,
      form.clearCredential,
    );
  }
  /**
   * Uses the server another transcription workflow already has, with its model.
   * Each step is an ordinary confirmed save, so stopping part-way leaves a
   * connection the user can finish by hand.
   */
  async reuseConnection(purpose: Purpose): Promise<boolean> {
    const offer = this.applied && reusableConnection(this.applied, purpose);
    if (!offer) return false;
    const { connection, model, from } = offer;
    if (
      !connection.uses?.includes(purpose) &&
      !(await this.changeConnection({
        action: Action.Update,
        id: connection.id,
        name: connection.name,
        uses: [...(connection.uses ?? []), purpose],
        details: connection.details,
      }))
    )
      return false;
    if (
      !(await this.changeConnection({
        action: Action.Select,
        purpose,
        id: connection.id,
        name: "",
      }))
    )
      return false;
    if (!this.applied || !this.draft) return true;
    if (modelFor(this.applied, purpose)) return true;
    const options = modelOptions(this.applied, from);
    // A live model also reads recordings when this server knows it for both.
    const shared =
      model ||
      (modelTypes(this.applied, purpose).some(
        ({ id }) => id === options.profile && id !== ModelProfile.Generic,
      )
        ? modelFor(this.applied, from)
        : "");
    if (!shared) return true;
    applyModelOptions(this.draft, purpose, shared, options);
    if (await this.save()) return true;
    this.discardSettingsDraft();
    return false;
  }
  /** The kinds of model Freehand knows on a server that is not saved yet. */
  async modelTypesFor(backend: ID, purpose: Purpose): Promise<Profile[]> {
    return knownFirst(
      (await this.#service.settings.ModelProfilesFor(backend, purpose)) ?? [],
    );
  }

  /** Turns a feature on with a model from the server it now uses. */
  async setUpModel(
    purpose: Purpose,
    model: string,
    type: ModelProfile | null,
  ): Promise<boolean> {
    return this.#exclusive(() => {
      const next = copySettings(this.applied!);
      if (
        !applyModel(next, purpose, model) ||
        (type && !applyModelType(next, purpose, type))
      )
        throw new Error("The settings changed. Try again.");
      if (purpose === Purpose.Cleanup) next.postProcessing.enabled = true;
      // Someone choosing a live model expects words while they speak, as local
      // setup already gives them, unless they asked to have text at the end.
      if (
        purpose === Purpose.Voice &&
        next.liveInsert &&
        !liveDictationBlocked(next)
      )
        Object.assign(
          next.voiceTranscription,
          liveDictationPatch(true).voiceTranscription,
        );
      if (purpose === Purpose.Speech) {
        next.textToSpeech.enabled = true;
        next.textToSpeech.speed ||= 1;
      }
      return this.#send(next);
    });
  }

  /**
   * Reads one unsaved server's metadata with the credential typed for it. An
   * address nobody has saved never receives a stored credential.
   */
  async probeServer(
    purpose: Purpose,
    details: Connection["details"],
    credentialDraft: string,
  ): Promise<ConnectionResult> {
    return connectionModelsForPurpose(
      await this.#service.connection.TestServer({
        purpose,
        details,
        credentialDraft,
      }),
      purpose,
    );
  }

  async changeConnection(
    change: Change,
    credentialDraft = "",
    clearCredential = false,
  ): Promise<boolean> {
    this.#messages.clear();
    return this.#exclusive(
      () =>
        this.#send(copySettings(this.applied!), {
          connectionChange: change,
          connectionCredentialDraft: credentialDraft,
          clearConnectionCredential: clearCredential,
        }),
      () => {
        if (credentialDraft || clearCredential) this.checks.forget(change.id);
        this.cancelConnectionEdit();
        // Choosing a server shows its own result on the page.
        if (change.action === Action.Delete)
          this.#messages.announce("Server deleted.");
        else if (change.action !== Action.Select && !change.activateFor)
          this.#messages.announce("Server saved.");
      },
    );
  }

  #retainModelDraft(purpose: Purpose) {
    if (!this.draft || !this.applied) return;
    const model = modelFor(this.draft, purpose),
      connectionID = this.draft.savedConnections.selected?.[purpose];
    if (!model || !connectionID) return;
    const options = modelOptions(this.draft, purpose);
    const baseline =
      model === modelFor(this.applied, purpose)
        ? modelOptions(this.applied, purpose)
        : savedModelOptions(this.draft, purpose, model);
    const rest = this.#modelDrafts.filter(
      (e) =>
        !(
          e.purpose === purpose &&
          e.connectionID === connectionID &&
          e.model === model
        ),
    );
    this.#modelDrafts =
      baseline && JSON.stringify(options) === JSON.stringify(baseline)
        ? rest
        : [...rest, { connectionID, purpose, model, options }];
  }
  chooseModel(purpose: Purpose, model: string): boolean {
    if (
      !this.draft ||
      !this.applied ||
      this.saving ||
      this.configurationRetrying ||
      this.configurationResetting
    )
      return false;
    model = model.trim();
    if (model === modelFor(this.draft, purpose)) return true;
    // Choosing the first model is setting the feature up, so it starts out on.
    // The switch is on the same page.
    const first = !modelFor(this.draft, purpose) && !!model;
    this.#retainModelDraft(purpose);
    const cached = this.#modelDrafts.find(
      (e) =>
        e.purpose === purpose &&
        e.connectionID === this.draft?.savedConnections.selected?.[purpose] &&
        e.model === model,
    );
    if (cached) applyModelOptions(this.draft, purpose, model, cached.options);
    else if (!applyModel(this.draft, purpose, model)) return false;
    if (first && purpose === Purpose.Cleanup)
      this.draft.postProcessing.enabled = true;
    if (first && purpose === Purpose.Speech)
      this.draft.textToSpeech.enabled = true;
    return true;
  }

  forgetModel(purpose: Purpose): Promise<boolean> {
    return this.#exclusive(
      () =>
        this.#send(copySettings(this.applied!), {
          forgetModel: {
            connectionID: this.checks.selectedID(purpose),
            purpose,
            model: modelFor(this.applied!, purpose),
          },
        }),
      () =>
        this.#messages.announce(
          "Model preferences forgotten. Choose a model to continue.",
        ),
    );
  }

  /** What a list of voices belongs to: one model on one unchanged server. */
  #voiceInput(settings: Settings | null): string {
    const id = this.checks.selectedID(Purpose.Speech);
    return JSON.stringify([
      id,
      this.checks.identity(id),
      settings?.textToSpeech.model,
    ]);
  }

  get voices(): VoicesResult | null {
    return this.voicesFor(this.draft);
  }

  voicesFor(settings: Settings | null): VoicesResult | null {
    return this.#voicesInput === this.#voiceInput(settings)
      ? this.#voices
      : null;
  }

  async discoverVoices(applied = false) {
    const current = () => (applied ? this.applied : this.draft);
    const settings = current();
    const connectionID = this.checks.selectedID(Purpose.Speech);
    if (this.voicesBusy || !connectionID || !settings) return;
    const input = this.#voiceInput(settings);
    this.voicesBusy = true;
    let result: VoicesResult;
    try {
      result = await this.#service.connection.ListSpeechVoices({
        connectionID,
        model: settings.textToSpeech.model,
      });
    } catch {
      result = {
        voices: [],
        scope: VoiceScope.$zero,
        errorKind: "network",
        httpStatus: 0,
        latencyMilliseconds: 0,
        truncated: false,
      };
    } finally {
      this.voicesBusy = false;
    }
    if (!this.#disposed && input === this.#voiceInput(current())) {
      this.#voices = result;
      this.#voicesInput = input;
    }
  }

  dispose() {
    if (this.#disposed) return;
    this.#disposed = true;
    this.checks.dispose();
    this.cancelConnectionEdit();
  }
}
