import { ID } from "$bindings/compatibility";
import { ID as ModelProfile } from "$bindings/modelprofile";
import { Action, Purpose } from "$bindings/savedconnection";
import {
  AuthenticationMode,
  ConnectionErrorKind,
  type ConnectionResult,
} from "$lib/state";
import type { SettingsEditor } from "./editor.svelte";
import { connectionWorkflows } from "$lib/utils/connectionChoices";
import { savedConnectionID } from "$lib/utils/connectionEditor";
import {
  completeServerURL,
  connectionCanServe,
  defaultConnectionUses,
  manualConnectionNames,
  plainHTTPReach,
  suggestedConnectionName,
} from "$lib/utils/connectionSetup";

type Editor = Pick<
  SettingsEditor,
  | "applied"
  | "probeServer"
  | "savedConnectionChecks"
  | "changeConnection"
  | "reuseConnection"
  | "updateQuickSettings"
>;

/** An address without a path usually still needs the API's own prefix. */
export function serverAddresses(value: string, profile: ID): string[] {
  const address = completeServerURL(value);
  if (profile === ID.WhisperCPP) return [address];
  try {
    const url = new URL(address);
    if (url.pathname === "/" && !url.search)
      return [address, `${url.origin}/v1`];
  } catch {
    // Go reports an address it cannot use; this only offers a second one.
  }
  return [address];
}

/** Why a server could not be used, in terms of what to change. */
export function serverProblem(result: ConnectionResult, key: boolean): string {
  if (result.errorKind === ConnectionErrorKind.ConnectionErrorCancelled)
    return "The server check was cancelled. Try again.";
  if ([401, 403].includes(result.httpStatus))
    return key
      ? "The server did not accept this API key."
      : "This server needs an API key.";
  switch (result.errorKind) {
    case ConnectionErrorKind.ConnectionErrorDNS:
      return "No server was found at this address. Check it for typos.";
    case ConnectionErrorKind.ConnectionErrorTLS:
      return "The server’s security certificate is not trusted by this computer.";
    case ConnectionErrorKind.ConnectionErrorTimeout:
      return "The server did not answer in time. Check that it is running.";
    case ConnectionErrorKind.ConnectionErrorInvalidSettings:
      if (key)
        return "Check the server address and re-enter the API key without spaces or tabs at either end.";
      return "Check the server address and connection settings.";
    case ConnectionErrorKind.ConnectionErrorInvalidURL:
      return "This address cannot be used. It should look like https://server.example/v1.";
    case ConnectionErrorKind.ConnectionErrorHTTP:
      return `The server answered with an error (HTTP ${result.httpStatus}). Try again later.`;
    default:
      return "Could not reach the server. Check the address and that it is running.";
  }
}

/** It answered, but keeps no model list to read. */
const answersWithoutList = (result: ConnectionResult) =>
  [404, 405].includes(result.httpStatus) ||
  result.errorKind === ConnectionErrorKind.ConnectionErrorResponse;

/**
 * Takes one server from an address to a selected model. Nothing is saved until
 * the server has answered, and checks read metadata only.
 */
export class ServerSetup {
  address = $state("");
  apiKey = $state("");
  profile = $state<ID>(ID.Generic);
  allowUnencrypted = $state(false);
  phase = $state<"address" | "checking" | "model" | "saving">("address");
  error = $state("");
  /** Null when the server answered without a list, so the name is typed. */
  models = $state.raw<string[] | null>(null);
  model = $state("");
  /** The server just saved, for whatever wants to show it next. */
  savedID = $state("");
  #baseURL = "";
  #answer: ConnectionResult | null = null;
  #run = 0;

  constructor(
    private readonly editor: Editor,
    /** The feature that will use it, or null to only add it to the list. */
    private readonly use: () => Purpose | null,
  ) {}

