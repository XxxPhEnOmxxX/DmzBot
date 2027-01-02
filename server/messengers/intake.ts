// The one way in: a message is stored, kept in the order of its conversation, given to who answers it, and then
// forgotten (ADR 0035). What a connection hands over is delivered once, also when the server stops halfway.
// Security invariants: who writes and who answers are asked again at each delivery; a code or an invitation never
// reaches a bot; the log never has content, an id or a name.
import type { OutsideSource } from "../turn-taint.ts";
import type { Attend } from "./attend.ts";
import { type Blocks, wishOf } from "./blocks.ts";
import type { MessengerDb } from "./db.ts";
import type { Incoming, IncomingMedia, MessengerAbilities, Sender } from "./driver.ts";
import { isWritten, keepsOf, keptOf, type Keep, type Standing, type Written } from "./group-intake.ts";
import type { GroupLeaves } from "./group-leaves.ts";
import { createGroupMoves, groupBy, numberingOf } from "./group-moves.ts";
import { createGroupRounds, type GroupHooks } from "./group-rounds.ts";
import type { Brought } from "./invites.ts";
import { shownName } from "./sender.ts";
import type { TriggerHeard } from "./trigger-heard.ts";
import type { Kept, LeftWords, Unheard } from "./messages-left.ts";
import { createWho, type Who } from "./who.ts";

/** What another bot had, in a conversation it passed on. "message": what they wrote and it left for the other to answer, with
 * a summary of that conversation when there is one. "result": what it finished since, for whoever answers them now; `failed`: some or all
 * of it did not get done, and `text` may be empty. */
export interface PassedOn { what: "message" | "result"; by: string; text: string; summary?: string; failed?: true; /** What that conversation had read of outside, or of another line: the marks go where its words go (turn-taint.ts). */ read?: OutsideSource[] }

export interface ReceivedMessage {
  /** The same at every delivery of this message, and no other's. */
  key: string;
  at: number;
  text?: string;
  media?: readonly IncomingMedia[];
  /** The `key` of the message it answers. */
  replyTo?: string;
  choice?: string;
  forwarded: boolean;
  /** Written while the channel was away. */
  missed: boolean;
  /** It comes from the bot that had the conversation (owner.ts), and not from the service. */
  passed?: PassedOn;
}

/** One turn's worth: what `messages` say goes together. */
export interface Received {
  channel: string;
  conversation: string;
  who: Who;
  /** What the service calls them. */
  name?: string;
  bot: string;
  link: string;
  by: "owner" | "named" | "default";
  messages: ReceivedMessage[];
  /** Messages already delivered that were changed since, or taken back (`text` null): to show, not to answer. */
  changes: { of: string; text: string | null }[];
}

/** Resolves once the conversation has it. When it rejects nothing was opened, and it comes again. A stop of the server
 * brings the same messages again, with the same keys. */
export type Deliver = (item: Received) => Promise<void>;
/** What the server itself says there: a code came or an invitation was opened and waits for the yes on the web, an account was linked or is someone
 * else's, there were too many tries, nobody here answers this sender, what they sent is of a kind that is not read here,
 * the channel is of another account and waits for the yes of who was linked, no bot writes to them first any more or may again, or their "stop" was taken as the answer to a question. */
export type IntakeNotice = "stopped" | "returned" | "left" | "chosen" | "offered" | "invited" | "again" | "linked" | "taken" | "limit" | "refused" | "unsupported";

