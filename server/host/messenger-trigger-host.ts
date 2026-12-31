// What wakes a bot from a channel, put together: who answers for each trigger, what waits, the work it becomes, the channel
// that falls, and what each screen reads of it (2026-12-27-99). It lives with the messengers and closes with them.
import type { MessengerTriggerView } from "../../shared/messengers.ts";
import type { MessengerTriggers } from "../identity/messenger-triggers.ts";
import type { Messengers } from "../identity/messengers.ts";
import type { MessengerDb } from "../messengers/db.ts";
import { createTriggerHeard, type TriggerHeardDeps } from "../messengers/trigger-heard.ts";
import { createTriggerEvents } from "../messengers/trigger-events.ts";
import type { TriggerFamilyDeps } from "../messengers/trigger-operations.ts";
import { createMessengerTriggerAuthority, type MessengerTriggerAuthorityDeps } from "./messenger-trigger-authority.ts";
import { createLineReach, createTriggerSpeech, type LineReachDeps, type TriggerSpeechDeps, type TriggerTurn } from "./messenger-trigger-speech.ts";
import { createTriggerNews, type TriggerNewsDeps } from "./messenger-trigger-news.ts";
import { createTriggerOutage, type TriggerOutageDeps } from "./messenger-trigger-outage.ts";
import { createTriggerWork, type TriggerWorkDeps } from "./messenger-trigger.ts";

export interface TriggerHostDeps {
  store: MessengerDb;
  triggers: MessengerTriggers;
  messengers: Pick<Messengers, "channel" | "channels">;
  authority: MessengerTriggerAuthorityDeps["authority"];
  audit: MessengerTriggerAuthorityDeps["audit"];
  mandates: TriggerFamilyDeps["mandates"];
  /** Whether this person may edit the bot. */
  edits(person: string, bot: string): boolean;
  work: Pick<TriggerWorkDeps, "runs" | "lines" | "store" | "kept">;
  notice: TriggerOutageDeps["notice"];
  news: TriggerNewsDeps;
  /** For what is said in a group: whose it is, and whether it is of one of the channels' own accounts. */
  people: Pick<TriggerHeardDeps, "spaceOf" | "personOf" | "uses" | "ours">;
  personName(id: string): string | null;
  groupName(id: string): string | null;
  /** For what the work of a trigger says in its group. What it is not given answers no. */
  speech?: Partial<Pick<LineReachDeps, "marks" | "connects" | "classOf" | "ownTools"> & Pick<TriggerSpeechDeps, "speak">>;
}

export function createTriggerHost({ store, triggers, messengers, authority, audit, mandates, edits, work: works, notice, news, people, personName, groupName, speech = {} }: TriggerHostDeps) {
  // Security: until deleting a group reaches the work of its triggers, nothing said in one wakes a bot.
  triggers.judgeWith({ edits, expires: () => false });
  const events = createTriggerEvents({ store, ruleOf: triggers.byId });
  const held = createMessengerTriggerAuthority({ triggers, messengers, authority, audit, mandateOf: (id) => mandates.get(id), cancelQueued: (id) => { work.cancelQueued(id); } });
  const work = createTriggerWork({ ...works, events, triggers, refOf: store.refOf, channelName: (id) => messengers.channel(id)?.name ?? null, check: held.check, tell: createTriggerNews(news) });
  const { out, over } = createTriggerOutage({ store, events, triggersOf: triggers.forChannel, notice, changed: work.changed, cancel: work.cancelAt });

  const { heard, entered, emptied } = createTriggerHeard({ ...people, store, events, triggers, channels: messengers.channels, changed: work.changed, emptied: work.cancelAt });

  const lineOf = ({ threadId }: TriggerTurn) => work.lineOf(threadId), triggerOf = (turn: TriggerTurn): string => lineOf(turn)?.trigger ?? "";
  const reach = createLineReach({
    store, lineOf, marks: speech.marks ?? (() => []), connects: speech.connects ?? (() => false), classOf: speech.classOf ?? (() => "write"), ownTools: speech.ownTools ?? (() => true),
    commands: (turn) => mandates.get(triggerOf(turn))?.native === "free",
  });
  const { say } = createTriggerSpeech({ lineOf, reach, mandated: (turn) => mandates.get(triggerOf(turn))?.classes.includes("send-pay") === true, speak: speech.speak ?? (() => ({ ok: false, why: "unknown", afterMs: null })) });

  /** As the work begins, what its engine reaches by itself marks its line. */
  const prompt: typeof work.prompt = (run) => {
    const text = work.prompt(run);
    return text !== null && run.threadId && !reach.begin({ botId: run.botId, threadId: run.threadId, generation: "" }) ? null : text;
  };

  function silentOf(trigger: string): Pick<MessengerTriggerView, "silent"> {
    const lines = work.linesOf(trigger), marks = lines.flatMap((line) => (line && reach.seen(line)) || []);
    if (!marks.length) return {};
    const newest = marks.reduce((one, other) => (other.at > one.at ? other : one));
    return { silent: { ...newest, all: marks.length === lines.length } };
  }

  return {
    say, lineReach: reach.before,
    /** Whether this conversation works for a trigger. */
    worksThere: (threadId: string): boolean => work.lineOf(threadId) !== null,
    /** For the way in, as it keeps what was said in a group. */
    heard: { heard, entered, emptied },
    out, over, start: work.start, stop: work.stop,
    /** For the automations' queue, which asks here before it asks the entry channels: null, or false, for a run of theirs. */
    runs: { threadOf: work.threadOf, prompt, runChanged: work.runChanged, whereTo: work.whereTo, authorOf: work.authorOf },
    family: { triggers, followed: held.followed, mandates },
    /** Security: the words, what it is told to do and the names of its groups go to who manages the channel alone. */
    viewsOf(link: string, reader: { id: string; manages: boolean; /** Whether the reader sees this person; unanswered is no. */ sees?(person: string): boolean }): MessengerTriggerView[] {
      return triggers.of(link).map((one) => {
        const standing = triggers.standingOf(one.id) ?? { is: "off" as const }, changes = reader.manages && edits(reader.id, one.bot);
        const name = personName(one.responsible), unseen = name !== null && !reader.sees?.(one.responsible);
        return {
          id: one.id, kind: one.kind, name: one.name, perPerson: one.perPerson, perGroup: one.perGroup, groups: one.groups.map((id) => ({ id, name: reader.manages ? groupName(id) : null })),
          ...(reader.manages ? { words: one.words, instructions: one.instructions } : {}), state: standing.is, ...("why" in standing ? { why: standing.why } : {}),
          responsible: unseen ? null : name, ...(unseen ? { hiddenResponsible: true as const } : {}), ...events.countOf(one.id), ...silentOf(one.id), revision: one.revision, can: { change: changes, stop: reader.manages },
        };
      });
    },
  };
}
export type TriggerHost = ReturnType<typeof createTriggerHost>;
