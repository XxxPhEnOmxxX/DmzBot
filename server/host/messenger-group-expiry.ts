// The term of what is kept of a group of a messenger (spec 2026-12-27-96, section 3; U1): 30 days after it was written,
// what someone without a linked account wrote, what they were quoted saying and what the bot answered them go, and with a
// session that old go the engine's history of it and its technical records. What linked people say to the bot stays, and
// so do the line's notes and how each session ended.
// Security invariant: who wrote each message is only what the server wrote outside its block (messenger-group.ts). A
// member's words cannot open or close a block, which `defuse` sees to.
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { messengerKeyOf } from "../messenger-lines.ts";
import { serverLine } from "../server-lines.ts";
import type { MessengerDb } from "../messengers/db.ts";
import { createGroupBlocks } from "../messengers/group-blocks.ts";
import type { Message, Store } from "../store.ts";
import type { FoundLine } from "./line-ending.ts";
import type { TriggerLine } from "./messenger-trigger-lines.ts";
import { isGroupLine } from "./messenger-group.ts";
import type { WorkLinesHost } from "./work-lines-host.ts";

const DAY = 24 * 60 * 60_000, HOUR = 60 * 60_000;
export const TERM_MS = 30 * DAY;

/** A call's heading, which the server writes right before the block of what was said. No words of a member open a block;
 * the line's notes, which come before the calls, may imitate a heading, so the last one counts. */
const HEADER = /^Message \d+ of \d+, .+, member \d+, (linked|from outside):\n\[UNTRUSTED GROUP MESSAGE\]$/gm;
const QUOTE = /It answers this, [^\n]*\n\[UNTRUSTED GROUP MESSAGE\]\n[\s\S]*?\n\[\/UNTRUSTED GROUP MESSAGE\]/g;
const UPLOAD = /attachments(?:\/|\\)+([A-Za-z0-9][\w.-]{0,200})/g;

export const uploadNames = (text: string): string[] => [...text.matchAll(UPLOAD)].map((found) => found[1]!);

/** The names of the uploads a cut leaves unnamed, written before the cut: a stop in between would forget them. */
const owedIn = (dataDir: string) => join(dataDir, "group-expiry.json");
const readOwed = (dataDir: string): string[] => {
  try { return JSON.parse(readFileSync(owedIn(dataDir), "utf8")) as string[]; } catch { return []; }
};
function writeOwed(dataDir: string, names: readonly string[]): void {
  writeFileSync(`${owedIn(dataDir)}.tmp`, JSON.stringify(names), { mode: 0o600 });
  renameSync(`${owedIn(dataDir)}.tmp`, owedIn(dataDir));
}
/** Has the next pass of the term remove those of these uploads that no message names any more. */
export function oweUploads(dataDir: string, names: Iterable<string>): void {
  writeOwed(dataDir, [...new Set([...readOwed(dataDir), ...names])]);
}

/** What stays of a row whose words went: what places it in the conversation. */
const bare = ({ id, at, role, parentId, replyToId, turnId, sendId, requestMessageId, turnTerminal, turnSucceeded }: Message, text: string): Message =>
  Object.fromEntries(Object.entries({ id, at, role, kind: "text", text, parentId, replyToId, turnId, sendId, requestMessageId, turnTerminal, turnSucceeded }).filter(([, value]) => value !== undefined)) as unknown as Message;

/** The rows of one conversation of a group that lose words now, as each is to stay. `marker` says that there was a cut. */
export function cutsOf(messages: readonly Message[], now: number, marker: string): Message[] {
  const cuts: Message[] = [];
  /** Whether what follows answers someone from outside, and whether what they asked is past the term: the answer goes with
   * it, so that none waits for a later pass, which could no longer tell whose it was. */
  let outside = false, asked = false;
  for (const message of messages) {
    const due = now - message.at >= TERM_MS;
    if (message.role !== "user") {
      if (outside && (asked || due) && !(message.kind === "text" && message.text === marker)) cuts.push(bare(message, marker));
      continue;
    }
    const text = message.text ?? "", call = messengerKeyOf(message.sendId) !== null && text.includes("[UNTRUSTED GROUP MESSAGE]");
    // Cut before, a row no longer says whose it was; what follows it was cut with it, or is cut as its own age says.
    if (text === marker) { outside = true; asked = true; continue; }
    const header = call ? [...text.matchAll(HEADER)].at(-1) : undefined;
    outside = header?.[1] === "from outside";
    asked = outside && due;
    if (!due || !call) continue;
    if (outside) { cuts.push(bare(message, marker)); continue; }
    const kept = text.replace(QUOTE, marker);
    if (kept !== text) cuts.push({ ...message, text: kept });
  }
  return cuts;
}

