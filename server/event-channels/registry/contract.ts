// What one entry of a registry declares. The validator, the catalog and, later, the engine walk these and name no type:
// a new type is a file here, its line in index.ts and its words in the language files (ADR 0020, decision 13).
import type { z } from "zod";

import type { ApprovalCase, ApprovalLine, ChannelListName, FlowIcon, FlowNode, FlowProblem, FlowScalar, FlowStage, FlowWays, FormField } from "../../../shared/event-channel.ts";
import type { FieldReading } from "./reading.ts";

export type Options = Record<string, unknown>;

export interface ChannelEntry {
  name: string;
  /** The first DmzBot version with it. A published name never changes meaning. */
  since: string;
  /** Its own options. They get the lists because an option may pick an entry of another one. */
  options(lists: ChannelLists): z.ZodRawShape;
  /** An option that picks an entry whose options sit beside this one's: a source's mode, a field's kind. */
  variant?: { key: string; list: ChannelListName };
  /** One control for each option. */
  form: readonly FormField[];
  /** For a bot, in English: one line in the list, and the detail when asked by name. */
  guide: { line: string; detail: string };
  /** Options the validator takes and options it refuses. */
  examples: { valid: Options; invalid: Options };
  /** What its options must be together, once each is right on its own. */
  fits?(options: Options): { option: string; message: string } | null;
  /** For each option of the form, whether changing it on a connected channel asks a person. One left out always asks. */
  approval: Record<string, Approval>;
  memory?: EntryMemory;
}

/** "guard": asks as "loosen" only where the entry decides whether a subject is silenced or closed. */
export type Approval = "free" | "guard" | ApprovalCase | ((before: unknown, after: unknown, use: ChangeUse) => readonly ApprovalHit[]);
export type ApprovalHit = Pick<ApprovalLine, "case" | "name">;

/** Where what changed is used, in the revision that was approved unless it says after. */
export interface ChangeUse {
  lists: ChannelLists;
  /** The event types both revisions take; null stands for a source that tells none apart. */
  types: readonly (string | null)[];
  /** Those from inside both revisions take. */
  inside: readonly string[];
  /** The entry is on the way to silencing or closing a subject. */
  guards: boolean;
  /** It is on the way to silencing one. */
  silences: boolean;
  /** The ways out of this node that lead there. */
  guardedPorts: ReadonlySet<string>;
  /** What changing how this field is read touches. */
  readingOf(name: string): readonly ApprovalCase[];
  /** The field is someone's words or personal data in the new revision. */
  sensitive(name: string): boolean;
  /** The field goes in a notice of the new revision. */
  noticed(name: string): boolean;
  /** The options of an entry both revisions name. `guards`: it decides whether a subject is silenced or closed. */
  nested(list: ChannelListName, before: unknown, after: unknown, guards: boolean): readonly ApprovalCase[];
}

/** What an entry remembers of a subject: small, and never someone's words. It is updated by every event of the subject
 * before any rule reads it, and a rule sees it both before and after. */
export interface EntryMemory {
  /** `uses`: the options at each place of the flow that names the entry. */
  update(before: unknown, event: { fields: Readonly<Record<string, FieldReading>>; kept: readonly string[]; now: number; uses: readonly Options[] }): unknown;
}

/** One event as a node reads it. */
export interface EventView {
  lists: ChannelLists;
  now: number;
  reading(name: string): FieldReading;
  field(name: string): NamedField;
  memory(entry: string): { before: unknown; after: unknown };
  /** The type of an event the server made, until a way out that names it was taken. Common rules would do again the work
   * that failed, so where a node has ways that name it, only those count, and it wakes nobody without one. */
  own?: string;
}

/** A rule as it was checked, for the test mode. */
export interface RuleCheck { port: string; field: string; is: string; held: boolean }

/** What a node does with an event. Silence, repeats, limits and the log are the core's, never a move. */
export type Move =
  | { move: "go"; port?: string; /** That way out names `own`. */ names?: true }
  | { move: "no-case" }
  | { move: "follow"; key: readonly FlowScalar[]; order: FlowScalar | null; keep: readonly string[] }
  | { move: "pause"; ms: number }
  | { move: "set"; set: "noted" | "silenced" | "open" | "closed" }
  | { move: "wake"; slot: string; fields: readonly string[] }
  | { move: "no-destination"; field: string }
  | { move: "unexpected"; field: string };

export interface FieldUse { name: string; for: "subject" | "rule" | "destination" | "notice"; port?: string }

export type Stage = FlowStage;

export interface NamedField {
  kind: string;
  path: Record<string, string>;
  read?: string[];
  personal?: boolean;
  optional?: boolean;
  [option: string]: unknown;
}

export interface NodeContext {
  lists: ChannelLists;
  fields: ReadonlyMap<string, NamedField>;
  /** The event types taken, or null when the source tells none apart. */
  types: readonly string[] | null;
  stages: ReadonlySet<Stage>;
  /** The fields kept on the subject on every way here. */
  kept: ReadonlySet<string>;
}

export type NodeProblem = Omit<FlowProblem, "node">;

