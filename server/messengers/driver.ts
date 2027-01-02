// What a connection to a messaging service is, to the core (ADR 0035, item 2): what it declares it can do, and how
// messages come and go. The core never asks which service it is. testing/contract.ts is the battery each one passes.

import type { RefusedBecause } from "../../shared/messengers.ts";
export type { RefusedBecause };

export type MediaKind = "image" | "document" | "audio" | "voice";
/** The most bytes a file of each kind may have; 0 where the service takes none. */
export type MediaLimits = Readonly<Record<MediaKind, number>>;

export interface MessengerAbilities {
  /** Whether a bot may write to someone who never wrote: to anyone, only from an approved template, or never. "never" is
   * about the first message alone: who wrote once is still written to, within `replyWindowMs`. */
  starts: "free" | "template" | "never";
  /** How long after someone's last message they may still be answered; null when always. */
  replyWindowMs: number | null;
  /** The groups it takes part in: those that exist already, only those made through it, or none. */
  groups: "existing" | "created" | "none";
  groupReads: "all" | "mentioned" | "by-role";
  /** Whether it tells of who comes into a group. */
  tellsNewcomers: boolean;
  /** Buttons in one question; 0 when the answer is always text. */
  choices: number;
  /** The longest a choice may be, in UTF-16 units; left out where any fits. */
  choiceChars?: number;
  /** `max` in UTF-16 units. */
  text: { max: number; style: "markdown" | "messenger" | "plain" };
  media: { in: MediaLimits; out: MediaLimits };
  /** A sound, a voice note included, goes with no words beside it. */
  soundAlone?: true;
  signals: { read: boolean; typing: boolean };
  extras: readonly ("reactions" | "polls" | "contacts" | "edits")[];
  /** The service calls this server, so it needs a public HTTPS address. */
  needsPublicAddress: boolean;
  /** Sending again with the same `Outgoing.id` never makes a second message. */
  sameIdOnRetry: boolean;
  /** How an invitation reaches the conversation: a link that carries its token, or one with the text ready to send. */
  opensBy: "start-link" | "text-link";
  /** What the people on the other side call the service, where more than one kind of connection reaches it; its kind when
   * left out. */
  service?: string;
}

/** `forgotten`: a secret the connection drops once it has used it, so it is never said to be the one in use, and one
 * left blank on connecting drops what was typed before.
 * `limit`: a whole number of at least `least`, `usual` when left blank; `looser` is the side of `usual` that asks more of the service. */
export interface SetupField { name: string; secret: boolean; optional?: true; forgotten?: true; limit?: { usual: number; least: number; looser: "under" | "over" } }

/** A channel, to its connection. `settings` holds the setup fields that are not secret, and `address` what a connection of
 * it last said by `DriverContext.address`. */
export interface MessengerRef { id: string; kind: string; settings: Readonly<Record<string, string>>; address?: string }

/** A call the service made to this server, by the address of a channel. */
export interface CallRequest { method: "GET" | "POST"; header(name: string): string | undefined; query: URLSearchParams; body: Buffer }
/** `secret`: what was typed to connect the channel; of a channel that is not there, or has none, a key nobody knows. `token`:
 * the one that came with the address. */
export interface CallKeys { secret(name: string): Buffer; token: string }
/** `echo`: it checks the address, and hears `text` back. `proven`: the service made it. Null: anyone may have. */
export type CallProof = { is: "echo"; text: string } | { is: "proven" } | null;

