// Who uses a bot, changed by a bot (2026-12-27-91, T12). Security invariant: a bot only takes access away; a call that
// would leave anyone with more than they had is refused whole. To give it back is the person's, on the screen. What is
// said of someone is what they can really do afterwards, so a call that would not bring them down to it is refused whole.
import { z } from "zod";

import { BOT_ACCESS_LEVELS, higherLevel, levelRank, sameAccess, visibilityFromAccess, type BotAccess, type BotAccessLevel } from "../../shared/bot-access.ts";
import { botOwner } from "../../shared/bot-owner.ts";
import { accessOf, memberLevel } from "../bot-visibility.ts";
import { may } from "../request-auth.ts";
import { serverLine, type ServerLineKey } from "../server-lines.ts";
import type { BotRecord } from "../store.ts";
import { StudioRefusal, type FamilyOutcome, type OperationFamily, type AskedBy } from "./apply.ts";
import type { StoredOperation } from "./changes.ts";
import type { StudioViewer } from "./structure.ts";

export interface AudienceFamilyDeps {
  bot(id: string): BotRecord | null | undefined;
  /** The name of who holds this entry of a bot's sharing; null when it names nobody here. */
  personName(entry: string): string | null;
  isActive(entry: string): boolean;
  email(entry: string): string | undefined;
  /** Whether their role lets them change every bot. */
  manages(entry: string): boolean;
  /** What the bot's group gives them, with the group's name; null when it gives nothing. `responds`: as its responsible. */
  group(bot: BotRecord, entry: string): { level: BotAccessLevel; name: string; responds?: boolean } | null;
  /** Writes and records the sharing before it returns, as the bot's own route does. */
  write(viewer: StudioViewer, botId: string, access: BotAccess): void;
  language?(person: string): string | undefined;
}

const text = z.string().min(1).max(300);
const schema = z.object({ op: z.literal("set_bot_audience"), bot: text, people: z.array(z.object({ id: text, level: z.enum(BOT_ACCESS_LEVELS) }).strict()).min(1).max(200) }).strict();
type PutBack = { op: "set_bot_audience"; bot: string; to: BotAccess; now: BotAccess };
type Asked = z.infer<typeof schema> | PutBack;
interface Planned { outcome: FamilyOutcome; write(): void }

const rank = (level: BotAccessLevel | undefined) => levelRank(level ?? "none");

/** `configures`: the line to say when all that is left is a role over the bot, and no other way to talk to it. */
type Source = { level: BotAccessLevel; line: ServerLineKey; configures?: ServerLineKey; params?: Record<string, string> };

/** What this entry can do with the bot under `access`, and what besides their own entry gives it, strongest first. */
function held(deps: AudienceFamilyDeps, bot: BotRecord, access: BotAccess, entry: string): { level: BotAccessLevel; shared: BotAccessLevel; sources: Source[] } {
  const open: Source = { level: access.everyone, line: "server.studio.audience.stillOpen" };
  // A domain is no person: what its people get besides is what everyone does.
  if (entry.startsWith("@")) {
    const level = higherLevel(access.everyone, access.people[entry] ?? "none");
    return { level, shared: level, sources: [open] };
  }
  const email = deps.email(entry)?.trim().toLowerCase(), group = deps.group(bot, entry);
  const domains = Object.entries(access.people).flatMap(([other, level]): Source[] =>
    other.startsWith("@") && email?.endsWith(other) ? [{ level, line: "server.studio.audience.stillDomain", params: { domain: other.slice(1) } }] : []);
  const sources: Source[] = [open, ...domains,
    ...(group ? [{ level: group.level, line: "server.studio.audience.stillGroup" as const, params: { group: group.name }, ...(group.responds ? { configures: "server.studio.audience.configuresGroup" as const } : {}) }] : []),
    ...(deps.manages(entry) ? [{ level: "edit" as const, line: "server.studio.audience.stillAdmin" as const, configures: "server.studio.audience.configuresAdmin" as const }] : [])];
  const shared = memberLevel({ ...bot, access, visibility: visibilityFromAccess(access, botOwner(bot)) }, { person: entry, ...(email ? { email } : {}) });
  return { level: sources.reduce((most, source) => higherLevel(most, source.level), shared), shared, sources: sources.sort((a, b) => rank(b.level) - rank(a.level)) };
}

const denied = () => new StudioRefusal(403, "denied", "server.org.failed.denied");

