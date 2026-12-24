// The one check of a flow, for the page, a bot's tool and an import alike. It walks what each entry declares about itself
// and names no type (ADR 0020, decision 13).
import { z } from "zod";

import { type ChannelListName, FLOW_FORMAT, FLOW_MAX_BYTES, type FlowDocument, type FlowNode, type FlowProblem, waysOut } from "../../shared/event-channel.ts";
import { redactSecretsInText } from "../../shared/redact.ts";
import type { ChannelLists, NamedField, NodeEntry, Options, Stage } from "./registry/contract.ts";
import { formOf, optionAt } from "./registry/graph.ts";
import { channelLists } from "./registry/index.ts";
import { entryIssues, findEntry, isRecord, issuesOf, watchLists } from "./registry/schema.ts";
import { botSignals, MAX_SIGNAL_NOTICE_BYTES, signalNotice } from "./signals.ts";

export const FLOW_MAX_NODES = 30;
const MAX_DEPTH = 20;

export type FlowCheck = { ok: true; flow: FlowDocument; requires: string } | { ok: false; problems: FlowProblem[] };

const NAME_KEY: Partial<Record<ChannelListName, string>> = { nodes: "type", operators: "is", sources: "mode" };
const nodeId = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/, "A name: lower-case letters, digits or -.");
/** What a person calls a step, whatever its type. It changes nothing it does. */
const nodeName = z.string().max(60).refine((name) => name.trim() !== "", "A name with something in it.");
const version = z.string().regex(/^\d{1,4}\.\d{1,4}\.\d{1,4}$/, "A version, such as 1.0.0.");
export const documentShape = z.strictObject({
  format: z.literal(FLOW_FORMAT), id: nodeId, version, name: z.string().trim().min(1).max(80),
  perDay: z.number().int().min(1).max(10_000).optional(), requires: z.strictObject({ dmzbot: version }).optional(),
  nodes: z.array(z.unknown()).min(1), links: z.array(z.tuple([z.string().max(100), z.string().max(100)])).max(400),
});

const newest = (versions: readonly string[]): string => {
  const rank = (text: string) => text.split(".").reduce((sum, part) => sum * 10_000 + Number(part), 0);
  return versions.reduce((top, one) => (rank(one) > rank(top) ? one : top), "0.0.0");
};

type Issues = ReturnType<typeof issuesOf>;
const worded = (issues: Issues, node: string | undefined, requires: string | undefined): FlowProblem[] => issues.map(({ path, message, ...issue }) => {
  const newer = requires && (issue.code === "unknown-entry" || issue.code === "unknown-option") ? requires : undefined;
  return {
    ...issue, ...(node === undefined ? {} : { node }), ...(path.length ? { option: path.map(String).join(".") } : {}),
    ...(newer ? { requires: newer } : {}), message: newer ? `${message} The flow says it needs DmzBot ${newer}.` : message,
  };
});

/** What is wrong with one entry's options on their own. */
export function optionProblems(lists: ChannelLists, list: ChannelListName, name: string, options: Options): FlowProblem[] {
  const key = NAME_KEY[list] ?? "kind";
  return worded(entryIssues(lists, list, key, { ...options, [key]: name }), undefined, undefined);
}

/** Level by level, since what it guards is code that calls itself. */
function tooDeep(input: unknown): boolean {
  let level: unknown[] = [input];
  for (let depth = 0; level.length; depth++) {
    if (depth > MAX_DEPTH) return true;
    level = level.flatMap((value) => (typeof value === "object" && value !== null ? Object.values(value) : []));
  }
  return false;
}

const strings = (value: unknown): string[] => (typeof value === "string" ? [value] : typeof value === "object" && value !== null ? Object.entries(value).flatMap(([key, one]) => [key, ...strings(one)]) : []);
const holdsSecret = (value: unknown): boolean => strings(value).some((text) => redactSecretsInText(text) !== text);
interface Step { node: FlowNode; entry: NodeEntry; ports: readonly string[] | null; out: Map<string, Step>; into: Step[] }
const ends = ({ entry }: Step): boolean => !entry.links.start && entry.links.takes.every((stage) => entry.links.gives(stage) === null);
const WITH_SUBJECT: ReadonlySet<Stage> = new Set(["followed", "gathered"]);