export interface MessengerDriver {
  kind: string;
  can: MessengerAbilities;
  /** What the screen asks to connect a channel. */
  setup: readonly SetupField[];
  /** Its service forbids what it does: whoever connects accepts the risk, each time. */
  risky?: true;
  /** Where a person's id is theirs alone: two channels of one space see the same person under the same id. */
  identitySpace(channel: MessengerRef): string;
  /** The HTTPS address that opens a conversation with the channel, with `text` ready to send or, by a start link, as its
   * token; null while the connection does not know its own address. */
  link(channel: MessengerRef, text: string): string | null;
  /** Security: how a call is told from anyone else's, before there is a connection and with nothing of it read or kept.
   * There exactly when the service calls. Pure, and it compares in a time that says nothing of what it compares.
   * `mayRead` has the headers only, and says whether the body is worth reading. */
  calls?: { mayRead(request: Omit<CallRequest, "body">): boolean; proves(request: CallRequest, keys: CallKeys): CallProof };
  /** Resolves once it is on. Rejects when it could not be; a service that refused says so by `state` first. */
  open(context: DriverContext): Promise<MessengerConnection>;
  /** Takes back what the service keeps of this server, such as its place among the devices of the account. Asked with no
   * connection open, when the channel is turned off (`disabled`: it may be turned on again, and what is kept of it stays) and
   * when it is gone (`removed`: its credential and session are deleted right after). Each does what fits the reason. False
   * when something that had to go may still be there; true also when it was gone already. Given up by `signal`. */
  signOut?(context: Pick<DriverContext, "channel" | "session" | "secrets" | "call" | "signal"> & { reason: "removed" | "disabled" }): Promise<boolean>;
}

/** After `down` or `refused` a connection does nothing more: the core closes it, and opens another when it is time.
 * `limited`: the service lets the account answer, but not start; `until` null when it does not say when that ends. It lasts
 * until the connection says `on` again without it. `why`: what ends it, where that is for someone to do. */
export type ConnectionState = { is: "off" | "connecting" | "pairing" | "down" } | { is: "on"; limited?: { until: number | null; why?: "payment" } } | { is: "refused"; why: RefusedBecause };
/** What the person does to pair the account, good until `until`; null when there is nothing left to do. */
export type PairingStep = { show: "qr" | "code"; value: string; until: number } | null;

export interface SessionEntry {
  /** `kind/id`. */
  name: string;
  value: Buffer;
  /** The service's own id of the conversation it belongs to, and goes with. */
  conversation?: string;
  /** When it is deleted, whatever happens. */
  until?: number;
}

export interface DriverContext {
  channel: MessengerRef;
  secrets: { read(name: string): Buffer | null; write(name: string, value: Buffer): void; clear(): void };
  /** A session made of many parts. `commit` keeps the whole change or, when it throws, none of it, and what it kept is on
   * disk once it returns; a name both removed and written ends up written. Names are as hidden as values. */
  session: {
    read(names: readonly string[]): Map<string, Buffer>;
    names(kind: string): string[];
    commit(change: { write?: readonly SessionEntry[]; remove?: readonly string[] }): void;
  };
  /** The point up to which everything is stored. A connection writes it only after `receive` resolves. */
  cursor: { read(): string | null; write(value: string): void };
  /** What `link` needs and only an open connection learns, such as the account's public name. Kept until the credential
   * changes. */
  address(value: string): void;
  /** The name the service confirmed for the account, each time it is read; empty when it confirmed none. Security: it is
   * the service's own text, shown to who manages the channel alone, and neither stored nor logged. */
  accountName(value: string): void;
  /** Said by a connection that can tell which account it is of, before `open` resolves; the service's own id of it. What it
   * gives is a notebook of that account, which outlives the session. Throws when the channel was of another account and
   * nobody asked to connect it: the channel is `signed-out`, and the connection lets go. */
  account(id: string): { read(): Buffer | null; write(value: Buffer): void };
  /** Resolves once the message is stored. When it rejects, the connection offers the same message again, with the same id. */
  receive(message: Incoming): Promise<void>;
  state(next: ConnectionState): void;
  /** Asked before a connection that keeps what it sent gives it again to who could not read it, by its `Outgoing.id`.
   * Never throws: false when it is not to go, or that cannot be told. */
  mayResend(id: string): boolean;
  /** Whether what is written in that group may be kept before the core has it. Never throws. Absent or false: a connection
   * that keeps what it opened until it is stored keeps nothing of it. */
  keeps?(conversation: string): boolean;
  /** Where the service calls this channel. `ours` tells an address of this server, of this channel or of another, from
   * another system's. */
  call?: { url: string; token: string; ours(url: string): "this" | "other" | null };
  /** The service took a message, by its `Outgoing.id`, and says later that it did not deliver it. */
  notDelivered(id: string, why: RefusedSend): void;
  /** Security: a step opens the account to whoever reads it, so it never goes to a log. */
  pairing(step: PairingStep): void;
  /** Aborted, it is as if `close` had been called; an `open` still under way rejects. */
  signal: AbortSignal;
}

