// The lines of work of a bot (ADR 0034) as `/api/bots/:id/lines` tells them.
export type LineOrigin = "person" | "room" | "item" | "contact" | "group";
export type LineOutcome = "done" | "handed-over" | "failed" | "cancelled";
export type BlockedBy = "question" | "approval" | "limit" | "failure" | "paused";
export type SessionStatus = "queued" | "working" | "waiting" | "done" | "failed" | "cancelled";

/** Where a line stands, with nothing of what is said in it. */
export interface LineView {
  id: string;
  origin: LineOrigin;
  /** What the configuration calls this kind of line. */
  label: string | null;
  /** The person or the room, when it is of one. */
  name: string | null;
  /** It is the one of the person who asks, with this bot. */
  mine: boolean;
  sessions: number;
  /** Null: no turn of it was followed yet. */
  status: SessionStatus | null;
  blocked: BlockedBy | null;
  /** No turn begins in it, and what arrives waits. */
  paused: boolean;
  /** An operator answers in it in place of the bot. */
  taken: { by: string; mine: boolean; at: number } | null;
  /** Work it handed on and waits for: to which bot, and in which room when it is there. Never what it is. Null: one whoever asks does not see. */
  handedOn: { bot: string | null; room: string | null }[];
  since: number;
  /** For who operates the bot alone: how many messages of it did not leave, when any did not. */
  failedOuts?: number;
}
/** What `POST /api/bots/:id/lines/:line/actions` takes. `text`: what to say, for `guide` alone; `session`: the conversation to say it in, else the one last used. */
export const LINE_ACTIONS = ["guide", "pause", "resume", "cancel", "take", "return"] as const;
export type LineActionName = (typeof LINE_ACTIONS)[number];
/** `changed`: false when the line already stood so. */
export interface LineActed { changed: boolean; line: LineView }
/** `GET /api/bots/:id/lines?page=`: the latest first. */
export interface LinesPage { lines: LineView[]; total: number }

export interface LineSessionView {
  thread: string;
  openedAt: number;
  endedAt: number | null;
  outcome: LineOutcome | null;
  /** `stale`: its words miss what happened since. */
  state: { goal: string; done: string[]; pending: string[]; blocked: BlockedBy | null; status: SessionStatus; stale: boolean; at: number } | null;
}
/** A row of a conversation as whoever operates the bot reads it: of a tool only its name and whether it worked, of a file only its name. */
/** Where what an operator wrote to who the line is with stands on its way there. `web`: they wrote last on the web, and read
 * it there. `why`: what kept it, or `nowhere`: there is no way to reach them any more; `not-sent`: the server stopped before
 * it was on its way, and the same words with the same `sendId` go again. `blocked`: by an admin; `asked`: they asked for no
 * more messages; `blocked-by-them`: they blocked the channel on the service. */
export type LineOut = { is: "going" | "sent" | "web" } | { is: "failed"; why: LineNotOut };
export const LINE_NOT_OUT = [
  "nowhere", "not-sent",
  // What a start waited for until it was given up (server/messengers/starts.ts); an answer waits for none of them.
  "reminder", "insisting", "hours", "day-limit", "same-text", "restored",
  "channel-off", "no-link", "no-permission", "blocked", "asked", "blocked-by-them", "not-owner", "not-linked", "other-account",
  "window", "window-late", "window-no-reminder", "window-closed", "gone", "too-large", "unsupported", "template", "held-back", "payment", "too-many", "paced", "in-doubt", "no-file", "unreadable", "closed",
] as const;
export type LineNotOut = (typeof LINE_NOT_OUT)[number];
export interface LineMessage {
  id: string;
  at: number;
  role: "bot" | "user";
  kind: string;
  text?: string;
  /** The teammate that wrote it, or whoever operates the bot. */
  by?: string;
  /** Written to guide the bot, by someone whose conversation it is not. */
  operator?: true;
  /** What came of work a bot handed on, in a contact's line: not their words. */
  work?: true;
  tool?: { name: string; ok?: boolean };
  /** `requestId`: what answers or undoes it. */
  card?: { title: string; subtitle?: string; requestId?: string; answered?: string; autoApplied?: true };
  files?: string[];
  /** For who operates the bot alone, on what went to who the line is with. */
  out?: LineOut;
}
/** What `POST /api/bots/:id/lines/:line/reply { text, sendId }` answers. `repeated`: it was said before. */
export interface LineReplySent { repeated: boolean; session: string; message: LineMessage }
/** `GET /api/bots/:id/lines/:line?session=&before=&limit=`. */
export interface LineDetail {
  line: LineView;
  /** The latest first. */
  sessions: LineSessionView[];
  notes: string;
  /** The session whose messages these are, oldest first; null for a line with none. */
  session: string | null;
  messages: LineMessage[];
  /** What the action route would take from this reader now. */
  can: LineActionName[];
  /** What `before` takes for the page before this one. */
  earlier: string | null;
}

export const LINE_EVENT_KINDS = ["opened", "working", "done", "handed-over", "failed", "cancelled", "paused", "resumed", "taken", "returned", "guided"] as const;
export type LineEventKind = (typeof LINE_EVENT_KINDS)[number];

export interface LineTally {
  sessions: number;
  /** As they stand now; the four after it are of those that ended in the time asked for. */
  open: number;
  done: number;
  handedOver: number;
  failed: number;
  cancelled: number;
  turns: number;
  /** From the start to the end of each session that ended. */
  durationMs: number;
  /** Null: no turn has a known cost. */
  costUsd: number | null;
  /** The turns whose cost is not known. */
  unpriced: number;
}
/** `label`: what the configuration calls this kind of line. */
export interface LineCounts { since: number; total: LineTally; kinds: (LineTally & { origin: LineOrigin; label: string | null })[] }
/** One thing that happened to a line, with nothing of what is said in it. The names are for the bot's operators alone. */
export interface LineEventView {
  id: number;
  line: string;
  origin: LineOrigin;
  label: string | null;
  /** The person or the room, when the line is of one. */
  name: string | null;
  kind: LineEventKind;
  at: number;
  /** Null: the bot's own work, or the server. */
  by: { kind: "person" | "bot"; name: string | null } | null;
  /** The line that goes on, when it was handed over. */
  to: string | null;
  costUsd: number | null;
}
/** `GET /api/bots/:id/lines/counts?since=&before=&limit=`: the latest event first. `earlier`: what `before` takes for the page before. */
export interface LineOperationView { counts: LineCounts; events: LineEventView[]; earlier: number | null }
