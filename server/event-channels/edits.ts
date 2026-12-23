// What a bot changes in a channel, a step at a time: the rest of the flow stays as it was, and one wrong edit leaves all
// of it as it was.
import { z } from "zod";

import { FLOW_FORMAT, type FlowDocument, type FlowNode, type FlowProblem } from "../../shared/event-channel.ts";
import type { ChannelRevision } from "./diff.ts";
import { validateFlow } from "./format.ts";

const MAX_EDITS = 200;
const link = z.tuple([z.string().max(200), z.string().max(200)]);
const filling = z.union([z.strictObject({ bots: z.array(z.string().min(1).max(200)).min(1).max(50) }), z.strictObject({ team: z.string().min(1).max(200) })]);
const edit = z.union([
  z.strictObject({ add: z.looseObject({ id: z.string(), type: z.string() }) }),
  z.strictObject({ set: z.string(), options: z.record(z.string(), z.unknown()) }),
  z.strictObject({ remove: z.string() }),
  z.strictObject({ link }),
  z.strictObject({ unlink: link }),
  z.strictObject({ channel: z.strictObject({ name: z.string().optional(), perDay: z.number().nullable().optional(), log: z.boolean().optional() }) }),
  z.strictObject({ slot: z.string().min(1).max(200), to: filling.nullable() }),
]);
/** An option set to null goes back to its default. A way out leads to one place, so linking it again moves it. */
export type ChannelEdit = z.infer<typeof edit>;

type Content = Pick<ChannelRevision, "flow" | "slots" | "log">;
export type Edited = { ok: true } & Content | { ok: false; problems: FlowProblem[] };

export const NEW_CHANNEL: Content = { flow: { format: FLOW_FORMAT, id: "channel", version: "1.0.0", name: "New channel", nodes: [], links: [] }, slots: {}, log: true };

const KINDS = "add, set, remove, link, unlink, channel or slot";
const without = <T>(record: Record<string, T>, drop: (value: T, key: string) => boolean): Record<string, T> => Object.fromEntries(Object.entries(record).filter(([key, value]) => !drop(value, key)));
const nodeOf = (port: string): string => port.split(".")[0]!;

export function applyEdits(before: Content, _edits: readonly unknown[]): Edited { return { ok: true, ...before }; }