/** A message the service approved beforehand, which goes when free words may not. `fields` are named in `text` as
 * `{{name}}`. `usable`: true, or what is against it: the state the service holds it in, or a part that is not sent here. */
export interface MessageTemplate { name: string; language: string; category: string; text: string; fields: readonly string[]; usable: true | "state" | "unsupported"; state: string }

export interface MessengerConnection {
  /** Never rejects over what the service answered. A connection that is closed or fell sends nothing and says `later`. */
  send(message: Outgoing): Promise<Sent>;
  /** Lets go of a signal the service does not have. */
  show(conversation: string, what: "read" | "typing"): Promise<void>;
  /** Writes the file to `to` part by part, and stops at once when `to` rejects, with its error. Rejects
   * with a `status` when asking for it again would change nothing. */
  media(ref: string, to: MediaSink): Promise<void>;
  /** Who has this phone, in full international form, and the conversation with them; null when nobody at the service does.
   * Only where the service tells. Rejects when it could not ask. Privacy: it writes to nobody, and the core asks it only of
   * someone a person ordered written to, for a service holds many such questions against the account. */
  find?(phone: string): Promise<{ id: string; conversation: string } | null>;
  /** Where a phone, in full international form, is written to, at a service that does not tell who has one: nothing is
   * asked of it, and nothing here says anybody is there. Who is found so is only theirs once the service says their id.
   * Never beside `find`. */
  byPhone?(phone: string): { id: string; conversation: string };
  /** Takes the bot's account out of a group. False when it could not, and it may still be there. */
  leave?(conversation: string): Promise<boolean>;
  /** The groups the account is in, where the service lists them. Rejects when it could not ask. */
  groups?(): Promise<readonly { id: string; name?: string }[]>;
  /** What may be kept of a group may have changed (`DriverContext.keeps`): what it wrote down, or did not, follows. */
  regroup?(): void;
  /** What a proven call brought. Resolves once all of it is stored; when it rejects, the service makes the call again. */
  called?(body: Buffer): Promise<void>;
  /** All the service has, usable or not. There exactly where a bot starts from one. Rejects when it could not ask. */
  templates?(): Promise<readonly MessageTemplate[]>;
  /** Waits for what is being stored; a send with no answer yet ends as `unknown`. May be called again. */
  close(): Promise<void>;
}

export type Sent =
  | { is: "sent"; id: string }
  /** A limit of the service: nothing left. */
  | { is: "later"; afterMs: number }
  /** The connection holds it back for the sake of the account: nothing left, and nothing is wrong. */
  | { is: "later"; afterMs: number; paced: true }
  | { is: "refused"; why: RefusedSend }
  /** It may have left. */
  | { is: "unknown" };
/** `blocked-by-them`: they, on the service. `template`: the service does not take the template as it is. `held-back`: it
 * chose not to deliver. `payment`: it delivers nothing more until it is paid. */
export type RefusedSend = "blocked-by-them" | "window" | "gone" | "too-large" | "unsupported" | "template" | "held-back" | "payment";

export interface Sender {
  /** The service's own hidden id, the only thing that identifies someone. */
  id: string;
  aliases?: readonly string[];
  /** Security: the service did not say who this is, and the id is good for a while only. It is linked to nobody. */
  passing?: true;
  phone?: string;
  name?: string;
}