export function audienceFamily(deps: AudienceFamilyDeps): OperationFamily {
  function planned(viewer: StudioViewer, asked: Asked, via: AskedBy["via"]): Planned {
    if (!may(viewer.auth, "bots.manage")) throw denied();
    const bot = deps.bot(asked.bot);
    if (!bot || !viewer.visible.bot(bot.id)) throw new StudioRefusal(404, "missing", "server.studio.refused.missing");
    // A person's own DmzBot is theirs alone, and its owner always edits a bot: there is nothing to take.
    if (bot.defaultBot?.person || ("people" in asked && asked.people.some((one) => one.id === botOwner(bot)))) throw new StudioRefusal(409, "fixed", "server.studio.refused.fixed");
    const language = deps.language?.(viewer.person);
    const say = (key: ServerLineKey, params?: Record<string, string>) => serverLine(language, key, params);
    const now = accessOf(bot);
    let to: BotAccess, raised = false;
    const nameOf = (entry: string) => entry.startsWith("@") ? entry.slice(1) : deps.personName(entry) ?? say("server.studio.history.goneOther");
    const lowering: { id: string; level: BotAccessLevel }[] = [];
    if ("to" in asked) {
      if (!sameAccess(now, asked.now)) throw new StudioRefusal(409, "stale", "server.studio.refused.since");
      // Who has no account any more is given nothing back.
      to = { everyone: asked.to.everyone, people: Object.fromEntries(Object.entries(asked.to.people).filter(([entry]) => Object.hasOwn(now.people, entry) || deps.isActive(entry))) };
    } else {
      const people = { ...now.people };
      for (const { id, level } of asked.people) {
        const before = held(deps, bot, now, id).level;
        // Who is already there is left as they are, whatever their entry says.
        if (rank(level) === rank(before)) continue;
        raised ||= rank(level) > rank(before);
        lowering.push({ id, level });
        if (level === "none") delete people[id];
        else people[id] = level;
      }
      to = { everyone: now.everyone, people };
    }
    const changed = [...new Set([...Object.keys(now.people), ...Object.keys(to.people)])].filter((entry) => now.people[entry] !== to.people[entry]);
    const gives = raised || changed.some((entry) => rank(to.people[entry]) > rank(now.people[entry]));
    // Security: judged by the entry as kept, not by what it amounts to today, since a new one would outlast a later cut of
    // everyone's. It holds for an Undo too, which gives back: that one is the person's, on the screen.
    // Not a 403: nothing is wrong with who asks, and the bot is to be told what the path does not do.
    if (gives && via === "bot") throw new StudioRefusal(409, "denied", "server.studio.audience.refused");
    for (const { id, level } of gives ? [] : lowering) {
      const after = held(deps, bot, to, id);
      if (rank(after.level) <= rank(level)) continue;
      const over = after.sources.filter((one) => rank(one.level) > rank(level)), source = after.sources[0]!;
      const line = (rank(after.shared) <= rank(level) && over.every((one) => one.configures) ? source.configures : undefined) ?? source.line;
      throw new StudioRefusal(409, "still", line, undefined, { who: nameOf(id), bot: bot.name, ...source.params });
    }
    const lineOf = (entry: string) => {
      if (to.people[entry]) return say("server.studio.audience.lowered", { who: nameOf(entry), bot: bot.name });
      if (entry.startsWith("@")) return say("server.studio.audience.domainRemoved", { domain: nameOf(entry), bot: bot.name });
      return say("server.studio.audience.removed", { who: nameOf(entry), bot: bot.name });
    };
    const lines = "to" in asked ? [say("server.studio.history.audienceChanged", { bot: bot.name })] : changed.map(lineOf);
    const told = changed.map((entry) => ({ family: "audience", meaning: "assigned" as const, text: "to" in asked ? say("server.studio.history.audienceChanged", { bot: bot.name }) : lineOf(entry) }));
    const same = changed.length === 0;
    const undo: PutBack = { op: "set_bot_audience", bot: bot.id, to: now, now: to };
    return {
      outcome: {
        lines, shown: [], gains: gives ? told : [], losses: gives ? [] : told, hidden: false,
        // Taking from one is at once; what reaches several, or gives back, waits for the yes.
        confirm: gives || changed.length > 1 || changed.some((entry) => entry.startsWith("@")),
        undoable: true, undo: same ? [] : [undo as unknown as StoredOperation],
        kept: same ? [] : [{ op: "set_bot_audience", bot: bot.id }],
      },
      write: () => { if (!same) deps.write(viewer, bot.id, to); },
    };
  }

  return {
    name: "audience",
    operations: {
      set_bot_audience: { paths: ["bot"], input: schema, alone: true, touches: ({ bot }) => [`bot:${bot}.audience`], givenBackBy: () => "bots.manage" },
    },
    valueOf(key) {
      const bot = deps.bot(key.slice("bot:".length, key.lastIndexOf(".")));
      // Apart from a bot that is gone.
      return bot ? { access: accessOf(bot) } : null;
    },
    rehearse: (viewer, [one], via) => planned(viewer, one as Asked, via).outcome,
    async run(viewer, [one], { expect, record }, via) {
      const { outcome, write } = planned(viewer, one as Asked, via);
      expect(outcome);
      write();
      record(outcome);
    },
  };
}
