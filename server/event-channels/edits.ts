// What a bot or a page sends to change a channel, a step at a time: read here, applied to what is saved, and the whole
// flow checked. The rest of the flow stays as it was, and one wrong edit leaves all of it as it was.
import { z } from "zod";

import type { FlowProblem } from "../../shared/event-channel.ts";
import { type ChannelContent, type ChannelEdit, editChannel, type EditRefusal, NEW_CHANNEL } from "../../shared/event-channel-edits.ts";
import { validateFlow } from "./format.ts";

const MAX_EDITS = 200;
const link = z.tuple([z.string().max(200), z.string().max(200)]);
const filling = z.union([z.strictObject({ bots: z.array(z.string().min(1).max(200)).min(1).max(50) }), z.strictObject({ team: z.string().min(1).max(200) }), z.strictObject({ unit: z.string().min(1).max(200) })]);
const edit: z.ZodType<ChannelEdit> = z.union([
  z.strictObject({ add: z.looseObject({ id: z.string(), type: z.string() }) }),
  z.strictObject({ set: z.string(), options: z.record(z.string(), z.unknown()) }),
  z.strictObject({ remove: z.string() }),
  z.strictObject({ link }),
  z.strictObject({ unlink: link }),
  z.strictObject({ channel: z.strictObject({ name: z.string().optional(), perDay: z.number().nullable().optional(), log: z.boolean().optional(), unit: z.string().min(1).max(200).nullable().optional() }) }),
  z.strictObject({ slot: z.string().min(1).max(200), to: filling.nullable() }),
]);
export type Edited = { ok: true } & ChannelContent | { ok: false; problems: FlowProblem[] };
export { type ChannelEdit, NEW_CHANNEL };

const KINDS = "add, set, remove, link, unlink, channel or slot";
const REFUSED: Record<EditRefusal["why"], (refusal: EditRefusal) => string> = {
  "node-exists": ({ node }) => `There is already a node "${node}": use set.`,
  "no-node": ({ node }) => `There is no node "${node}".`,
  "keeps-type": () => "A node keeps its id and type: remove it and add another.",
  "no-link": ({ link: [from, to] = ["", ""] }) => `Nothing links "${from}" to "${to}".`,
};

export function applyEdits(before: ChannelContent, edits: readonly unknown[]): Edited {
  const problems: FlowProblem[] = edits.length && edits.length <= MAX_EDITS ? [] : [{ code: "shape", message: `Send from 1 to ${MAX_EDITS} edits.` }];
  const read = edits.slice(0, MAX_EDITS).map((raw) => edit.safeParse(raw)), fit = read.flatMap(({ data }, at) => (data ? [{ at, data }] : []));
  const { content, refused } = editChannel(before, fit.map(({ data }) => data));
  const byPlace = new Map(refused.map((refusal) => [fit[refusal.at]!.at, refusal]));
  for (const [at, { success }] of read.entries()) {
    const refusal = byPlace.get(at);
    if (!success) problems.push({ code: "shape", message: `Edit ${at + 1} is not one of ${KINDS}, or lacks something. See guide.` });
    else if (refusal) problems.push({ code: "shape", node: refusal.node, message: REFUSED[refusal.why](refusal) });
  }
  const checked = validateFlow(content.flow);
  if (!checked.ok) problems.push(...checked.problems);
  return problems.length ? { ok: false, problems } : { ok: true, ...content };
}