export interface IntakeDeps {
  /** The groups deleted and still to be left; without it none is. */
  leaves?: Pick<GroupLeaves, "heard">;
  store: Pick<MessengerDb, "db" | "transaction" | "seal" | "open" | "refOf">;
  blocks: Pick<Blocks, "standing" | "about" | "block" | "unblock" | "seen">;
  service(channel: string): { space: string; can?: Pick<MessengerAbilities, "groups"> };
  personOf(channel: string, space: string, ref: string): string | null;
  attends(conversation: { channel: string; owner: string | null; id?: string }, person: string | null, text: string): Attend;
  /** An invitation or a code in the message (invites.ts). */
  brought(channel: string, sender: Sender, message: { text?: string; startToken?: string }): Brought;
  /** Whether this sender opened an invitation that its person has not said yes to. */
  waitsForYes(channel: string, sender: Sender): boolean;
  /** Asks who this sender is linked to whether they are still they, when the channel is of another account since: "waits"
   * when they were asked already. Null: there is nothing to ask. */
  askAgain(channel: string, sender: Sender): "asked" | "waits" | null;
  deliver: Deliver;
  /** Keeps what a stranger wrote on the channel of someone's own. Null: the channel is nobody's own, and they are refused. */
  leave?(channel: string, ref: string, name: string, words: LeftWords): Kept | null;
  /** A stranger's voice note in words, or why not. Without it, only that it came is kept. */
  hearLeft?(channel: string, ref: string, voice: IncomingMedia): Promise<{ text: string } | { unheard: Unheard }>;
  notice(conversation: string, what: IntakeNotice): void;
  /** They asked for no more messages: what is open with them ends. When it rejects, it is asked again. */
  ended(channel: string, contact: string): Promise<void>;
  /** What "stop" says there before that, to someone linked: it is an answer the open question has, or work of `owner` runs. */
  meant?(conversation: string, owner: string | null, person: string, text: string): "answer" | "work" | null;
  /** Whether a bot was let into a group, and what it reads there; without it none was. The rest is what becomes of what is
   * kept of it, which waits while nobody takes it. */
  groups?: GroupHooks | Pick<GroupHooks, "standing">;
  /** The service says an identity is now another (rename.ts). When it throws, the service says it again. */
  renamed?(channel: string, from: string, to: Sender): void;
  /** They wrote there, and what they ask of the server is kept: what waited for that may go (outbox.ts). */
  wrote?(conversation: string): void;
  /** What is kept of a group may wake a bot with nobody calling it. It never throws. */
  triggers?: TriggerHeard;
  /** What this bot finished was told to nobody, since they asked for no more or an admin blocked them. */
  untold?(bot: string, channel: string): void;
  /** These messages will not be delivered: what was fetched for them can go. Said before they are forgotten. */
  unwanted?(conversation: string, keys: readonly string[]): void;
  log?(line: string): void;
}

const MINUTE = 60_000, DAY = 86_400_000;
const REMEMBERED_MS = 30 * DAY;
const PER_MINUTE = 20;
/** How long the parts of one album, or of what was missed, may be apart; and the most they are waited for. */
const SETTLE_MS = 1_500, SETTLE_MAX_MS = 30_000;
const RETRY_MS = 1_000, RETRY_MAX_MS = 5 * MINUTE;

export interface Row { number: number; ref: string; batch: number | null; receivedAt: number; news: Written; missed: boolean; passed?: PassedOn; /** In a group: it calls nobody, and is to be read with the rest. */ later?: true }
export interface Entry { rows: Row[]; first: Row; text?: string; gone: boolean }
type Next = { is: "none" } | { is: "wait"; ms: number } | { is: "ready"; entries: Entry[] };