export interface IncomingMedia {
  /** What `MessengerConnection.media` takes. */
  ref: string;
  /** Security: "voice" is only what the service marks as recorded there. When it does not say that, or whether the message
   * was forwarded, it is "audio": a recording not forwarded counts as the person's own word. */
  kind: MediaKind;
  /** As the service says, when it does: never a reason to trust the size. */
  bytes?: number;
  mime?: string;
  name?: string;
}

interface Envelope {
  /** Of this piece of news, once in its conversation: an edit has an id of its own, apart from the message's. */
  id: string;
  at: number;
  conversation: { id: string; kind: "direct" | "group"; name?: string };
  from: Sender;
}
export type Incoming = Envelope & (
  | {
    is: "message";
    text?: string;
    media?: readonly IncomingMedia[];
    /** The same in each message of one album. */
    album?: string;
    /** A file that may have been sent together with others, where the service does not always say so. */
    joins?: true;
    /** The id of the message it answers. */
    replyTo?: string;
    /** The choice tapped, as it was sent in `Outgoing.choices`. */
    choice?: string;
    /** The token of an invitation's link. */
    startToken?: string;
    /** It came with something this connection does not read: alone, its sender is told so. */
    unsupported?: "sticker" | "location" | "contact" | "poll" | "other";
    forwarded: boolean;
    /** What `replyTo` says, where the service brings it along. Security: it comes inside the message of whoever answers,
     * so it is nobody's word, not even when it is said to be the bot's or theirs. */
    quoted?: { from?: Sender; text?: string; media?: readonly IncomingMedia[] };
    /** The bot was called in a group by the service's own mark. Its name typed, or an answer to it, is not that. */
    mentioned: boolean;
    /** Sent from the channel's own account, on another device. */
    ownNumber: boolean;
  }
  | { is: "edit"; of: string; text: string }
  | { is: "delete"; of: string }
  /** They blocked the bot, in their direct conversation: it counts as asking for no more (2026-12-27-97). */
  | { is: "blocked" }
  /** `reaction` null: taken back. */
  | { is: "reaction"; of: string; reaction: string | null }
  /** Someone entered the group: the bot's own account, or `from`. */
  | { is: "joined"; bot: boolean }
  /** The bot's own account is no longer in the group, or there is no such group any more. `from`, in this and in what
   * follows, is whoever did it, or the account itself when the service does not say. */
  | { is: "left" }
  /** The group goes on as another conversation. It may be told more than once. */
  | { is: "moved"; to: string }
  /** What the bot may do in the group now: read all that is written or only what calls it, and write. */
  | { is: "group"; reads: "all" | "mentioned"; writes: boolean }
  /** The service gave `from` another id: whoever wrote under it writes as `to` from now on. It may be told more than once. */
  | { is: "renamed"; to: Sender }
);

export interface OutMedia {
  kind: MediaKind;
  name: string;
  mime: string;
  bytes: number;
  /** From the start at every call. */
  read(): AsyncIterable<Uint8Array>;
}

export interface Outgoing {
  conversation: string;
  /** The same in every attempt of one message. */
  id: string;
  /** An answer to someone who wrote, not a message the bot starts. */
  reply: boolean;
  replyTo?: string;
  text?: string;
  media?: OutMedia;
  choices?: string[];
  /** What opens the choices where the service shows them apart from the message, in the words of who reads it. */
  openChoices?: string;
  /** In place of `text`. `values` has each of its fields. */
  template?: { name: string; language: string; values: Readonly<Record<string, string>> };
}

export interface MediaSink { write(part: Uint8Array): Promise<void> }

export class MediaTooLargeError extends Error {
  override name = "MediaTooLargeError";
  readonly max: number;
  constructor(max: number) {
    super(`The file is larger than the ${max} bytes allowed.`);
    this.max = max;
  }
}

/** Security: counts what arrives, whatever size the service said, and gives `write` no byte past `max`. */
export function mediaSink(max: number, write: (part: Uint8Array) => Promise<void>): MediaSink {
  let taken = 0;
  return {
    async write(part) {
      if (taken + part.length > max) throw new MediaTooLargeError(max);
      taken += part.length;
      await write(part);
    },
  };
}