/** The nodes by their links, or what keeps them from being a graph. */
function linked(flow: FlowDocument, lists: ChannelLists, problems: FlowProblem[]): Map<string, Step> {
  const steps = new Map(flow.nodes.map((node): [string, Step] => {
    const entry = findEntry(lists, "nodes", node.type)!;
    return [node.id, { node, entry, ports: waysOut(entry.links.ways, node), out: new Map(), into: [] }];
  }));
  for (const [from, to] of flow.links) {
    const [id, ...rest] = from.split("."), port = rest.join(".");
    const step = steps.get(id!), target = steps.get(to);
    if (!step) { problems.push({ code: "unknown-link", name: id!, message: `A link leaves "${id}", which is no node.` }); continue; }
    if (!target) { problems.push({ code: "unknown-link", node: id!, name: to, message: `A link goes to "${to}", which is no node.` }); continue; }
    if (ends(step)) { problems.push({ code: "cannot-link", node: id!, name: to, message: `Nothing follows "${id}": the flow ends there.` }); continue; }
    if (step.ports ? !step.ports.includes(port) : port !== "") { problems.push({ code: "unknown-link", node: id!, name: port, message: step.ports ? `"${id}" has no way out named "${port}".` : `"${id}" has a single way out: link it by its name alone.` }); continue; }
    if (step.out.has(port)) { problems.push({ code: "port-taken", node: id!, name: port, message: "One way out leads to one node." }); continue; }
    step.out.set(port, target);
    target.into.push(step);
  }
  return steps;
}

/** Every step reached from the start, each after all that lead to it; null when they go round. */
function inOrder(start: Step): Step[] | null {
  const done: Step[] = [], state = new Map<Step, "open" | "done">();
  const visit = (step: Step): boolean => {
    if (state.has(step)) return state.get(step) === "done";
    state.set(step, "open");
    for (const next of step.out.values()) if (!visit(next)) return false;
    state.set(step, "done");
    done.unshift(step);
    return true;
  };
  return visit(start) ? done : null;
}

function graphProblems(flow: FlowDocument, lists: ChannelLists): FlowProblem[] {
  const problems: FlowProblem[] = [];
  const steps = linked(flow, lists, problems);
  const starts = [...steps.values()].filter((step) => step.entry.links.start);
  if (starts.length !== 1) return [...problems, { code: "source-count", message: `A flow has one source, and this one has ${starts.length}.` }];
  const start = starts[0]!, order = inOrder(start);
  if (!order) return [...problems, { code: "cycle", message: "The links go round in a loop." }];
  for (const step of steps.values()) if (!order.includes(step)) problems.push({ code: "loose-node", node: step.node.id, message: "Nothing leads here from the source." });

  const fields = new Map<string, NamedField>(Object.entries(start.entry.links.start!.fields(start.node)));
  const types = start.entry.links.start!.types(start.node);
  const given = new Map<Step, { stages: Set<Stage>; kept: Set<string> }>();
  for (const step of order) {
    const { node, entry } = step, { links } = entry;
    const before = step.into.map((from) => given.get(from)).filter((one) => one !== undefined);
    const stages = new Set(before.flatMap((one) => [...one.stages]));
    const kept = new Set([...before[0]?.kept ?? []].filter((name) => before.every((one) => one.kept.has(name))));
    for (const stage of stages) {
      if (links.takes.includes(stage)) continue;
      stages.delete(stage);
      problems.push(!WITH_SUBJECT.has(stage) && links.takes.every((one) => WITH_SUBJECT.has(one))
        ? { code: "needs-subject", node: node.id, message: "This works on a subject: put a subject node before it." }
        : { code: "cannot-link", node: node.id, message: `A "${node.type}" cannot follow what comes before it.` });
    }
    if (!step.ports && !ends(step) && !step.out.size) problems.push({ code: "dead-end", node: node.id, message: "This leads nowhere: link it to a next node." });
    for (const { field: { name: option, control } } of formOf(lists, entry, node)) {
      if (control !== "field" && control !== "fields") continue;
      for (const name of [optionAt(node, option) ?? []].flat() as string[]) {
        if (!fields.has(name)) problems.push({ code: "unknown-field", node: node.id, option, name, message: `The source names no field "${name}".` });
      }
    }
    for (const problem of entry.check?.(node, { lists, fields, types, stages, kept }) ?? []) problems.push({ ...problem, node: node.id });
    const after = (links.start ? ["body" as const] : [...stages]).map((stage) => links.gives(stage)).filter((stage) => stage !== null);
    given.set(step, { stages: new Set(after), kept: new Set([...kept, ...links.keeps?.(node) ?? []]) });
  }
  const inside = start.entry.links.start!.inside?.(start.node);
  if (inside && !order.some(({ entry }) => entry.subjectKey)) problems.push({ code: "needs-subject", node: start.node.id, option: inside, message: "An event from inside is about a subject: put a subject node in the flow." });
  if (inside && !problems.length) {
    const bytes = Buffer.byteLength(signalNotice(botSignals(flow, lists)));
    if (bytes > MAX_SIGNAL_NOTICE_BYTES) problems.push({ code: "signals-too-long", node: start.node.id, option: inside, message: `The bot is told these events in ${bytes} bytes, and ${MAX_SIGNAL_NOTICE_BYTES} is the most: take fewer types, fields or values.` });
  }
  return problems;
}