export function createIntake(deps: IntakeDeps) {
  const { store, attends, brought, blocks, deliver, notice } = deps, { db, transaction, refOf } = store;
  const log = deps.log ?? ((line: string) => console.warn(line));
  const who = createWho({ store, spaceOf: (channel) => deps.service(channel).space, personOf: deps.personOf });
  const running = new Set<string>(), held = new Set<string>(), lately = new Map<string, number[]>();
  const stop = new AbortController();
  let cleaned = 0, untold = false;

  /** `by`: the service's id of the conversation it came by. */
  const keyOf = (conversation: string, id: string, by?: string): string => {
    const channel = by === undefined ? undefined : db.prepare("SELECT channel FROM conversations WHERE id = ?").get(conversation)?.channel;
    return refOf(numberingOf(store, conversation, channel === undefined ? undefined : refOf(`conversation/${String(channel)}`, by!)), id);
  };
  const row = (number: number) => `inbox/${number}`;

  const sleep = (ms: number) => new Promise<void>((resolve) => {
    if (stop.signal.aborted) return resolve();
    const done = () => { clearTimeout(timer); stop.signal.removeEventListener("abort", done); resolve(); };
    const timer = setTimeout(done, ms);
    timer.unref();
    stop.signal.addEventListener("abort", done);
  });

  function clean(): void {
    if (Date.now() - cleaned < DAY / 24) return;
    cleaned = Date.now();
    for (const [conversation, times] of lately) if (!times.some((at) => cleaned - at < MINUTE)) lately.delete(conversation);
    db.prepare("DELETE FROM inbox WHERE sealed IS NULL AND received_at < ?").run(cleaned - REMEMBERED_MS);
  }

  /** False when it is there already. */
  function add(conversation: string, { id, at, conversation: { id: by } }: Incoming, kept: object): boolean {
    const made = db.prepare("INSERT INTO inbox (conversation, ref, at, received_at) VALUES (?, ?, ?, ?) ON CONFLICT (conversation, ref) DO NOTHING").run(conversation, keyOf(conversation, id, by), at, Date.now());
    if (made.changes === 0) return false;
    const number = Number(made.lastInsertRowid);
    db.prepare("UPDATE inbox SET sealed = ? WHERE number = ?").run(store.seal("incoming", row(number), JSON.stringify(kept)), number);
    clean();
    return true;
  }

  /** What still waits in the conversation, in order. */
  function waiting(conversation: string): Row[] {
    return db.prepare("SELECT number, ref, batch, received_at, sealed FROM inbox WHERE conversation = ? AND sealed IS NOT NULL ORDER BY number").all(conversation).flatMap((one) => {
      const number = Number(one.number), opened = store.open("incoming", row(number), one.sealed as Uint8Array);
      if (!opened) return [];
      const { missed, passed, keep, ...news } = JSON.parse(opened.toString("utf8")) as Written & { missed: boolean; passed?: PassedOn; keep?: Keep };
      return [{ number, ref: String(one.ref), batch: one.batch === null ? null : Number(one.batch), receivedAt: Number(one.received_at), news: news as Written, missed, ...(passed ? { passed } : {}), ...(keep === "batch" ? { later: true as const } : {}) }];
    });
  }

  /** `along`: what is done with them, kept together with their being over. The server may stop between any two writes, and
   * a message whose answer from the server itself was lost would never come again. */
  const forget = (rows: readonly Row[], along?: () => void) => {
    const clear = db.prepare("UPDATE inbox SET sealed = NULL, batch = NULL WHERE number = ?");
    transaction(() => {
      for (const { number } of rows) clear.run(number);
      along?.();
    });
  };

  /** A change of a message that still waits goes into it; of one already delivered, it stands on its own. */
  function entriesOf(conversation: string, rows: readonly Row[]): Entry[] {
    const entries: Entry[] = [], byRef = new Map<string, Entry>();
    for (const one of rows) {
      const { news } = one, target = news.is === "message" ? undefined : byRef.get(keyOf(conversation, news.of, news.conversation.id));
      if (target && news.is !== "message") {
        target.rows.push(one);
        if (news.is === "delete") target.gone = true;
        else target.text = news.text;
        continue;
      }
      const entry: Entry = { rows: [one], first: one, gone: news.is === "delete", ...("text" in news && news.text !== undefined ? { text: news.text } : {}) };
      entries.push(entry);
      if (news.is === "message") byRef.set(one.ref, entry);
    }
    return entries;
  }

  function next(conversation: string): Next {
    const rows = waiting(conversation), [first] = rows, now = Date.now();
    if (!first) return { is: "none" };
    // Chosen before the server stopped: the same again, so what was delivered is known by its keys.
    if (first.batch !== null) return { is: "ready", entries: entriesOf(conversation, rows.filter(({ batch }) => batch === first.batch)) };
    const recent = (lately.get(conversation) ?? []).filter((at) => now - at < MINUTE);
    lately.set(conversation, recent);
    if (recent.length >= PER_MINUTE) {
      held.add(conversation);
      return { is: "wait", ms: recent[0]! + MINUTE - now };
    }
    const all = entriesOf(conversation, rows), alone = all.findIndex((entry) => entry.first.passed !== undefined);
    // What another bot passed on is a turn's worth by itself.
    if (alone === 0) return { is: "ready", entries: [all[0]!] };
    const entries = alone < 0 ? all : all.slice(0, alone);
    if (held.delete(conversation)) return { is: "ready", entries };
    const lead = entries[0]!, album = lead.first.news.is === "message" ? lead.first.news.album : undefined, joins = lead.first.news.is === "message" && lead.first.news.joins === true;
    if (album === undefined && !joins && !lead.first.missed) return { is: "ready", entries: [lead] };
    const together: Entry[] = [];
    for (const entry of entries) {
      const { news, missed } = entry.first;
      const sentWith = news.is === "message" && (joins ? news.joins === true || news.album !== undefined : album !== undefined && news.album === album);
      if (entry !== lead && !(lead.first.missed && missed) && !sentWith) break;
      together.push(entry);
    }
    const last = Math.max(...together.map(({ first: { receivedAt } }) => receivedAt));
    // Whatever follows says that the group is whole.
    const whole = together.length < all.length || now - last >= SETTLE_MS || now - lead.first.receivedAt >= SETTLE_MAX_MS;
    return whole ? { is: "ready", entries: together } : { is: "wait", ms: last + SETTLE_MS - now };
  }

  const messageOf = (conversation: string, { first, text }: Entry): ReceivedMessage => {
    const news = first.news as Extract<Written, { is: "message" }>;
    return {
      key: first.ref, at: news.at, ...(text === undefined ? {} : { text }), ...(news.media?.length ? { media: news.media } : {}),
      ...(news.replyTo === undefined ? {} : { replyTo: keyOf(conversation, news.replyTo) }), ...(news.choice === undefined ? {} : { choice: news.choice }),
      forwarded: news.forwarded, missed: first.missed, ...(first.passed ? { passed: first.passed } : {}),
    };
  };

  type Voices = ReadonlyMap<Entry, { text: string } | { unheard: Unheard }>;
  /** The first voice note among these is heard; any other is only said to have come. */
  async function voicesOf(channel: string, sender: Sender, entries: readonly Entry[]): Promise<Voices> {
    const found: Array<[Entry, IncomingMedia]> = entries.flatMap((entry) => {
      const voice = entry.first.news.is === "message" ? entry.first.news.media?.find(({ kind }) => kind === "voice") : undefined;
      return voice ? [[entry, voice]] : [];
    });
    if (!found.length || !deps.hearLeft) return new Map();
    const [[entry, voice], ...others] = found as [[Entry, IncomingMedia], ...Array<[Entry, IncomingMedia]>];
    const heard = await deps.hearLeft(channel, refOf(deps.service(channel).space, sender.id), voice);
    return new Map([[entry, heard], ...others.map(([other]) => [other, { unheard: "daily-limit" as const }] as const)]);
  }

  /** Null when the channel is nobody's own. */
  function leftBy(channel: string, sender: Sender, entries: readonly Entry[], voices: Voices): Kept[] | null {
    const ref = refOf(deps.service(channel).space, sender.id), kept: Kept[] = [];
    for (const entry of entries) {
      const { first: { news }, text } = entry;
      if (news.is !== "message") continue;
      const heard = voices.get(entry);
      const files = news.media?.map(({ kind, name }) => ({ kind, ...(name ? { name } : {}), ...(kind === "voice" && heard ? ("text" in heard ? { said: heard.text } : { unheard: heard.unheard }) : {}) }));
      const done = deps.leave!(channel, ref, sender.name ?? "", { ...(text ? { text } : {}), ...(files?.length ? { files } : {}) });
      if (done === null) return null;
      kept.push(done);
    }
    return kept;
  }

  /** Once a day to each. */
  function refuse(conversation: string, contact: string, why: "refused" | "invited" | "left" = "refused"): void {
    const told = db.prepare("UPDATE contacts SET refused_at = ? WHERE id = ? AND (refused_at IS NULL OR refused_at <= ?)").run(Date.now(), contact, Date.now() - DAY).changes > 0;
    if (told) notice(conversation, why);
  }

  /** Whether they asked about being written to, which is dealt with here. */
  async function wished(conversation: string, { channel, contact, owner }: { channel: string; contact: string; owner: string | null }, { rows, first, text }: Entry): Promise<boolean> {
    const { news, receivedAt } = first, wish = news.is === "message" ? wishOf({ ...news, text }) : null, { asked, admin } = blocks.standing(channel, contact);
    if (wish === null || (wish === "return" && asked === null)) return false;
    if (wish === "return") {
      // Security: one sent before they last asked, and looked at after, takes nothing back.
      if (asked !== null && asked > receivedAt) forget(rows);
      else forget(rows, () => {
        blocks.unblock(channel, contact, "asked");
        if (!admin) notice(conversation, "returned");
      });
      return true;
    }
    const person = who.linkedTo(channel, news.from), meant = person === null || admin ? null : deps.meant?.(conversation, owner, person, text!) ?? null;
    if (meant !== null) {
      if (meant === "answer") notice(conversation, "chosen");
      return false;
    }
    // Asked twice in a row is told once. The same message again was not told yet: its work did not end.
    const told = asked !== null && asked !== receivedAt && db.prepare("SELECT 1 FROM inbox WHERE conversation = ? AND received_at > ? AND number < ?").get(conversation, asked, first.number) === undefined;
    blocks.block(channel, contact, "asked", null, receivedAt);
    if (!admin) await deps.ended(channel, contact);
    forget(rows, () => { if (!admin && !told) notice(conversation, "stopped"); });
    return true;
  }

  async function handle(conversation: string, entries: readonly Entry[]): Promise<void> {
    const place = db.prepare("SELECT channel, owner, contact FROM conversations WHERE id = ?").get(conversation)!;
    const channel = String(place.channel), contact = String(place.contact), left: Entry[] = [], changes: Received["changes"] = [];
    const at = { channel, contact, owner: place.owner as string | null };
    let sender = entries[0]!.first.news.from;
    if (blocks.standing(channel, contact).admin) {
      for (const { first: { passed } } of entries) if (passed?.what === "result") deps.untold?.(passed.by, channel);
      for (const entry of entries) if (!entry.gone && !entry.first.passed) await wished(conversation, at, entry);
      deps.unwanted?.(conversation, entries.flatMap(({ first }) => (first.news.is === "message" ? first.ref : [])));
      return forget(entries.flatMap((entry) => entry.rows));
    }
    // What they wrote and then asked for no more, before it was looked at, wakes no bot.
    const stale = ({ first }: Entry) => (blocks.standing(channel, contact).asked ?? 0) > first.receivedAt;
    const drop = ({ rows, first }: Entry) => {
      deps.unwanted?.(conversation, [first.ref]);
      forget(rows);
    };
    for (const entry of entries) {
      const { news } = entry.first;
      if (news.is !== "message") {
        if (stale(entry)) { drop(entry); continue; }
        changes.push({ of: keyOf(conversation, news.of), text: news.is === "edit" ? news.text : null });
        continue;
      }
      if (entry.gone) continue;
      sender = news.from;
      if (entry.first.passed) {
        if (entry.first.passed.what === "message" && stale(entry)) { drop(entry); continue; }
        // What it asks of the server was dealt with when it came. What a bot finished is told to nobody once they asked for no more.
        if (entry.first.passed.what === "message" || blocks.standing(channel, contact).asked === null) left.push(entry);
        else { forget(entry.rows); deps.untold?.(entry.first.passed.by, channel); }
        continue;
      }
      if (await wished(conversation, at, entry)) continue;
      if (stale(entry)) { drop(entry); continue; }
      const found = brought(channel, news.from, { text: entry.text, startToken: news.startToken });
      // Someone already linked has no code to send here: six digits are what they meant to say.
      if (found === null || (found.is === "limit" && who.linkedTo(channel, news.from) !== null)) { left.push(entry); continue; }
      forget(entry.rows, () => {
        if (found.is === "invited") db.prepare("UPDATE contacts SET refused_at = ? WHERE id = ?").run(Date.now(), contact);
        notice(conversation, found.is);
      });
    }
    if (entries.some(({ first }) => first.news.is === "message" && !first.passed)) deps.wrote?.(conversation);
    const rows = entries.flatMap((entry) => entry.rows);
    const taken = entries.flatMap(({ first, gone }) => (gone && first.news.is === "message" ? first.ref : []));
    if (taken.length) deps.unwanted?.(conversation, taken);
    if (!left.length && !changes.length) return forget(rows);

    const person = who.linkedTo(channel, sender);
    // Not even as someone unknown, or who opened an invitation that is not theirs would get a turn out of it.
    const waits = person === null && deps.waitsForYes(channel, sender);
    const again = person === null && !waits && left.length > 0 ? deps.askAgain(channel, sender) : null;
    if (again !== null) {
      deps.unwanted?.(conversation, left.map(({ first }) => first.ref));
      forget(rows);
      if (again === "asked") notice(conversation, "again");
      return;
    }
    const attend: Attend = waits ? { refuse: "strangers" } : attends({ channel, owner: place.owner as string | null, id: conversation }, person, left.map(({ text }) => text ?? "").join("\n"));
    if ("refuse" in attend) {
      if (left.length) deps.unwanted?.(conversation, left.map(({ first }) => first.ref));
      const stranger = attend.refuse === "strangers" && person === null && !waits && deps.leave !== undefined;
      const voices = stranger ? await voicesOf(channel, sender, left) : new Map();
      // Blocked by an admin while it was being heard: nothing of theirs is kept.
      if (stranger && blocks.standing(channel, contact).admin) return forget(rows);
      return forget(rows, () => {
        if (!left.length) return;
        const kept = stranger ? leftBy(channel, sender, left, voices) : null;
        // It says the words were noted, so it is not said of those past a limit.
        if (kept === null) refuse(conversation, contact, waits ? "invited" : "refused");
        else if (kept.includes("kept")) refuse(conversation, contact, "left");
      });
    }
    const read = left.filter(({ first: { news }, text }) => !(news.is === "message" && news.unsupported !== undefined && !text && !news.media?.length && news.choice === undefined));
    if (read.length < left.length) {
      forget(left.filter((entry) => !read.includes(entry)).flatMap((entry) => entry.rows), () => { notice(conversation, "unsupported"); });
      left.splice(0, left.length, ...read);
      if (!left.length && !changes.length) {
        lately.set(conversation, [...lately.get(conversation) ?? [], Date.now()]);
        return forget(rows);
      }
    }
    const { bot, link, by, as } = attend, name = shownName(sender.name ?? "");
    // Only the bot that had the message has something to change.
    if (!left.length && by !== "owner") return forget(rows);
    transaction(() => {
      if (left.length && place.owner !== bot) db.prepare("UPDATE conversations SET owner = ?, owner_since = ? WHERE id = ?").run(bot, Date.now(), conversation);
      const mark = db.prepare("UPDATE inbox SET batch = ? WHERE number = ? AND sealed IS NOT NULL");
      for (const { number } of rows) mark.run(rows[0]!.number, number);
    });
    await deliver({
      channel, conversation, who: as === "person" ? { person: person! } : { contact }, ...(name ? { name } : {}), bot, link, by,
      messages: left.map((entry) => messageOf(conversation, entry)), changes,
    });
    if (stop.signal.aborted) return;
    forget(rows);
    if (left.length) lately.set(conversation, [...lately.get(conversation) ?? [], Date.now()]);
  }

  /** Many write at once, and each turn that begins keeps the server busy for a moment: one conversation at a time, with
   * whatever else waits served in between. None waits for another's end. Null: it may begin now. */
  const line: (() => void)[] = [];
  let begun = false;
  /** Two rounds of the event loop: what is due in this one, and what it brings, runs first. */
  const later = (go: () => void) => setImmediate(() => { setImmediate(go); });
  function room(): void {
    const go = line.shift();
    if (!go) { begun = false; return; }
    go();
    later(room);
  }
  function inTurn(): Promise<void> | null {
    if (begun) return new Promise((resolve) => { line.push(resolve); });
    begun = true;
    later(room);
    return null;
  }

  const groups = deps.groups && "deliver" in deps.groups ? deps.groups : null;
  const rounds = groups && createGroupRounds({
    store, blocks, who, hooks: groups, spaceOf: (channel) => deps.service(channel).space, waiting: (group) => entriesOf(group, waiting(group)), forget, stopped: () => stop.signal.aborted, ...(deps.unwanted ? { unwanted: deps.unwanted } : {}),
  });
  const moves = groups && createGroupMoves({ store, decided: groups.decided });
  const isGroup = (conversation: string) => db.prepare("SELECT kind FROM conversations WHERE id = ?").get(conversation)?.kind === "group";

  async function run(conversation: string): Promise<void> {
    const group = isGroup(conversation);
    for (let failures = 0; !stop.signal.aborted;) {
      try {
        const turn = inTurn();
        if (turn) await turn;
        if (stop.signal.aborted) break;
        if (group) {
          // Asked with nothing awaited before the end, or what comes in between would wake nobody.
          if (!rounds?.waits(conversation)) break;
          const wait = await rounds.round(conversation);
          failures = 0;
          if (wait !== null) await nap(conversation, wait);
          continue;
        }
        const found = next(conversation);
        if (found.is === "none") break;
        if (found.is === "wait") { await sleep(found.ms); continue; }
        await handle(conversation, found.entries);
        failures = 0;
      } catch (error) {
        if (stop.signal.aborted) break;
        failures += 1;
        log(`messengers: a delivery failed (${error instanceof Error ? error.name : "unknown"}), try ${failures}; it comes again`);
        // Nothing was opened, so a message changed meanwhile goes changed.
        try { db.prepare("UPDATE inbox SET batch = NULL WHERE conversation = ?").run(conversation); } catch { /* It comes again as it was. */ }
        await sleep(Math.min(RETRY_MS * 2 ** (failures - 1), RETRY_MAX_MS));
      }
    }
    running.delete(conversation);
  }
  /** Null when it cannot be told: the message is let go, and does not come again. */
  function standingOf(conversation: string): Standing | null {
    try {
      const standing = deps.groups?.standing(conversation) ?? null;
      untold = false;
      return standing;
    } catch (error) {
      if (!untold) log(`messengers: the standing of a group could not be read (${error instanceof Error ? error.name : "unknown"}); what is written there is let go`);
      untold = true;
      return null;
    }
  }

  const isBlocked = (channel: string, { id, phone, passing }: Sender) => { const { asked, admin } = blocks.about(channel, refOf(deps.service(channel).space, id), phone, passing); return asked !== null || admin; };

  /** Someone else came into a group. Nothing of it is written but for what waits for that, and no group is made by it. */
  function newcomer(channel: string, message: Extract<Incoming, { is: "joined" }>): void {
    transaction(() => {
      const ref = refOf(`conversation/${channel}`, message.conversation.id), found = groupBy(store, channel, ref);
      // By the id it goes by now alone.
      const group = found?.by === ref ? found.id : null;
      const standing = group === null ? null : standingOf(group);
      if (standing?.is !== "active" || standing.readsSince === null || message.at < standing.readsSince) return;
      // Security: the ids they went by are read too, since nothing here joins them to the id of now, as a conversation does.
      if ([message.from, ...(message.from.aliases ?? []).map((id) => ({ id }))].some((one) => isBlocked(channel, one))) return;
      // Security: the phone serves the check above and goes no further.
      const { phone: _checked, ...from } = message.from;
      deps.triggers?.entered({ channel, group: group!, standing }, { ...message, from });
    });
  }

  /** The bot is in it no more: nothing said there is read any longer. */
  function empty(group: string): void {
    deps.triggers?.emptied(group);
    const rows = waiting(group);
    if (rows.length) deps.unwanted?.(group, rows.flatMap(({ news, ref }) => (news.is === "message" ? ref : [])));
    forget(rows, () => { db.prepare("DELETE FROM group_reads WHERE conversation = ?").run(group); });
  }

  /** What the service tells of a group itself. Of one never heard of, or by an id it no longer goes by, it is nothing. */
  function heardOf(channel: string, message: Extract<Incoming, { is: "left" | "moved" | "group" }>): void {
    if (!groups || !moves) return;
    if (message.is === "moved") {
      const { id: from } = message.conversation, done = transaction(() => moves.moved(channel, from, message.to));
      if (done.is === "same") groups.changed();
      if (done.is === "taken") { groups.joined(done.group); empty(done.group); }
      return;
    }
    const group = moves.now(channel, message.conversation.id);
    if (group === null) return;
    if (message.is === "left") { groups.left(group); empty(group); return; }
    who.groupIs(group, message);
    groups.readable?.(group);
    groups.changed();
  }

  /** Nothing of the message is written before what is kept of it is decided. */
  function receiveInGroup(channel: string, message: Incoming, missed: boolean): void {
    if (message.is === "joined" && !message.bot) return newcomer(channel, message);
    const joined = message.is === "joined";
    if (!isWritten(message) && !joined) return;
    const kept = transaction(() => {
      const met = db.prepare("SELECT 1 FROM group_ids WHERE channel = ? AND ref = ?").get(channel, refOf(`conversation/${channel}`, message.conversation.id)) !== undefined;
      const id = who.conversationOf(channel, message);
      let standing = standingOf(id);
      // Some services say it at each connection, of every group: only one the bot was out of is asked about again.
      if (joined && standing?.is === "out" && groups) { groups.back(id); standing = standingOf(id); }
      if (standing?.is === "pending" && (joined || !met)) groups?.pending(id);
      // Also of a group that is stopped now: what was read while it was not is still in its lines.
      if (message.is === "delete") groups?.deleted?.(id, keyOf(id, message.of, message.conversation.id));
      if (standing?.is !== "active" || !isWritten(message)) return null;
      if (message.is === "message" && !message.ownNumber) rounds?.spoke(id, message.from);
      const has = (sql: string, ...values: string[]) => db.prepare(sql).get(...values) !== undefined;
      const keep = keepsOf(standing, message, {
        // Redundant on purpose: `keyOf` is already of this conversation, so it and the condition on it cover each other.
        answersBot: message.is === "message" && message.replyTo !== undefined && has("SELECT 1 FROM outbox WHERE conversation = ? AND sent_ref = ?", id, keyOf(id, message.replyTo, message.conversation.id)),
        blocked: isBlocked(channel, message.from),
        known: message.is !== "message" && has("SELECT 1 FROM inbox WHERE conversation = ? AND ref = ?", id, keyOf(id, message.of, message.conversation.id)),
      });
      if (keep === "nothing") return null;
      // Whoever is blocked may be known by the phone alone, which is not kept.
      const quoted = message.is === "message" ? message.quoted?.from : undefined, hushed = quoted && isBlocked(channel, quoted) ? { ...message, quoted: undefined } : message;
      if (!add(id, message, { ...keptOf(hushed, keep), missed, keep })) return null;
      if (message.is === "message") deps.triggers?.heard({ channel, group: id, standing }, message);
      return id;
    });
    if (kept !== null && rounds) wake(kept);
  }

  /** What waits for a batch of a group is cut short by what is written there next. */
  const napping = new Map<string, () => void>();
  const nap = (conversation: string, ms: number) => Promise.race([sleep(ms), new Promise<void>((resolve) => { napping.set(conversation, resolve); })]).finally(() => { napping.delete(conversation); });

  const wake = (conversation: string) => {
    napping.get(conversation)?.();
    if (stop.signal.aborted || running.has(conversation)) return;
    running.add(conversation);
    void Promise.resolve().then(() => run(conversation));
  };

  /** They blocked the bot on the service, which asks for no more as "stop" does, with nothing to tell them. Who never
   * wrote there has no conversation, and none is made. */
  async function blockedBy(channel: string, talk: string): Promise<void> {
    const place = db.prepare("SELECT contact FROM conversations WHERE channel = ? AND ref = ? AND kind = 'direct'").get(channel, refOf(`conversation/${channel}`, talk));
    if (!place) return;
    const contact = String(place.contact), { admin } = blocks.standing(channel, contact);
    // By the clock of this server, as what they write afterwards is.
    blocks.block(channel, contact, "asked", null, Date.now());
    if (!admin) await deps.ended(channel, contact);
  }

  return {
    /** Resolves once it is stored, and rejects when it was not. */
    async receive(channel: string, message: Incoming, { missed = false }: { missed?: boolean } = {}): Promise<void> {
      // Security: a connection that takes part in no group leaves nothing of one, not even that it is there.
      if (message.conversation.kind === "group" && deps.service(channel).can?.groups === "none") return;
      // Security: of a group that was deleted and is still to be left nothing is written.
      if (message.conversation.kind === "group" && deps.leaves?.heard(channel, message)) return;
      if (message.conversation.kind === "group") return message.is === "left" || message.is === "moved" || message.is === "group" ? heardOf(channel, message) : receiveInGroup(channel, message, missed);
      if (message.is === "renamed") return deps.renamed?.(channel, message.from.id, message.to);
      if (message.is === "blocked") return blockedBy(channel, message.conversation.id);
      if (!isWritten(message) || (message.is === "message" && message.ownNumber)) return;
      const conversation = transaction(() => {
        const id = who.conversationOf(channel, message);
        blocks.seen(channel, String(db.prepare("SELECT contact FROM conversations WHERE id = ?").get(id)!.contact));
        return add(id, message, { ...message, missed }) ? id : null;
      });
      if (conversation !== null) wake(conversation);
    },

    /** Whether the group was let in, so that a connection may keep what is written there before it is received. */
    keeps(channel: string, conversation: string): boolean {
      const ref = refOf(`conversation/${channel}`, conversation);
      const id = groupBy(deps.store, channel, ref)?.id ?? db.prepare("SELECT id FROM conversations WHERE channel = ? AND ref = ?").get(channel, ref)?.id;
      return id !== undefined && standingOf(String(id))?.is === "active";
    },

    /** What waited when the server stopped. Call it once the deliveries can be taken. */
    resume(): void {
      clean();
      for (const one of db.prepare("SELECT DISTINCT i.conversation FROM inbox i JOIN conversations v ON v.id = i.conversation WHERE i.sealed IS NOT NULL AND (v.kind = 'direct' OR ?)").all(rounds ? 1 : 0)) wake(String(one.conversation));
    },

    /** The bot is out of this group, by something the service did not tell. */
    empty,

    /** Something waits in this conversation that did not come by `receive`. */
    wake,

    /** What is under way comes again at the next start. */
    close(): void { stop.abort(); },
  };
}
export type Intake = ReturnType<typeof createIntake>;
