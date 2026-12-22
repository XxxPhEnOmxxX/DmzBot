// What one entry of a registry declares. The validator, the catalog and, later, the engine walk these and name no type:
// a new type is a file here, its line in index.ts and its words in the language files (ADR 0020, decision 13).
import type { z } from "zod";

import type { ChannelListName, FlowNode, FlowProblem, FlowScalar, FormField } from "../../../shared/event-channel.ts";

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
}

/** What a node is handed: the whole body, one item of its list, an event some rule already read, an event with its
 * subject, or several of them gathered by a wait. */
export type Stage = "body" | "item" | "event" | "followed" | "gathered";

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
  links: {
    /** The one node a flow starts at, with the fields it names. */
    start?: { fields(node: FlowNode): Record<string, NamedField>; types(node: FlowNode): readonly string[] | null };
    takes: readonly Stage[];
    /** What the next node is handed; null when the flow ends here. */
    gives(stage: Stage): Stage | null;
    /** Its named ways out. One without them has a single unnamed one, which must be linked. */
    ports?(node: FlowNode): readonly string[];
    keeps?(node: FlowNode): readonly string[];
  };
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
}

export interface SourceEntry extends ChannelEntry {
  /** Who delivers its events (event-channels/connector.ts, from slice F4 on). */
  connector: string;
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
  calls: readonly ChannelEntry[];
}
