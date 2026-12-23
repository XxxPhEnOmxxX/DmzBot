// What each person sees of the entry channels, and which they may change. Security: a channel with a bot the person may
// not chat with is hidden whole, as its conversations are: its flow and its log tell of that bot's work.
import type { BotAccessLevel } from "../../shared/bot-access.ts";
import type { ChannelDepartment, ChannelPause, ChannelView } from "../../shared/event-channel-view.ts";
import type { ChannelIngress } from "../event-channels/ingress.ts";
import type { Channel } from "../event-channels/channels.ts";
import { callSecretOf } from "../event-channels/poll-call.ts";
import { optionAt } from "../event-channels/registry/graph.ts";
import type { EventChannels } from "../event-channels/store.ts";
import { may, type RequestAuth } from "../request-auth.ts";
import { editorOf } from "./automation-authority.ts";

/** What one person may do with each bot, and the conversations they read. */
export interface SeenBots { level(id: string): BotAccessLevel; thread(id: string): boolean }

export interface ChannelViewDeps {
  channels: EventChannels;
  refused: ChannelIngress["refused"];
  visible(auth: RequestAuth): SeenBots;
  /** Null for a bot that is gone. */
  bot(id: string): unknown;
  team(key: string): { name: string } | null;
  /** The key of each department, by its name. */
  departments(): ReadonlyMap<string, string>;
}

export type ChannelViews = ReturnType<typeof createChannelViews>;

export function createChannelViews({ channels, refused, visible, bot, team, departments }: ChannelViewDeps) {
  const manages = (auth: RequestAuth) => may(auth, "bots.manage");
  const fillings = (channel: Channel) => Object.values(channel.slots);
  /** Those still there: a deleted bot must not lock the channel to whoever would take it out. */
  const botsOf = (channel: Channel) => fillings(channel).flatMap((one) => ("bots" in one ? one.bots : [])).filter((id) => bot(id) !== null);
  const hasTeam = (channel: Channel) => fillings(channel).some((one) => "team" in one);

  const isAuthor = (auth: RequestAuth, channel: Channel) => channel.author === editorOf(auth)?.person;

  /** Whether the person reads what came of its events: the author too only while they may chat with its bots. */
  function readsLog(auth: RequestAuth, channel: Channel): boolean {
    const seen = visible(auth);
    return botsOf(channel).every((id) => ["chat", "edit"].includes(seen.level(id)));
  }

  function sees(auth: RequestAuth, channel: Channel): boolean {
    return isAuthor(auth, channel) || (readsLog(auth, channel) && (manages(auth) || (botsOf(channel).length > 0 && !hasTeam(channel))));
  }

  function mayChange(auth: RequestAuth, channel: Channel): boolean {
    if (!may(auth, "webhooks.create")) return false;
    const seen = visible(auth);
    return botsOf(channel).every((id) => seen.level(id) === "edit") && (manages(auth) || !hasTeam(channel));
  }

  /** Whether the person may put in a channel every bot these edits name. One that is not there is refused alike. */
  function mayPut(auth: RequestAuth, edits: unknown): boolean {
    const seen = visible(auth);
    return (Array.isArray(edits) ? edits : []).every((edit: { to?: { bots?: unknown; team?: unknown } | null } | null) => {
      const to = edit && typeof edit === "object" && "slot" in edit ? edit.to : null;
      if (!to || typeof to !== "object") return true;
      if (to.team !== undefined && !manages(auth)) return false;
      return !Array.isArray(to.bots) || to.bots.every((id) => typeof id !== "string" || (bot(id) !== null && seen.level(id) === "edit"));
    });
  }

  /** The departments the person may put in a channel. */
  const offered = (auth: RequestAuth): ChannelDepartment[] => (manages(auth) ? [...departments()].map(([name, key]) => ({ key, name })) : []);

  function view(auth: RequestAuth, channel: Channel): ChannelView {
    const { id, flow, slots, state, log } = channel, source = flow.nodes.find(({ type }) => type === "source"), minutes = source && optionAt(source, "poll.everyMinutes"), secret = callSecretOf(flow);
    const reads = readsLog(auth, channel), [last] = reads ? channels.trailPage(id, null, 1).lines : [], missed = reads ? channels.missed(id) : [];
    const asked = reads ? channels.requests(id).filter(({ by }) => visible(auth).thread(by.thread)) : [];
    return {
      id, name: flow.name, revision: channel.revision, state, pausedReason: state === "paused" ? channel.pausedReason as ChannelPause | null : null, wasOn: channel.wasOn,
      collecting: state === "draft" && channels.secret(id, "secret") !== null, canChange: mayChange(auth, channel), canRead: reads, log,
      source: { mode: String(source?.mode ?? ""), ...(typeof minutes === "number" ? { everyMinutes: minutes } : {}), ...(secret ? { callSecret: { ...secret, kept: channels.callSecret(id, secret.name, secret.origin) !== null } } : {}) },
      slots: Object.entries(slots).map(([slot, one]) => { const name = "team" in one ? team(one.team)?.name : undefined; return { slot, ...("bots" in one ? { bots: [...one.bots] } : one), ...(name === undefined ? {} : { name }) }; }),
      last: last ? { at: last.at, effect: last.effect, why: last.why } : null,
      day: log && reads ? channels.day(id) : null, refused: reads ? refused(id) : null, sample: reads ? channels.sampled(id) : null,
      missed: missed.length ? { subjects: missed.filter(({ subject }) => subject !== null).length, events: missed.reduce((sum, { count }) => sum + count, 0), since: Math.min(...missed.map(({ since }) => since)) } : null,
      requests: asked.map(({ id: request, at, by }) => ({ id: request, at, bot: by.bot, thread: by.thread })),
    };
  }

  return { sees, readsLog, mayChange, mayPut, departments: offered, view };
}
