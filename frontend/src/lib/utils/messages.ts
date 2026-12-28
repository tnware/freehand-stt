/**
 * The messages channel carries only what the surrounding UI cannot say for
 * itself. The transport states its own progress and the status strip states the
 * connection, so a message here is either an action that failed or one that
 * succeeded quietly.
 */

export type MessageTone = "error" | "success";

export type Message = {
  /** Stable across renders, so an unchanged message does not re-animate. */
  id: string;
  tone: MessageTone;
  text: string;
  /** Omitted for messages the state owns: they clear when the state does. */
  onDismiss?: () => void;
};
