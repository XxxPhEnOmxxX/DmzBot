// The entry channels as a person sets them up. Security invariants: a channel the person does not see is answered as one
// that is not there, before anything of the request is read; a page sends edits, never a flow; what fails is logged by
// name alone, since a message could carry a secret or an event.
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";

import type { ApprovalLine } from "../../shared/event-channel.ts";
import type { ChannelContent } from "../../shared/event-channel-edits.ts";
import type { ChannelAddress, ChannelConflict, ChannelDetail, ChannelDraftCheck, ChannelDraftQuery, ChannelDraftTest, ChannelFileConflict, ChannelIgnoredPage, ChannelLack, ChannelList, ChannelQueried, ChannelTarget } from "../../shared/event-channel-view.ts";
import { type CardNames, channelCard } from "../event-channels/card.ts";
import { channelCatalog } from "../event-channels/catalog.ts";
import type { Channel } from "../event-channels/channels.ts";
import { checkDraft, draftOf, testDraft } from "../event-channels/draft.ts";
import { callSecretOf, mcpToolOf, pollCallOf, type PollMcpTool, sharingWith } from "../event-channels/poll-call.ts";
import { DEFAULT_SECRET_HEADER } from "../event-channels/registry/auth.ts";
import { needsCard } from "../event-channels/requests.ts";
import type { RequestedChange } from "../event-channels/request-rows.ts";
import { withSteps } from "../event-channels/slot-steps.ts";
import type { EventChannels } from "../event-channels/store.ts";
import { exportFlow, fileName, importedContent, otherFlow, readFlowFile, textsOf, valuesOf } from "../event-channels/transfer.ts";
import { editorOf } from "../host/automation-authority.ts";
import type { ChannelViews } from "../host/event-channel-view.ts";
import type { EventChannelWake } from "../host/event-channel-wake.ts";
import { userError } from "../user-errors.ts";
import { webhookCredential } from "../webhook-ingress.ts";
import { PASS, type RouteContext, type RouteHandler } from "./pass.ts";

export interface EventChannelRouteDeps {
  channels: EventChannels;
  ready(channel: Pick<Channel, "id" | "flow" | "slots" | "unit">, author: string, to: "on" | "watching"): ChannelLack[];
  /** The bots of a group that would get nothing while another does. */
  leftOut(channel: Pick<Channel, "id" | "flow" | "slots" | "unit">, author: string): ChannelLack[];
  ingress(): { available: boolean; baseUrl: string };
  names: CardNames;
  views: ChannelViews;
  /** Asks the channel's system once what this content says, and keeps nothing. */
  query(channel: Channel, content: ChannelContent): Promise<ChannelQueried>;
  wake: Pick<EventChannelWake, "applied" | "turnedOn">;
  /** A person turned it on with this tool of an MCP server, or gave it another while on. */
  toolTaken(id: string, tool: PollMcpTool): void;
  /** Deletes the channel, or its history with the conversations of its subjects. */
  remove(id: string, what: "channel" | "history"): Promise<void>;
}

const BASE = "/api/event-channels";
const ONE = /^\/api\/event-channels\/(ch_[\w-]+)(?:\/(check|test|query|state|secret|call-secret|address|samples|trail|ignored|file))?$/;
const TRAIL_PAGE = 50;
const MAX_TESTED = 20;
const GONE = userError("serverError.eventChannel.gone");
const FORBIDDEN = userError("serverError.eventChannel.forbidden");

const edits = z.array(z.unknown()), revision = z.number().int(), confirmed = z.boolean().optional();
/** One from outside, as an address would get it, or one from inside. */
const requests = z.array(z.union([
  z.strictObject({ body: z.string(), headers: z.record(z.string(), z.string()).optional() }),
  z.strictObject({ inside: z.string(), fields: z.record(z.string(), z.unknown()).optional() }),
])).min(1).max(MAX_TESTED);
const shapes = {
  create: z.strictObject({ edits }),
  checkNew: z.strictObject({ edits }),
  testNew: z.strictObject({ edits, requests }),
  save: z.strictObject({ revision, edits, confirmed }),
  check: z.strictObject({ revision, edits }),
  test: z.strictObject({ revision, edits, requests }),
  query: z.strictObject({ revision, edits }),
  state: z.strictObject({ revision, to: z.enum(["on", "watching", "paused"]), confirmed }),
  secret: z.strictObject({ revision, confirmed }),
  callSecret: z.strictObject({ revision, name: z.string(), value: z.string().min(1) }),
  newFile: z.strictObject({ file: z.string(), confirmed }),
  file: z.strictObject({ revision, file: z.string(), confirmed }),
  remove: z.strictObject({ revision, what: z.enum(["channel", "history"]), confirmed }),
};

