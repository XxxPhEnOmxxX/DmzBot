// The event_flow tool: a bot's turn setting up the entry channels of whoever it works for. Security: a channel that
// person does not see is answered as one that is not there; no answer carries a secret or an address with one; and a turn
// an outside event started, or that is over, changes nothing.
import { z } from "zod";

import type { FlowProblem } from "../../shared/event-channel.ts";
import type { ChannelView, ChannelIgnoredGroup, ChannelTestInput } from "../../shared/event-channel-view.ts";
import type { Channel } from "../event-channels/channels.ts";
import { testDraft } from "../event-channels/draft.ts";
import { channelGuide } from "../event-channels/guide.ts";
import type { ChannelRequests, RequestOutcome } from "../event-channels/requests.ts";
import { joinSamples, type Sample, sampleOf } from "../event-channels/sample.ts";
import type { EventChannels } from "../event-channels/store.ts";
import type { ChannelTurn, EventChannelCards } from "../host/event-channel-cards.ts";
import type { ChannelAsker, ChannelViews } from "../host/event-channel-view.ts";
import { PASS, type RouteHandler } from "./pass.ts";

export const EVENT_CHANNEL_TOOL_PATH = "/api/internal/event-channel";
const MAX_TESTED = 20;

export interface EventChannelToolDeps {
  channels: EventChannels;
  requests: ChannelRequests;
  views: ChannelViews;
  cards: Pick<EventChannelCards, "ask" | "receipt">;
  /** The key of each department, by its name: a bot knows only names, and a slot keeps the key. */
  departments(): ReadonlyMap<string, string>;
}
/** The turn that calls, from the server's own records. */
export interface EventChannelToolTurn {
  /** Whom the turn works for. */
  person: string;
  bot: { id: string; name: string; color: string };
  thread: string;
  room: boolean;
  outside: boolean;
  /** Whether it is still running. */
  active(): boolean;
  readBody(): Promise<unknown>;
  /** What the channel may do by itself (host/mandate-choice.ts). */
  mandate?: { said(channel: string, chosen: unknown): string; of(channel: string): unknown };
}

const shape = z.strictObject({
  action: z.enum(["guide", "list", "read", "change", "test", "sample", "turn_on", "pause", "delete"]),
  topic: z.string().optional(), channel_id: z.string().optional(), revision: z.number().int().optional(),
  edits: z.array(z.unknown()).optional(), events: z.array(z.unknown()).max(MAX_TESTED).optional(),
  mode: z.enum(["collect", "watch", "on", "channel", "history"]).optional(), mandate: z.unknown().optional(),
});

