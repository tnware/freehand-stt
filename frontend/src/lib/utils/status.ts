import { State, type Status } from "$lib/state";

/** States from which the record control may be pressed. */
const TOGGLEABLE: State[] = [State.Idle, State.Failed, State.Recording];

export const canToggleRecording = (status: Status, busy: boolean): boolean =>
  !busy && TOGGLEABLE.includes(status.state);

export const isRecording = (status: Status): boolean =>
  status.state === State.Recording;

/**
 * Copy-required preserves the transcript for explicit action. It may mean
 * manual copy, rejected capture/validation, or incomplete dispatch. This flag
 * alone proves neither focus movement nor that no text was posted.
 */
export const isCopyRequired = (status: Status): boolean =>
  status.state === State.Failed && status.canCopy && !status.startRejected;

/** Delivery fell short of what was asked. Manual copy waits here by choice. */
export const isDeliveryProblem = (status: Status): boolean =>
  isCopyRequired(status) && !status.copyExpected;

export const isFailure = (status: Status): boolean =>
  status.state === State.Failed && (!status.canCopy || !!status.startRejected);

/**
 * The line for the messages channel, or "" when the transport already says enough.
 *
 * Only two states need more words than the transport has room for: a genuine
 * failure carries the reason, and copy-required preserves the backend's bounded
 * delivery explanation without inventing a focus or dispatch outcome.
 */
export const statusMessage = (status: Status): string => {
  if (isCopyRequired(status)) {
    if (status.copyExpected) return status.attention ? (status.message ?? "") : "";
    return (
      status.message ||
      "Copy the transcript and paste it where you want it. Check the target for any text already inserted before pasting."
    );
  }
  if (isFailure(status)) {
    return status.message || "The recording could not be transcribed.";
  }
  return "";
};

/**
 * A run that ended normally but not as the user might expect: nothing was
 * heard, or the text was not cleaned up. "" when there is nothing to add.
 */
export const outcomeNote = (status: Status): string =>
  status.state === State.Idle && status.attention ? (status.message ?? "") : "";

/** The note is about a run that left no transcript of its own to read. */
export const emptyOutcomeNote = (status: Status): string =>
  !status.transcript || status.transcriptKept ? outcomeNote(status) : "";
