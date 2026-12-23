// What each person sees of the entry channels, and which they may change. Security: a channel with a bot the person may
// not chat with is hidden whole, as its conversations are: its flow and its log tell of that bot's work.
import type { BotAccessLevel } from "../../shared/bot-access.ts";
import type { ChannelDepartment, ChannelPause, ChannelView } from "../../shared/event-channel-view.ts";
import type { ChannelIngress } from "../event-channels/ingress.ts";
import type { Channel } from "../event-channels/channels.ts";
import { callSecretOf } from "../event-channels/poll-call.ts";
import { optionAt } from "../event-channels/registry/graph.ts";
import type { EventChannels } from "../event-channels/store.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import { may, type RequestAuth } from "../request-auth.ts";
import { editorOf } from "./automation-authority.ts";

/** What one person may do with each bot, and the conversations they read. */
export interface SeenBots { level(id: string): BotAccessLevel; thread(id: string): boolean }

/** Who asks: a person at the screen, or the one a bot's turn is for. */
export type ChannelAsker = RequestAuth | { person: string; /** The turn's own conversation, the one it is known to read. */ thread?: string };
export const askerOf = (who: ChannelAsker): string => ("person" in who ? who.person : editorOf(who)?.person) ?? "";

export interface ChannelViewDeps {
  channels: EventChannels;
  refused: ChannelIngress["refused"];
  visible(auth: RequestAuth): SeenBots;
  /** What someone may do now, for a turn, which has no request of theirs. */
  people: { permissionsOf(person: string): ReadonlySet<Permission> | null };
  level(person: string, botId: string): BotAccessLevel;
  /** Null for a bot that is gone. */
  bot(id: string): unknown;
  team(key: string): { name: string } | null;
  /** The key of each department, by its name. */
  departments(): ReadonlyMap<string, string>;
}

export type ChannelViews = ReturnType<typeof createChannelViews>;

export function createChannelViews({ channels, refused, visible, people, level, bot, team, departments }: ChannelViewDeps) {
  const holds = (who: ChannelAsker, permission: Permission): boolean => ("person" in who ? people.permissionsOf(who.person)?.has(permission) === true : may(who, permission));
  const seenBy = (who: ChannelAsker): SeenBots => {
    if (!("person" in who)) return visible(who);
    const to = (id: string) => level(who.person, id);
    return { level: to, thread: (id) => id === who.thread };
  };
  const manages = (who: ChannelAsker) => holds(who, "bots.manage");
  const fillings = (channel: Channel) => Object.values(channel.slots);
  /** Those still there: a deleted bot must not lock the channel to whoever would take it out. */
  const botsOf = (channel: Channel) => fillings(channel).flatMap((one) => ("bots" in one ? one.bots : [])).filter((id) => bot(id) !== null);
  const hasTeam = (channel: Channel) => fillings(channel).some((one) => "team" in one);

  const isAuthor = (who: ChannelAsker, channel: Channel) => channel.author === askerOf(who);

  /** Whether the person reads what came of its events: the author too only while they may chat with its bots. */
  function readsLog(who: ChannelAsker, channel: Channel): boolean {
    const seen = seenBy(who);
    return botsOf(channel).every((id) => ["chat", "edit"].includes(seen.level(id)));
  }

  function sees(who: ChannelAsker, channel: Channel): boolean {
    return isAuthor(who, channel) || (readsLog(who, channel) && (manages(who) || (botsOf(channel).length > 0 && !hasTeam(channel))));
  }

  function mayChange(who: ChannelAsker, channel: Channel): boolean {
    if (!holds(who, "webhooks.create")) return false;
    const seen = seenBy(who);
    return botsOf(channel).every((id) => seen.level(id) === "edit") && (manages(who) || !hasTeam(channel));
  }

  const mayCreate = (who: ChannelAsker): boolean => holds(who, "webhooks.create");

  /** Whether the person may put in a channel every bot these edits name. One that is not there is refused alike. */
  function mayPut(who: ChannelAsker, edits: unknown): boolean {
    const seen = seenBy(who);
    return (Array.isArray(edits) ? edits : []).every((edit: { to?: { bots?: unknown; team?: unknown } | null } | null) => {
      const to = edit && typeof edit === "object" && "slot" in edit ? edit.to : null;
      if (!to || typeof to !== "object") return true;
      if (to.team !== undefined && !manages(who)) return false;
      return !Array.isArray(to.bots) || to.bots.every((id) => typeof id !== "string" || (bot(id) !== null && seen.level(id) === "edit"));
    });
  }

  /** The departments the person may put in a channel. */
  const offered = (who: ChannelAsker): ChannelDepartment[] => (manages(who) ? [...departments()].map(([name, key]) => ({ key, name })) : []);

  function view(who: ChannelAsker, channel: Channel): ChannelView {
    const { id, flow, slots, state, log } = channel, source = flow.nodes.find(({ type }) => type === "source"), minutes = source && optionAt(source, "poll.everyMinutes"), secret = callSecretOf(flow);
    const reads = readsLog(who, channel), [last] = reads ? channels.trailPage(id, null, 1).lines : [], missed = reads ? channels.missed(id) : [];
    const asked = reads ? channels.requests(id).filter(({ by }) => seenBy(who).thread(by.thread)) : [];
    return {
      id, name: flow.name, revision: channel.revision, state, pausedReason: state === "paused" ? channel.pausedReason as ChannelPause | null : null, wasOn: channel.wasOn,
      collecting: state === "draft" && channels.secret(id, "secret") !== null, canChange: mayChange(who, channel), canRead: reads, log,
      source: { mode: String(source?.mode ?? ""), ...(typeof minutes === "number" ? { everyMinutes: minutes } : {}), ...(secret ? { callSecret: { ...secret, kept: channels.callSecret(id, secret.name, secret.origin) !== null } } : {}) },
      slots: Object.entries(slots).map(([slot, one]) => { const name = "team" in one ? team(one.team)?.name : undefined; return { slot, ...("bots" in one ? { bots: [...one.bots] } : one), ...(name === undefined ? {} : { name }) }; }),
      last: last ? { at: last.at, effect: last.effect, why: last.why } : null,
      day: log && reads ? channels.day(id) : null, refused: reads ? refused(id) : null, sample: reads ? channels.sampled(id) : null,
      missed: missed.length ? { subjects: missed.filter(({ subject }) => subject !== null).length, events: missed.reduce((sum, { count }) => sum + count, 0), since: Math.min(...missed.map(({ since }) => since)) } : null,
      requests: asked.map(({ id: request, at, by }) => ({ id: request, at, bot: by.bot, thread: by.thread })),
    };
  }

  return { sees, readsLog, mayChange, mayCreate, mayPut, departments: offered, view };
}