class Refused extends Error {
  readonly status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
const NONE = "There is no such channel. Use action=list to see the ones there are.";
const FORBIDDEN = "Whoever asked can't change this channel, or can't edit one of its bots. Tell them who could: someone who edits every bot in it.";
const OUTSIDE = "An event from another system started this turn, so it can't change a channel. A person has to ask for it in their own conversation.";

const problemsOf = (problems: readonly FlowProblem[]): string => problems.map(({ node, option, message }) => `- ${[node, option].filter(Boolean).join(".") || "channel"}: ${message}`).join("\n");
const bodyOf = (event: unknown): string => (typeof event === "string" ? event : JSON.stringify(event));

/** One from inside is `{inside, fields}` and nothing else. A body from outside that looks like it is sent as text. */
function testOf(event: unknown): ChannelTestInput {
  const { inside, fields, ...rest } = (typeof event === "object" && event ? event : {}) as Record<string, unknown>;
  const isInside = typeof inside === "string" && !Object.keys(rest).length && (fields === undefined || (typeof fields === "object" && fields !== null && !Array.isArray(fields)));
  return isInside ? { inside, ...(fields ? { fields: fields as Record<string, unknown> } : {}) } : { body: bodyOf(event) };
}

/** Fields told in all, shared by the groups: past this a bot pays for more than it needs to put a flow right. */
const TOLD_FIELDS = 400;
function ignoredText(groups: readonly ChannelIgnoredGroup[]): string {
  const each = Math.floor(TOLD_FIELDS / groups.length);
  return groups.map(({ why, type, hidden, since, events, fields, hiddenNames, leftOut }) => {
    const told = fields.slice(0, each).map((field) => `${[...field.in ?? [], ""].join("[].")}${field.path} ${field.types.join("|")} ${field.present}/${field.of}`), more = fields.length - told.length + leftOut;
    return `- ${why}${hidden ? ", type not shown, as it may be someone's data" : type === null ? "" : `, type ${type}`}: ${events} events since ${new Date(since).toISOString()}. Fields: ${[...told, ...(more ? [`${more} more`] : [])].join(", ") || "none"}${hiddenNames ? `. ${hiddenNames} names hidden` : ""}`;
  }).join("\n");
}

/** The names of what these edits touch, for the receipt. */
function touched(edits: readonly unknown[]): string {
  const names = edits.flatMap((edit): string[] => {
    const { add, set, remove, slot, link, unlink } = (edit ?? {}) as Record<string, unknown>;
    return [(add as { id?: unknown } | undefined)?.id, set, remove, slot, ...[link, unlink].flatMap((pair) => (Array.isArray(pair) ? pair : []))].filter((one) => typeof one === "string");
  });
  return [...new Set(names)].join(", ").slice(0, 300);
}

export function createEventChannelTool({ channels, requests, views, cards, departments }: EventChannelToolDeps) {
  /** A group by its path, or by a name only one has, among those this person may name: any other is as one that is not there. */
  function unitId(name: string, who: ChannelAsker): string {
    const offered = views.groups(who), exact = offered.filter((one) => one.name === name), found = exact.length ? exact : offered.filter((one) => one.name.split(" / ").at(-1) === name);
    if (!found.length) throw new Refused(400, `There is no group named ${JSON.stringify(name)} that whoever asked may put here. Nothing was saved.`);
    if (found.length > 1) throw new Refused(400, `More than one group is named ${JSON.stringify(name)}: say which by its path, one of ${found.map((one) => JSON.stringify(one.name)).join(", ")}. Nothing was saved.`);
    return found[0]!.id;
  }
  /** The same edits, with each department by its key and each group by its id. */
  function keyed(edits: readonly unknown[], who: ChannelAsker): unknown[] {
    return edits.map((edit) => {
      const sent = edit as { slot?: unknown; to?: { team?: unknown; unit?: unknown } | null; channel?: { unit?: unknown } | null } | null;
      const owner = sent?.channel?.unit, team = sent?.to?.team, unit = sent?.to?.unit;
      if (typeof owner === "string") return { ...sent, channel: { ...sent!.channel, unit: unitId(owner, who) } };
      if (typeof unit === "string") return { ...sent, to: { ...sent!.to, unit: unitId(unit, who) } };
      if (typeof team !== "string") return edit;
      const key = departments().get(team);
      // Whoever may put no department in a channel is refused below, without being told which there are.
      if (key === undefined && views.departments(who).length) throw new Refused(400, `There is no department named ${JSON.stringify(team)}. Nothing was saved.`);
      return { ...(edit as object), to: { team: key ?? team } };
    });
  }
  const named = (slots: Channel["slots"], told: ChannelView["slots"]) => Object.fromEntries(Object.entries(slots).map(([slot, one]) => [slot,
    "team" in one ? { team: [...departments()].find(([, key]) => key === one.team)?.[0] ?? one.team } : "unit" in one ? { unit: told.find((each) => each.slot === slot)?.name ?? one.unit } : one]));

  /** Security: a secret someone also wrote inside the flow must not leave by it. */
  function hide(text: string, { id }: Channel): string {
    const held = [channels.secret(id, "secret"), channels.secret(id, "token"), ...channels.callSecrets(id)];
    return held.reduce<string>((said, one) => (one ? said.replaceAll(one, "[hidden]") : said), text);
  }

  function told(outcome: RequestOutcome, done: string): string {
    if (outcome.is === "done") return done;
    if (outcome.is === "asks") return "A card is now visible to the person, and nothing has changed yet. End this turn and wait for their decision: you will hear it here.";
    if (outcome.is === "declined") throw new Refused(409, "The person said no.");
    switch (outcome.why) {
      case "outside": throw new Refused(403, OUTSIDE);
      case "forbidden": throw new Refused(403, FORBIDDEN);
      case "gone": throw new Refused(404, NONE);
      case "stale": throw new Refused(409, "The channel is at another revision. Use action=read, then send the change with that revision.");
      case "invalid": throw new Refused(400, `Nothing was saved. What is wrong:\n${problemsOf(outcome.problems ?? [])}`);
      case "unready": throw new Refused(409, `Nothing changed: the channel would lack something it needs. ${JSON.stringify(outcome.unready)}`);
      case "state": throw new Refused(409, "The channel is already there, or can't go there from where it is. Use action=read to see its state.");
    }
  }

  async function run(sent: z.infer<typeof shape>, turn: EventChannelToolTurn): Promise<string> {
    const who = { person: turn.person, thread: turn.thread }, { action, edits = [], events = [] } = sent;
    const asker: ChannelTurn = { person: turn.person, bot: turn.bot.id, thread: turn.thread, outside: turn.outside, ...(turn.room ? { from: { botId: turn.bot.id, name: turn.bot.name, color: turn.bot.color } } : {}) };
    /** The channel asked about, or null without an id. */
    const seen = (): Channel | null => {
      if (sent.channel_id === undefined) return null;
      const channel = channels.get(sent.channel_id);
      if (!channel || !views.sees(who, channel)) throw new Refused(404, NONE);
      return channel;
    };
    const needed = (): Channel => seen() ?? (() => { throw new Refused(400, `action=${action} needs channel_id, from action=list.`); })();
    const at = (channel: Channel): number => {
      if (sent.revision === undefined) throw new Refused(400, "Send the revision you read, from action=read.");
      if (sent.revision !== channel.revision) throw new Refused(409, `The channel is at revision ${channel.revision}, not ${sent.revision}. Use action=read, then send the change again.`);
      return sent.revision;
    };
    /** Before anything is changed. */
    const changes = (channel: Channel | null): unknown[] => {
      if (turn.outside) throw new Refused(403, OUTSIDE);
      if (!turn.person || !turn.active()) throw new Refused(403, "This turn is over or works for nobody, so it can't change a channel.");
      if ((channel && !views.mayChange(who, channel)) || (!channel && !views.mayCreate(who))) throw new Refused(403, FORBIDDEN);
      const wanted = keyed(edits, who);
      if (!views.mayPut(who, wanted, channel ?? undefined)) throw new Refused(403, FORBIDDEN);
      return wanted;
    };
    const examples = () => { if (!events.length) throw new Refused(400, `action=${action} needs events: one or more example bodies.`); return events; };

    switch (action) {
      case "guide": return channelGuide(sent.topic);
      case "list": {
        const lines = channels.list().filter((channel) => views.sees(who, channel)).map((channel) => {
          const { id, name, revision, state, canChange, slots, unit: owner } = views.view(who, channel);
          return `${id} · ${name} · ${state} · revision ${revision}${owner ? ` · group ${owner.name}` : ""} · ${slots.map(({ slot, bots, team, unit, name: called }) => `${slot}: ${bots?.join(", ") || called || team || unit || "empty"}`).join("; ") || "no slots filled"}${canChange ? "" : " · can't be changed by who asked"}`;
        });
        return lines.join("\n") || "There are no channels yet. Use action=guide to make one.";
      }
      case "read": {
        const channel = needed(), { slots: told, requests: waiting, unit: owner, ...view } = views.view(who, channel);
        return hide(JSON.stringify({ ...view, ...(owner ? { unit: owner.name } : {}), mandate: turn.mandate?.of(channel.id), waitingForAnswer: waiting.length, slots: named(channel.slots, told), flow: channel.flow }), channel);
      }
      case "sample": {
        if (events.length) return JSON.stringify(examples().map((event) => { try { return sampleOf(JSON.parse(bodyOf(event))); } catch { throw new Refused(400, "An example in events is not JSON."); } }).reduce((one: Sample, other) => joinSamples(one, other)));
        const channel = needed();
        if (!views.readsLog(who, channel)) throw new Refused(403, FORBIDDEN);
        const kept = channels.samples(channel.id);
        if (channel.state !== "draft") {
          if (turn.outside) throw new Refused(403, "An event from another system started this turn, so it can't see what the channel ignored. A person has to ask for it in their own conversation.");
          const ignored = channels.ignored(channel.id);
          const said = !channel.log ? "The channel's log is off, so what it ignores is not kept." : ignored.length ? `What it ignored in the last 24 hours, by reason: names and kinds, never a value, with how many had each.\n${ignoredText(ignored)}` : "It ignored nothing in the last 24 hours that would help to put the flow right.";
          return [said, ...(kept.length ? [`What came before it was turned on:\n${JSON.stringify(kept)}`] : [])].join("\n");
        }
        return kept.length ? JSON.stringify(kept) : "Nothing arrived yet. The person copies the address from the channel's page into the system; then ask again.";
      }
      case "test": {
        const channel = seen(), { problems, tested } = testDraft(channel, edits, examples().map(testOf), { now: Date.now() });
        if (problems.length) throw new Refused(400, `The flow has problems:\n${problemsOf(problems)}`);
        return `Nothing was saved and nobody was woken.\n${JSON.stringify(tested)}`;
      }
      case "change": {
        const channel = seen();
        const wanted = changes(channel);
        if (!edits.length) throw new Refused(400, "action=change needs edits. Use action=guide to see how they are written.");
        if (channel) {
          const revision = at(channel), outcome = await cards.ask(asker, channel.id, { change: channel }, () => requests.change(asker, { channel: channel.id, revision, edits: wanted }), touched(edits));
          return told(outcome, outcome.is === "done" ? `Saved. The channel is at revision ${outcome.revision}.` : "");
        }
        const outcome = requests.change(asker, { edits: wanted });
        const made = outcome.is === "done" ? channels.get(outcome.channel) : null;
        if (made) cards.receipt(asker, made, "create", { revision: made.revision }, "");
        return told(outcome, made ? `Made channel ${made.id}, at revision ${made.revision}. It is off: try it with action=test, then ask with action=turn_on.` : "");
      }
      case "turn_on": {
        const channel = needed(), { mode } = sent;
        changes(channel);
        if (mode !== "collect" && mode !== "watch" && mode !== "on") throw new Refused(400, "action=turn_on needs mode: collect, watch or on.");
        const revision = at(channel), chosen = () => turn.mandate?.said(channel.id, sent.mandate) ?? "";
        if (sent.mandate !== undefined && channel.state === mode) return chosen();
        const answer = told(await cards.ask(asker, channel.id, { turnOn: mode }, () => requests.turnOn(asker, channel.id, revision, mode)), "Done, without a card: a person had approved this channel before.");
        return [answer, chosen()].filter(Boolean).join("\n");
      }
      case "pause": {
        const channel = needed();
        changes(channel);
        return told(await cards.ask(asker, channel.id, { pause: true }, () => requests.pause(asker, channel.id)), "Paused. What arrives now wakes nobody.");
      }
      case "delete": {
        const channel = needed(), { mode: what } = sent;
        changes(channel);
        if (what !== "channel" && what !== "history") throw new Refused(400, "action=delete needs mode: channel or history.");
        return told(await cards.ask(asker, channel.id, { delete: what }, () => requests.remove(asker, channel.id, what)), "Deleted.");
      }
    }
  }

  return (turn: EventChannelToolTurn): RouteHandler => async ({ res, path, method, json }) => {
    if (path !== EVENT_CHANNEL_TOOL_PATH) return PASS;
    if (method !== "POST") return json(res, 405, { error: "method not allowed" });
    const parsed = shape.safeParse(await turn.readBody());
    if (!parsed.success) return json(res, 400, { error: "event_flow takes action, and what that action needs: topic, channel_id, revision, edits, events (at most 20) or mode. Use action=guide." });
    try { return json(res, 200, { text: await run(parsed.data, turn) }); } catch (error) {
      if (error instanceof Refused) return json(res, error.status, { error: error.message });
      console.error(`event channels: the tool's ${parsed.data.action} failed (${error instanceof Error ? error.name : "error"})`);
      return json(res, 500, { error: "The channel could not be read or saved. Use action=read before trying again." });
    }
  };
}