export interface GroupExpiryDeps {
  dataDir: string;
  lines: Pick<WorkLinesHost, "registry">;
  store: Pick<Store, "bots" | "taskByThread" | "messagesFor" | "cutMessage" | "setTaskClosedBy" | "forgetResumeCursors">;
  busy(bot: string, threadId: string): boolean;
  /** What the engines and the server's technical records keep of these conversations goes (delete-leftovers.ts). */
  forgetSessions(sessions: ReadonlyArray<{ botId: string; threadId: string }>): boolean;
  /** The record of what ran for these conversations, which quotes what was asked: it goes as a deleted one's does
   * (deleted-runs.ts). */
  forgetRuns(threadIds: readonly string[]): void;
  /** Removes those of these uploads that no message names any more. */
  removeUploads(names: ReadonlySet<string>): Promise<void>;
  /** What else holds words of these conversations in messages.db (message-db.ts). */
  forgetCopies(threadIds: readonly string[]): void;
  /** The queues of the messengers: what waited from a group for the whole term is stale. */
  queues: Pick<MessengerDb, "db" | "seal" | "open"> | null;
  threadLanguage(threadId: string): string | undefined;
  /** The work of the triggers of groups (messenger-trigger-lines.ts): all of it came from what was said there, so past
   * the term its conversations are deleted, not cut, and so is what their lines learned from it (U5). */
  triggers?: {
    lines(): readonly TriggerLine[];
    /** Stops what runs there and deletes these sessions (line-ending.ts). Rejects when one could not go. */
    erase(found: readonly FoundLine[]): Promise<void>;
    forgetLearned(line: string): Promise<void>;
    /** Takes the marks of the lines of which nothing is left (messenger-trigger-lines.ts). */
    dropMarks(): void;
  };
  now?(): number;
}

