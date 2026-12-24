// An event channel's flow as data: what the page edits, a bot changes and a file carries (ADR 0020). Every type a flow
// may name is an entry of the server's registries (server/event-channels/registry), which the page reads as a catalog.

/** Goes up only when an older document would stop being valid. */
export const FLOW_FORMAT = 1;
/** Of a flow, and of a file with one, in UTF-8. */
export const FLOW_MAX_BYTES = 64 * 1024;

export type FlowScalar = string | number | boolean;

/** One step. `type` names an entry of the "nodes" list, and the other keys are that entry's options. */
export interface FlowNode {
  id: string;
  type: string;
  /** What a person calls it, up to 60 letters. */
  name?: string;
  [option: string]: unknown;
}

/** From a node ("order"), or from one of its ports ("rules.done"), to a node. */
export type FlowLink = [from: string, to: string];

export interface FlowDocument {
  format: typeof FLOW_FORMAT;
  id: string;
  version: string;
  name: string;
  /** Notices a day for the whole channel. */
  perDay?: number;
  /** The oldest DmzBot with every type used here, written on export. */
  requires?: { dmzbot: string };
  nodes: FlowNode[];
  links: FlowLink[];
}

export const CHANNEL_LISTS = ["nodes", "operators", "sources", "auth", "verify", "body", "read", "kinds", "distribute", "calls", "pages", "signals"] as const;
export type ChannelListName = (typeof CHANNEL_LISTS)[number];

export const FLOW_PROBLEMS = [
  "shape", "too-big", "format", "unknown-entry", "unknown-option", "secret", "kept-secret",
  "duplicate-id", "too-many-nodes", "source-count", "unknown-link", "port-taken", "cycle", "loose-node", "dead-end", "cannot-link", "needs-subject",
  "unknown-field", "unknown-event-type", "key-not-in-type", "field-not-allowed", "not-kept", "bad-value", "destinations",
  "type-taken", "signal-repeated", "signals-too-long",
] as const;
export type FlowProblemCode = (typeof FLOW_PROBLEMS)[number];

export interface FlowProblem {
  code: FlowProblemCode;
  /** The node it is in; none when it is the whole document's. */
  node?: string;
  /** Where in the node, dotted ("event.types"). */
  option?: string;
  /** The entry, field, port or value that is wrong. */
  name?: string;
  list?: ChannelListName;
  /** With an unknown type or option: the DmzBot version the file says it needs. */
  requires?: string;
  /** English, for a bot. A page words it from `code`. */
  message: string;
}

/** The five changes a person confirms on a channel already connected (Q514). The rest applies at once. */
export const APPROVAL_CASES = ["connect", "destination", "personal", "loosen", "delete"] as const;
export type ApprovalCase = (typeof APPROVAL_CASES)[number];

export interface ApprovalLine {
  case: ApprovalCase;
  node?: string;
  option?: string;
  /** The field, slot, port or event type that changed. */
  name?: string;
}

/** What a node is handed: the whole body, one item of its list, an event some rule already read, an event with its
 * subject, or several of them gathered by a wait. */
export type FlowStage = "body" | "item" | "event" | "followed" | "gathered";

/** A step's named ways out: always these, or one for each item of an option, named by what the item has at `name`. */
export type FlowWays = readonly string[] | { each: string; name: string };

/** The pictures a step may have, by their Lucide name. The page has a component for each. */
export const FLOW_ICONS = ["antenna", "list-tree", "message-square", "signpost", "circle-dot", "hourglass", "bell"] as const;
export type FlowIcon = (typeof FLOW_ICONS)[number];

/** The controls a page has; "hours" is a number of hours or "never", and "duration" a
 * number of milliseconds a person writes in seconds or minutes. "named-entries" is an object: a name the person gives, and
 * the entry picked for it with its options, `kind` among them. An entry that needs another one needs page code too. */