export interface NodeEntry extends ChannelEntry {
  icon: FlowIcon;
  links: {
    /** The one node a flow starts at, with the fields it names. */
    start?: { fields(node: FlowNode): Record<string, NamedField>; types(node: FlowNode): readonly string[] | null; /** The option that lets events in from inside, once it does. */ inside?(node: FlowNode): string | null };
    takes: readonly Stage[];
    /** What the next node is handed; null when the flow ends here. */
    gives(stage: Stage): Stage | null;
    /** Its named ways out, as data, so a page knows them too. One without them has a single unnamed one, which must be linked. */
    ways?: FlowWays;
    keeps?(node: FlowNode): readonly string[];
    /** It ends in a notice. */
    wakes?: true;
    /** It ends in silencing or closing the subject, so taking an event away from it loosens a protection. */
    protects?(node: FlowNode): "silenced" | "closed" | null;
  };
  /** The node's part in an event. One that takes only the whole body has `unpack` instead, before any field is read. */
  run?(node: FlowNode, view: EventView): Move & { checks?: readonly RuleCheck[] };
  /** The items it makes of a body, or null when they are not there. */
  unpack?(node: FlowNode, body: unknown): readonly unknown[] | null;
  /** With `unpack`: where in the body the items are, for a check that has only the names of a body. */
  itemsAt?(node: FlowNode): string;
  /** The fields it reads and what for, which the test mode shows and a change of field is weighed by. */
  reads?(node: FlowNode): readonly FieldUse[];
  /** The fields that tell one subject from another. */
  subjectKey?(node: FlowNode): readonly string[];
  /** What its schema cannot say, such as an unknown event type. Field names in its form are checked for it. */
  check?(node: FlowNode, context: NodeContext): NodeProblem[];
}

export interface OperatorEntry extends ChannelEntry {
  /** The kinds of field it reads; null: any. */
  kinds: readonly string[] | null;
  /** The field must be kept on the subject. */
  needsKept?: true;
  /** The values it compares the field with. Each must be one the field could have. */
  constants?(options: Options): readonly unknown[];
  /** Takes a field missing from the body, handed as undefined. Any other rule on one makes the event unexpected. */
  takesMissing?: true;
  test(input: OperatorInput): boolean;
}

export interface OperatorInput {
  field: string;
  value: FlowScalar | null | undefined;
  /** `constants`, read as the field is. */
  constants: readonly FlowScalar[];
  options: Options;
  memory: { before: unknown; after: unknown };
}

export interface SourceEntry extends ChannelEntry {
  /** Who delivers its events (event-channels/connector.ts, from slice F4 on). */
  connector: string;
  /** The channel asks its system, so nobody calls it and it is turned on without an incoming secret. */
  asks?: true;
}

export type HeaderReader = (name: string) => string | undefined;

export interface AuthEntry extends ChannelEntry {
  proves(request: { header: HeaderReader; pathSecret?: string; body: Uint8Array; now: number }, secret: string, options: Options): boolean;
}

export type VerifyAnswer = { echo: string } | { refused: true } | null;

export interface VerifyEntry extends ChannelEntry {
  /** Null when the request is not a check of the address. `proven`: the channel's secret or signature held. */
  answer(request: { method: string; query: URLSearchParams; body: unknown; proven: boolean; token?: string }, options: Options): VerifyAnswer;
}

export interface BodyEntry extends ChannelEntry {
  parse(text: string): { value: unknown } | null;
  samples: { takes: readonly [text: string, value: unknown][]; refuses: readonly string[] };
}

export interface ReadEntry extends ChannelEntry {
  /** Only for fields of these kinds; none: any. */
  kinds?: readonly string[];
  apply(text: string): string;
  samples: readonly [from: string, to: string][];
}

export interface KindEntry extends ChannelEntry {
  /** The value as rules compare it, or null when it is not of this kind. */
  parse(raw: unknown, options: Options): FlowScalar | null;
  /** May be kept on the subject: never someone else's words. */
  keepable: boolean;
  /** Values the options name, written as they are after the field's reading. */
  constants?(options: Options): readonly unknown[];
  samples: { takes: readonly [raw: unknown, value: FlowScalar][]; refuses: readonly unknown[] };
}

export interface CallEntry extends ChannelEntry {
  /** What a person reads of it before it runs, as values of the phrase eventChannel.card.calls.<name>. Never a secret. */
  card?(options: Options): Record<string, string>;
  /** For a call that costs the server much more than asking does: how many may run at once, in a line of their own. */
  atOnce?: number;
  /** Whether a call written like this could change something outside. What is worked out while it runs is not for it to see. */
  mayChange?(options: Record<string, unknown>): boolean;
}

/** One page of a poll's answer. */
export interface AnswerPage { body: unknown; header: HeaderReader }

export interface PagesEntry extends ChannelEntry {
  /** What the first call sends as its page, when it names one. */
  first?(options: Options): number;
  /** Where the next page is, or what to ask for it with. Nothing there: this was the last one. */
  next(page: AnswerPage, options: Options, reading: { items: string; count: number }): { url: unknown } | { page: unknown };
}

/** An event a flow may take from inside DmzBot, which enters at its subject. What makes it calls the one door there is for
 * them (signal-contract.ts) with the name of the entry. */
export interface SignalEntry extends ChannelEntry {
  /** Who makes it. "bot": the one woken, with the fields it gives, and a flow may name many. "server": DmzBot itself, once in
   * a flow, with the last value the subject keeps of each field. */
  by: "bot" | "server";
  /** A channel that already works needs a person's yes to start taking it: it lets a bot do more, or takes something from a
   * person. */
  confirms?: true;
}

export interface ChannelLists {
  nodes: readonly NodeEntry[];
  operators: readonly OperatorEntry[];
  sources: readonly SourceEntry[];
  auth: readonly AuthEntry[];
  verify: readonly VerifyEntry[];
  body: readonly BodyEntry[];
  read: readonly ReadEntry[];
  kinds: readonly KindEntry[];
  distribute: readonly ChannelEntry[];
  calls: readonly CallEntry[];
  pages: readonly PagesEntry[];
  signals: readonly SignalEntry[];
}