export function createGroupExpiry(deps: GroupExpiryDeps) {
  const now = deps.now ?? Date.now;
  /** Sessions with nothing left to lose, so that each pass does not load them all again. */
  const done = new Set<string>();

  function cutSession(botId: string, threadId: string): boolean {
    const marker = serverLine(deps.threadLanguage(threadId), "server.messengers.group.cut");
    const messages = deps.store.messagesFor(threadId), cuts = cutsOf(messages, now(), marker);
    // First: should it not go, nothing is cut and the next pass asks again.
    deps.forgetRuns([threadId]);
    const forgotten = deps.forgetSessions([{ botId, threadId }]);
    if (cuts.length) {
      const cut = new Set(cuts.map(({ id }) => id));
      oweUploads(deps.dataDir, messages.filter(({ id }) => cut.has(id)).flatMap((message) => uploadNames(JSON.stringify(message))));
      for (const message of cuts) deps.store.cutMessage(threadId, message);
    }
    // After the cut: it is what rewrites the database's journal, which still holds the words the rows had.
    deps.forgetCopies([threadId]);
    if (!forgotten) return cuts.length > 0;
    deps.store.forgetResumeCursors(botId, threadId);
    // A held line can keep a session past a day: what is younger than the term is met again.
    if (messages.every(({ at }) => now() - at >= TERM_MS)) done.add(threadId);
    return cuts.length > 0;
  }

  function dropStale(): void {
    deps.queues?.db.prepare("UPDATE inbox SET sealed = NULL, batch = NULL WHERE sealed IS NOT NULL AND received_at <= ? AND conversation IN (SELECT id FROM conversations WHERE kind = 'group')").run(now() - TERM_MS);
    if (deps.queues) createGroupBlocks(deps.queues.db).expire(now() - TERM_MS);
    deps.queues?.db.prepare("UPDATE trigger_events SET sealed = NULL, batch = NULL, run = NULL WHERE sealed IS NOT NULL AND received_at <= ? AND place IN (SELECT id FROM conversations WHERE kind = 'group')").run(now() - TERM_MS);
  }

  /** Who is from outside and wrote nothing for the whole term loses the name. The row stays, so that their number in the
   * group is nobody else's, and the name comes back with them. A mark that is not there counts as from outside. */
  function forgetNames(): void {
    const queues = deps.queues;
    if (!queues) return;
    const keep = queues.db.prepare("UPDATE group_members SET sealed = ? WHERE conversation = ? AND ref = ?");
    for (const row of queues.db.prepare("SELECT conversation, ref, sealed FROM group_members WHERE last_at <= ?").all(now() - TERM_MS)) {
      const conversation = String(row.conversation), ref = String(row.ref), at = `${conversation}/${ref}`;
      const opened = queues.open("member", at, row.sealed as Uint8Array);
      const { name, linked } = opened ? JSON.parse(opened.toString("utf8")) as { name?: string; linked?: true } : {} as { name?: string; linked?: true };
      if (name !== undefined && !linked) keep.run(queues.seal("member", at, "{}"), conversation, ref);
    }
  }

  async function eraseTriggerWork({ bot, line, sessions }: FoundLine): Promise<void> {
    const triggers = deps.triggers!, threads = sessions.map(({ thread }) => thread);
    deps.forgetRuns(threads);
    // Before the sessions, which are all that says it is still owed; and after, for what a turn wrote as it stopped.
    await triggers.forgetLearned(line);
    await triggers.erase([{ bot, line, sessions }]);
    deps.forgetCopies(threads);
    await triggers.forgetLearned(line);
  }

  /** At the start and every hour. The cut itself is done when this returns; the promise is for the uploads and for the
   * work of triggers, which has to stop first. */
  function expire(): { sessions: number; uploads: Promise<void> } {
    let sessions = 0;
    dropStale();
    forgetNames();
    const registry = deps.lines.registry();
    if (registry) for (const bot of deps.store.bots) {
      for (const line of registry.linesOf(bot.id).filter(isGroupLine)) {
        for (const { thread, openedAt, endedAt } of registry.sessionsOf(line.id)) {
          const age = now() - openedAt;
          if (age < TERM_MS - DAY || done.has(thread) || deps.busy(bot.id, thread)) continue;
          // Ended a day before it is due, so that no call goes on in it.
          if (endedAt === null && registry.holdOf(line.id) === null) {
            registry.endSession(thread, "done");
            deps.store.setTaskClosedBy(bot.id, thread, { botId: bot.id, name: bot.name, at: now() });
          }
          if (age < TERM_MS) continue;
          try {
            if (cutSession(bot.id, thread)) sessions++;
          } catch (error) {
            console.error(`messengers: what a group's conversation kept past its term stayed behind (${error instanceof Error ? error.name : "unknown"})`);
          }
        }
      }
    }
    const going = (deps.triggers?.lines() ?? []).flatMap((found) => {
      const past = found.sessions.filter(({ openedAt }) => now() - openedAt >= TERM_MS);
      return past.length ? [{ ...found, sessions: past }] : [];
    });
    const names = readOwed(deps.dataDir);
    // What a deleted message handed over while these went waits for the next pass.
    const settled = () => {
      const left = readOwed(deps.dataDir).filter((name) => !names.includes(name));
      if (left.length) writeOwed(deps.dataDir, left);
      else rmSync(owedIn(deps.dataDir), { force: true });
    };
    const uploads = Promise.all([
      names.length ? deps.removeUploads(new Set(names)).then(settled) : Promise.resolve(),
      ...going.map((found) => eraseTriggerWork(found).catch((error: unknown) => {
        console.error(`messengers: what the work of a trigger kept past its term stayed behind (${error instanceof Error ? error.name : "unknown"})`);
      })),
    ]).then(() => { deps.triggers?.dropMarks(); });
    return { sessions: sessions + going.reduce((total, { sessions: past }) => total + past.length, 0), uploads };
  }

  let timer: ReturnType<typeof setInterval> | undefined;
  const run = () => void expire().uploads.catch((error: unknown) => console.error(`messengers: uploads of a group stayed behind (${error instanceof Error ? error.name : "unknown"})`));
  return {
    expire,
    start(): void {
      run();
      timer = setInterval(run, HOUR);
      timer.unref();
    },
    close(): void { clearInterval(timer); },
  };
}
export type GroupExpiry = ReturnType<typeof createGroupExpiry>;