export const FORM_CONTROLS = [
  "text", "long-text", "number", "hours", "duration", "switch", "choice", "texts", "json",
  "path", "paths", "slot", "entry", "entries", "field", "fields", "named-fields", "named-entries", "cases", "destinations",
] as const;
export type FormControl = (typeof FORM_CONTROLS)[number];

export interface FormField {
  /** The option, dotted inside a group ("event.types"). */
  name: string;
  control: FormControl;
  /** For "choice": the values allowed. */
  choices?: readonly string[];
  /** For "entry", "entries" and "named-entries": the list they are picked from. */
  list?: ChannelListName;
  /** For "entry", how the flow writes the pick: its name alone, or its name with the entry's own options beside it in the
   * step. Left out, an object that has the name in `kind` and the options with it. */
  writes?: "name" | "beside";
  optional?: true;
}

export interface CatalogField extends FormField {
  label: string;
  choiceLabels?: Record<string, string>;
}

export interface CatalogEntry {
  name: string;
  since: string;
  /** Translation keys. */
  label: string;
  help: string;
  form: CatalogField[];
  guide: { line: string; detail: string };
}

/** What a page needs to draw a step and to know what may come after it. The validator still has the last word. */
export interface CatalogNode extends CatalogEntry {
  icon: FlowIcon;
  /** What a flow that starts here hands on; null for a step that needs one before it. */
  start: FlowStage | null;
  /** For each thing it takes, what it hands on; null where the flow ends. */
  gives: Partial<Record<FlowStage, FlowStage | null>>;
  ways?: FlowWays;
  /** Only for ways out with a fixed name. */
  wayLabels?: Record<string, string>;
}

export interface ChannelCatalog {
  format: typeof FLOW_FORMAT;
  lists: Record<Exclude<ChannelListName, "nodes">, CatalogEntry[]> & { nodes: CatalogNode[] };
}

export const entryLabelKey = (list: ChannelListName, name: string): string => `eventChannel.${list}.${name}`;
export const entryHelpKey = (list: ChannelListName, name: string): string => `${entryLabelKey(list, name)}.help`;
export const optionLabelKey = (list: ChannelListName, name: string, option: string): string => `${entryLabelKey(list, name)}.option.${option}`;
export const choiceLabelKey = (list: ChannelListName, name: string, option: string, choice: string): string => `${optionLabelKey(list, name, option)}.${choice}`;
/** A way out with a fixed name. One that comes from an option is worded by what is in it. */
export const wayLabelKey = (name: string, way: string): string => `${entryLabelKey("nodes", name)}.way.${way}`;

/** The rules that lead to one of those ways out, by the names of the flow. Empty when the way has a fixed name or is not there. */
export function wayRules(ways: FlowWays | undefined, node: FlowNode, way: string): { field: string; is: string; value: string }[] {
  if (!ways || !("each" in ways)) return [];
  const items = node[ways.each], said = (value: unknown): string => [value].flat().filter((one) => ["string", "number", "boolean"].includes(typeof one)).join(", ");
  const one = Array.isArray(items) ? items.find((item: Record<string, unknown> | null) => item?.[ways.name] === way) as Record<string, unknown> | undefined : undefined;
  return (Array.isArray(one?.when) ? one.when : []).filter((rule: unknown): rule is Record<string, unknown> => typeof rule === "object" && rule !== null && !Array.isArray(rule))
    .map(({ field, is, ...rest }) => ({ field: said(field), is: said(is), value: Object.values(rest).map(said).filter(Boolean).join(" ") }));
}

/** A step's ways out as they are now, also in a flow half written; null when it has a single one, without a name. */
export function waysOut(ways: FlowWays | undefined, node: FlowNode): readonly string[] | null {
  if (!ways) return null;
  if (!("each" in ways)) return ways;
  const items = node[ways.each];
  return Array.isArray(items) ? items.flatMap((one: Record<string, unknown> | null) => (typeof one?.[ways.name] === "string" ? [one[ways.name] as string] : [])) : [];
}
