/** Why a round failed, for the log and its owner. Never a word of the answer, a header, the address or the secret. */
export type PollFailure =
  | "call-not-available" | "not-allowed" | "no-bot" | "call-refused" | "script-failed" | "only-reads" | "no-secret" | "secret-in-clear" | "blocked-address" | "unreachable" | "timeout" | "status" | "busy" | "denied" | "too-large" | "not-json"
  | "page-not-sent" | "page-elsewhere" | "same-page" | "too-many-pages" | "no-items" | "too-many-items" | "no-key" | "same-key" | "cursor" | "internal";

export class PollFailed extends Error {
  readonly why: PollFailure;
  /** How long the system asked to be left alone, when it did. */
  readonly askedMs: number;
  constructor(why: PollFailure, askedMs = 0) { super(`The poll failed: ${why}`); this.why = why; this.askedMs = askedMs; }
}