export function validateFlow(input: unknown, lists: ChannelLists = channelLists): FlowCheck {
  const refuse = (...problems: FlowProblem[]): FlowCheck => ({ ok: false, problems });
  if (!isRecord(input)) return refuse({ code: "shape", message: "A flow is a JSON object." });
  if (tooDeep(input)) return refuse({ code: "too-big", message: `A flow nests at most ${MAX_DEPTH} levels.` });
  if (Buffer.byteLength(JSON.stringify(input)) > FLOW_MAX_BYTES) return refuse({ code: "too-big", message: `A flow has at most ${FLOW_MAX_BYTES / 1024} KB.` });
  if (typeof input.format === "number" && input.format !== FLOW_FORMAT) return refuse({ code: "format", name: String(input.format), message: `This DmzBot reads format ${FLOW_FORMAT}, and the flow is in format ${input.format}.` });
  const requires = isRecord(input.requires) && typeof input.requires.dmzbot === "string" && version.safeParse(input.requires.dmzbot).success ? input.requires.dmzbot : undefined;
  const shape = documentShape.safeParse(input);
  const problems = shape.success ? [] : worded(issuesOf(shape.error), undefined, requires);
  const { lists: watched, seen } = watchLists(lists);
  const nodes = Array.isArray(input.nodes) ? input.nodes as unknown[] : [], ids = new Set<string>();
  if (nodes.length > FLOW_MAX_NODES) problems.push({ code: "too-many-nodes", message: `A flow has at most ${FLOW_MAX_NODES} nodes.` });
  nodes.slice(0, FLOW_MAX_NODES).forEach((node, at) => {
    const id = isRecord(node) && typeof node.id === "string" ? node.id : String(at);
    problems.push(...worded(entryIssues(watched, "nodes", "type", node, { id: nodeId, name: nodeName.optional() }), id, requires));
    if (ids.has(id)) problems.push({ code: "duplicate-id", node: id, message: `Two nodes are named "${id}".` });
    ids.add(id);
    if (holdsSecret(node) && !problems.some((one) => one.code === "secret" && one.node === id)) problems.push({ code: "secret", node: id, message: "This looks like a password or key. A flow never holds one: keep it in the channel." });
  });
  if (holdsSecret([input.name, input.links])) problems.push({ code: "secret", message: "This looks like a password or key. A flow never holds one: keep it in the channel." });
  if (problems.length) return refuse(...problems);
  const flow = input as unknown as FlowDocument;
  const graph = graphProblems(flow, watched);
  return graph.length ? refuse(...graph) : { ok: true, flow, requires: newest([...seen.keys()].map((entry) => entry.since)) };
}