/** An answer that ends the request here. */
class Answer extends Error {
  readonly status: number;
  readonly body: unknown;
  constructor(status: number, body: unknown) { super("answered"); this.status = status; this.body = body; }
}
const conflict = (body: ChannelConflict | ChannelFileConflict) => new Answer(409, body);

function read<T>(shape: z.ZodType<T>, sent: unknown): T {
  const parsed = shape.safeParse(sent);
  if (parsed.success) return parsed.data;
  throw new Answer(400, { error: "This request is not in the shape this server takes." });
}

export function createEventChannelRoutes({ channels, query, ready, leftOut, ingress, names, views, wake, toolTaken, remove }: EventChannelRouteDeps): RouteHandler {
  function address(channel: Channel): ChannelAddress {
    const secret = channels.secret(channel.id, "secret");
    if (secret === null) throw new Answer(404, userError("serverError.eventChannel.noAddress"));
    const auth = channel.flow.nodes.find(({ type }) => type === "source")?.auth as { kind?: string; header?: string } | undefined;
    const { endpointUrl, url } = webhookCredential(ingress().baseUrl, channel.id, secret);
    return auth?.kind === "path-secret" ? { url, secret } : { url: endpointUrl, header: auth?.header ?? DEFAULT_SECRET_HEADER, secret };
  }

  const card = (channel: Channel, asks: RequestedChange, lines: ApprovalLine[], leftOut: ChannelLack[] = []) => channelCard({ asks, lines }, channel, names, { sharing: sharingWith(channels, channel.id), leftOut });
  /** Whoever says yes says it to this revision. True when there was something to say yes to. */
  function approved(channel: Channel, asks: RequestedChange, yes: boolean | undefined, without: ChannelLack[] = []): boolean {
    const lines = needsCard(channel, asks);
    if (lines.length && yes !== true) throw conflict({ confirm: card(channel, asks, lines, without), ...(without.length ? { leftOut: withSteps(channel.flow, without) } : {}) });
    return lines.length > 0;
  }

  function turn(channel: Channel, to: ChannelTarget, person: string, yes: boolean | undefined): void {
    if (channel.state === to) return;
    if (to === "paused") {
      if (channel.state === "draft") throw new Answer(400, { error: "This channel was never turned on." });
      void wake.applied(channels.setState(channel.id, "paused"));
      return;
    }
    const lacks = ready(channel, person, to);
    if (lacks.length) throw conflict({ lacks: withSteps(channel.flow, lacks) });
    const shown = approved(channel, { turnOn: to === "on" ? "on" : "watch" }, yes, to === "on" ? leftOut(channel, person) : []);
    void wake.applied(channels.setState(channel.id, to, undefined, to === "on" ? person : undefined));
    if (shown && to === "on") channels.confirm(channel.id, channel.revision, person);
    if (to === "on") wake.turnedOn(channel.id);
    const tool = mcpToolOf(channel);
    if (tool) toolTaken(channel.id, tool);
  }

  /** Refuses what a channel in use would lack with this content, in the name of whoever changes it: they answer for it
   * from then on. It comes before the yes, which could not help. */
  function holds(channel: Channel, after: ChannelContent, person: string): void {
    const lacks = channel.state === "on" || channel.state === "watching" ? ready({ id: channel.id, ...after }, person, channel.state) : [];
    if (lacks.length) throw conflict({ lacks: withSteps(after.flow, lacks) });
  }

  /** The one way a change of content is written: over the revision `channel` was read at. The yes is the caller's to ask. */
  function save(channel: Channel, after: ChannelContent, person: string): void {
    holds(channel, after, person);
    channels.revise(channel.id, channel.revision, { ...after, by: person, unconfirmed: false });
    void wake.applied({ cancelled: [] });
    const tool = channel.state === "on" || channel.state === "watching" ? mcpToolOf(after) : null;
    if (tool && !isDeepStrictEqual(tool, mcpToolOf(channel))) toolTaken(channel.id, tool);
  }

  /** The secrets this channel keeps, for its file to be checked against. */
  const held = ({ id }: Channel): string[] => [channels.secret(id, "secret"), channels.secret(id, "token"), ...channels.callSecrets(id)].filter((one) => one !== null);

  /** What a file would make of the channel, once a person read it. `slots` is the channel's own, as whoever asks sees them. */
  function fromFile(channel: Channel | null, file: string, person: string, yes: boolean | undefined, slots: ChannelDetail["channel"]["slots"] = []): ChannelContent {
    const read = readFlowFile(file);
    if (!read.ok) throw new Answer(400, { problems: read.problems });
    const after = importedContent(channel, read.flow);
    if (channel) holds(channel, after, person);
    if (yes === true) return after;
    const lines = channel ? needsCard(channel, { change: after }) : [];
    throw conflict({
      confirm: channel && lines.length ? card(channel, { change: after }, lines) : null, texts: textsOf(read.flow), otherFlow: channel && otherFlow(channel.flow, read.flow),
      leaving: slots.filter(({ slot }) => !(slot in after.slots)),
    });
  }

  async function answer({ req, res, url, path, method, auth, json, readBody }: RouteContext): Promise<typeof PASS | void> {
    const person = editorOf(auth)?.person ?? "";
    /** The body once whoever asks may ask, and may put in it what it names. `channel`: the one changed. */
    const sentBy = async (channel?: Channel): Promise<Record<string, unknown>> => {
      const body = await readBody(req) as Record<string, unknown> | null;
      if (!views.mayPut(auth, body?.edits, channel)) throw new Answer(403, FORBIDDEN);
      return body ?? {};
    };
    const detail = (channel: Channel): { channel: ChannelDetail["channel"] } => ({ channel: views.view(auth, channel) });

    if (path === BASE && method === "GET") {
      const list: ChannelList = { channels: channels.list().filter((channel) => views.sees(auth, channel)).map((channel) => views.view(auth, channel)), ingress: { available: ingress().available }, groups: views.groups(auth) };
      return json(res, 200, list);
    }
    if (path === `${BASE}/catalog` && method === "GET") return json(res, 200, channelCatalog());
    if (path === BASE && method === "POST") {
      const { problems, after } = checkDraft(null, read(shapes.create, await sentBy()).edits);
      if (!after) throw new Answer(400, { problems });
      return json(res, 201, detail(channels.create({ ...after, by: person })));
    }
    if (path === `${BASE}/check` && method === "POST") {
      const checked: ChannelDraftCheck = { problems: checkDraft(null, read(shapes.checkNew, await sentBy()).edits).problems, confirm: null };
      return json(res, 200, checked);
    }
    if (path === `${BASE}/test` && method === "POST") {
      const sent = read(shapes.testNew, await sentBy()), tested: ChannelDraftTest = testDraft(null, sent.edits, sent.requests, { now: Date.now() });
      res.setHeader("cache-control", "no-store");
      return json(res, 200, tested);
    }

    if (path === `${BASE}/file` && method === "POST") {
      const { file, confirmed: yes } = read(shapes.newFile, await sentBy());
      return json(res, 201, detail(channels.create({ ...fromFile(null, file, person, yes), by: person })));
    }

    const [, id, part] = ONE.exec(path) ?? [];
    if (!id) return PASS;
    const channel = channels.get(id);
    if (!channel || !views.sees(auth, channel)) throw new Answer(404, GONE);

    if (method === "GET" && !part) {
      const { flow, slots, log } = channel, whole: ChannelDetail = { ...detail(channel), flow, slots, log, ...(channel.unit ? { unit: channel.unit } : {}), fileValues: valuesOf(flow) };
      return json(res, 200, whole);
    }
    if (method === "GET" && part === "trail") {
      if (!views.readsLog(auth, channel)) throw new Answer(403, userError("serverError.eventChannel.logHidden"));
      const before = url.searchParams.get("before");
      if (before !== null && !/^\d{1,15}$/.test(before)) throw new Answer(400, { error: "`before` is the id of a line." });
      return json(res, 200, channels.trailPage(id, before === null ? null : Number(before), TRAIL_PAGE));
    }
    if (part === "ignored" && (method === "GET" || method === "DELETE")) {
      if (!views.readsLog(auth, channel)) throw new Answer(403, userError("serverError.eventChannel.logHidden"));
      if (method === "DELETE") channels.forgetIgnored(id);
      const page: ChannelIgnoredPage = { groups: channels.ignored(id) };
      return json(res, 200, page);
    }
    if (method === "GET" && part === "file") {
      const file = exportFlow(channel.flow, held(channel));
      if (!file.ok) throw new Answer(400, { problems: file.problems });
      res.writeHead(200, { "content-type": "application/json; charset=utf-8", "content-disposition": `attachment; filename="${fileName(channel.flow)}"`, "cache-control": "no-store", "x-channel-revision": String(channel.revision) });
      res.end(file.text);
      return;
    }

    if (!views.mayChange(auth, channel)) throw new Answer(403, FORBIDDEN);
    /** What was sent, about the channel as it is now. */
    const about = <T>(shape: z.ZodType<T>, sent: Record<string, unknown>): T => {
      if (typeof sent.revision === "number" && sent.revision !== channel.revision) throw conflict({ revision: channel.revision });
      return read(shape, sent);
    };
    const now = () => json(res, 200, detail(channels.get(id)!));

    if (method === "GET" && part === "address") {
      res.setHeader("cache-control", "no-store");
      return json(res, 200, address(channel));
    }
    if (method === "PUT" && !part) {
      const sent = about(shapes.save, await sentBy(channel)), { problems, lines, after } = checkDraft(channel, sent.edits);
      if (!after) throw new Answer(400, { problems });
      holds(channel, after, person);
      if (lines.length && sent.confirmed !== true) throw conflict({ confirm: card(channel, { change: after }, lines) });
      save(channel, after, person);
      return now();
    }
    if (method === "PUT" && part === "file") {
      const { file, confirmed: yes } = about(shapes.file, await sentBy(channel));
      save(channel, fromFile(channel, file, person, yes, views.view(auth, channel).slots), person);
      return now();
    }
    if (method === "POST" && part === "check") {
      const { problems, lines, after } = checkDraft(channel, about(shapes.check, await sentBy(channel)).edits);
      const checked: ChannelDraftCheck = { problems, confirm: after && lines.length ? card(channel, { change: after }, lines) : null };
      return json(res, 200, checked);
    }
    if (method === "POST" && part === "test") {
      const sent = about(shapes.test, await sentBy(channel)), tested: ChannelDraftTest = testDraft(channel, sent.edits, sent.requests, { now: Date.now() });
      res.setHeader("cache-control", "no-store");
      return json(res, 200, tested);
    }
    if (method === "POST" && part === "query") {
      const { problems, after } = draftOf(channel, about(shapes.query, await sentBy(channel)).edits);
      if (after && !pollCallOf(after.flow)) throw new Answer(400, { error: "This channel asks no system." });
      const queried: ChannelDraftQuery = { problems, queried: after && await query(channel, after) };
      res.setHeader("cache-control", "no-store");
      return json(res, 200, queried);
    }
    if (method === "POST" && part === "state") {
      const sent = about(shapes.state, await sentBy(channel));
      turn(channel, sent.to, person, sent.confirmed);
      return now();
    }
    if (method === "PUT" && part === "call-secret") {
      const { name, value } = about(shapes.callSecret, await sentBy(channel)), named = callSecretOf(channel.flow);
      if (named?.name !== name) throw new Answer(400, { error: "This channel's call names no such secret." });
      channels.setCallSecret(id, name, named.origin, value);
      void wake.applied({ cancelled: [] });
      return now();
    }
    if (method === "POST" && part === "secret") {
      if (pollCallOf(channel.flow)) throw new Answer(400, { error: "This channel asks its system, so it has no address." });
      approved(channel, { turnOn: "collect" }, about(shapes.secret, await sentBy(channel)).confirmed);
      channels.newSecret(id, "secret");
      res.setHeader("cache-control", "no-store");
      return json(res, 200, address(channel));
    }
    if (method === "DELETE" && part === "samples") {
      channels.forgetSamples(id);
      return now();
    }
    if (method === "DELETE" && !part) {
      const asked = Object.fromEntries(url.searchParams) as Record<string, unknown>;
      if (/^\d{1,15}$/.test(String(asked.revision))) asked.revision = Number(asked.revision);
      if (asked.confirmed === "true") asked.confirmed = true;
      const { what, confirmed: yes } = about(shapes.remove, asked);
      approved(channel, { delete: what }, yes);
      await remove(id, what);
      return json(res, 200, { ok: true });
    }
    return PASS;
  }

  return async (context) => {
    if (context.path !== BASE && !context.path.startsWith(`${BASE}/`)) return PASS;
    const { res, json, method, path } = context;
    try { return await answer(context); } catch (error) {
      if (error instanceof Answer) return json(res, error.status, error.body);
      const id = ONE.exec(path)?.[1], { status } = error as { status?: unknown };
      // Another change came in between, or what was sent could not be read.
      if (status === 409 && id) { const now = channels.get(id); return now ? json(res, 409, { revision: now.revision }) : json(res, 404, GONE); }
      if (status === 403) return json(res, 403, FORBIDDEN);
      if (status === 400 || status === 413) return json(res, status, userError(status === 413 ? "serverError.eventChannel.tooLarge" : "serverError.eventChannel.unreadable"));
      console.error(`event channels: ${method} for ${id ?? "a new channel"} failed (${error instanceof Error ? error.name : "error"})`);
      return json(res, 500, userError("serverError.eventChannel.failed"));
    }
  };
}