  /** Checks speak the language of one task even when nothing uses the server. */
  private purpose(): Purpose {
    return (
      this.use() ??
      connectionWorkflows.find((task) => this.#can(task.id))?.id ??
      Purpose.Voice
    );
  }
  #profilesFor(purpose: Purpose) {
    const catalog = this.editor.applied?.compatibilityProfiles;
    const list =
      purpose === Purpose.Cleanup
        ? catalog?.postProcessing
        : purpose === Purpose.Speech
          ? catalog?.speech
          : catalog?.transcription;
    return (list ?? []).filter((profile) => profile.available);
  }
  #can(purpose: Purpose) {
    return this.#profilesFor(purpose).some(({ id }) => id === this.profile);
  }

  get busy() {
    return this.phase === "checking" || this.phase === "saving";
  }
  get reach() {
    return plainHTTPReach(completeServerURL(this.address));
  }
  get profiles() {
    const use = this.use();
    const all = (use ? [use] : connectionWorkflows.map(({ id }) => id)).flatMap(
      (purpose) => this.#profilesFor(purpose),
    );
    return [...new Map(all.map((profile) => [profile.id, profile])).values()];
  }
  /** A type picked for one task may not exist for the next. */
  useChanged() {
    if (!this.profiles.some(({ id }) => id === this.profile))
      this.profile = ID.Generic;
  }
  /** The server decides its model, so there is nothing to choose here. */
  get serverLoaded() {
    const purpose = this.purpose();
    return (
      (purpose === Purpose.Voice || purpose === Purpose.Transcription) &&
      !!this.profiles.find((profile) => profile.id === this.profile)
        ?.capabilities.serverLoadedModel
    );
  }
  get canCheck() {
    return (
      !this.busy &&
      !!this.address.trim() &&
      (this.reach !== "network" || this.allowUnencrypted)
    );
  }

  #details(baseURL: string) {
    return {
      compatibilityProfile: this.profile,
      baseURL,
      allowInsecureHTTP: plainHTTPReach(baseURL) !== null,
      authenticationMode: this.apiKey.trim()
        ? AuthenticationMode.AuthenticationModeAPIKey
        : AuthenticationMode.AuthenticationModeNone,
      healthPath: "",
      headers: {},
    };
  }

  async connect(): Promise<boolean> {
    if (!this.canCheck) return false;
    const run = ++this.#run;
    this.phase = "checking";
    this.error = "";
    this.#answer = null;
    this.address = completeServerURL(this.address);
    let first: ConnectionResult | null = null;
    try {
      for (const baseURL of serverAddresses(this.address, this.profile)) {
        const result = await this.editor.probeServer(
          this.purpose(),
          this.#details(baseURL),
          this.apiKey.trim(),
        );
        if (run !== this.#run) return false;
        if (result.errorKind === ConnectionErrorKind.$zero) {
          this.#baseURL = this.address = baseURL;
          this.#answer = result;
          return this.#answered(result.modelIDs ?? []);
        }
        // The address as typed explains the failure better than a guess does.
        first ??= result;
        if (!answersWithoutList(result)) break;
      }
      if (first && answersWithoutList(first)) {
        this.#baseURL = this.address;
        return this.#answered(null);
      }
      this.error = serverProblem(first!, !!this.apiKey.trim());
    } catch {
      if (run !== this.#run) return false;
      this.error = "The server could not be checked. Try again.";
    }
    this.phase = "address";
    return false;
  }

  #answered(models: string[] | null) {
    this.models = models?.length ? models : null;
    this.model = models?.length === 1 ? models[0] : "";
    this.phase = "model";
    return true;
  }

  back() {
    if (this.busy || this.savedID) return;
    this.#run++;
    this.phase = "address";
    this.error = "";
  }

  /** Saves the server with its model, then turns the feature on. */
  async finish(onSaved?: (id: string) => void): Promise<boolean> {
    const applied = this.editor.applied;
    const use = this.use();
    const model = this.model.trim();
    if (
      this.phase !== "model" ||
      !applied ||
      (use && !model && !this.serverLoaded)
    )
      return false;
    const run = this.#run;
    this.phase = "saving";
    this.error = "";
    const details = this.#details(this.#baseURL);
    const candidate = { id: "", name: "", builtIn: false, uses: [], details };
    const known = new Set(
      applied.savedConnections.entries?.map((connection) => connection.id),
    );
    // A retry after the model step failed must not add the server twice.
    if (!this.savedID) {
      const created = await this.editor.changeConnection(
        {
          action: Action.Create,
          ...(use ? { activateFor: use } : {}),
          id: "",
          uses: (use
            ? defaultConnectionUses(use)
            : connectionWorkflows.map(({ id }) => id)
          ).filter((purpose) =>
            connectionCanServe(
              applied,
              { ...candidate, hasCredential: false },
              purpose,
            ),
          ),
          name: suggestedConnectionName(
            this.#baseURL,
            manualConnectionNames(applied.savedConnections),
          ),
          details,
        },
        this.apiKey.trim(),
      );
      if (created)
        this.savedID =
          savedConnectionID(
            this.editor.applied?.savedConnections.entries ?? [],
            undefined,
            known,
          ) ?? "saved";
    }
    const saved =
      !!this.savedID && (!use || (await this.#choose(use, model)));
    // The key belongs to the native credential store from here on.
    if (this.savedID) this.apiKey = "";
    if (run !== this.#run) return saved;
    if (!saved) {
      this.error = "The server could not be saved. Try again.";
      this.phase = "model";
      return false;
    }
    // One server normally does both; an existing choice is never replaced.
    if (use === Purpose.Voice)
      await this.editor.reuseConnection(Purpose.Transcription);
    else if (use === Purpose.Transcription)
      await this.editor.reuseConnection(Purpose.Voice);
    const id = this.savedID;
    if (this.#answer)
      this.editor.savedConnectionChecks = {
        ...this.editor.savedConnectionChecks,
        [id]: this.#answer,
      };
    this.clear();
    onSaved?.(id);
    return true;
  }

  async #choose(purpose: Purpose, model: string): Promise<boolean> {
    switch (purpose) {
      case Purpose.Cleanup:
        return this.editor.updateQuickSettings(
          { postProcessing: { model, enabled: true } },
          "processing-model",
        );
      case Purpose.Speech: {
        const speech = this.editor.applied!.textToSpeech;
        // Playback needs a voice before it can be on; other servers differ.
        const voice = this.editor.applied!.modelProfiles.speech?.find(
          (profile) => profile.id === ModelProfile.Generic,
        )?.voices?.[0];
        return this.editor.updateQuickSettings(
          {
            textToSpeech: {
              model,
              enabled: true,
              voice: speech.voice || voice || "alloy",
              speed: speech.speed || 1,
            },
          },
          "speech-controls",
        );
      }
      case Purpose.Voice:
        return (
          !model ||
          this.editor.updateQuickSettings(
            { voiceTranscription: { model } },
            "voice-transcription",
          )
        );
      default:
        return (
          !model || this.editor.updateQuickSettings({ model }, "stt-model")
        );
    }
  }

  clear() {
    this.#run++;
    this.apiKey = "";
    this.savedID = "";
    this.#answer = null;
    this.address = "";
    this.#baseURL = "";
    this.profile = ID.Generic;
    this.allowUnencrypted = false;
    this.models = null;
    this.model = "";
    this.error = "";
    this.phase = "address";
  }
}
