// What a note between two people's own bots (agent-links/note.ts) takes from this server: the owner's inbox, the one
// reminder of its hour and the card that opens it as a demand.
// Security: what is kept here is ids and hours, never the note or who sent it; only the person whose inbox it is answers.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import type { AgentLink } from "../../shared/agent-link.ts";
import { createLinkNotes, NOTE_CARD, type LinkNotes, type LinkNotesDeps, type NoteReminder, type NoteSend } from "../agent-links/note.ts";
import { writeFileAtomic } from "../atomic.ts";
import { startDueTimer } from "../due-timer.ts";
import { peerDeliveryReceipt, type PeerDeliveryReceipt } from "../peer-delivery.ts";
import type { RequestAuth } from "../request-auth.ts";
import { serverLine } from "../server-lines.ts";
import type { Message, Store } from "../store.ts";
import type { PersonInbox } from "./person-inbox.ts";
import { clip } from "./text-clip.ts";

export const LINK_NOTES_FILE = "link-notes.json";
const TITLE_MAX = 120;

const reminderSchema = z.object({ id: z.string(), linkId: z.string(), person: z.string(), threadId: z.string(), at: z.number() }).strict();
const fileSchema = z.object({ version: z.literal(1), reminders: z.array(reminderSchema) });

export interface LinkNotesHostDeps extends Omit<LinkNotesDeps, "deliver" | "offersTasks" | "remind" | "language"> {
  dataDir: string;
  /** The link a reminder came by, as it is now; null once it is gone. */
  linkOf(id: string): AgentLink | null;
  store: Pick<Store, "messagesFor" | "patchMessage" | "appendMessage" | "botByThread">;
  inbox: Pick<PersonInbox, "deliver" | "personOf" | "done" | "refresh"> & { home(person: string): { threadId: string } | null };
  /** `features.singleLine`, and a demand opened as the person would at the screen. */
  tasks: { on(): boolean; open(person: string, botId: string, title: string, heard: string): boolean };
  language(threadId: string): Parameters<typeof serverLine>[0];
  /** The key of who answers. */
  personOf(auth: RequestAuth): string | null;
  now?: () => number;
}

type Answer = { status: number; body: Record<string, unknown> };

export interface LinkNotesHost extends LinkNotes {
  /** Between two people's own agents a notice is a note: delivered here, with no turn and no record of a run.
   *  Null: the hand-off is work as usual (in a room, with files, or not between two people). */
  handOff(link: AgentLink | null | undefined, handing: Omit<NoteSend, "link"> & { to: { id: string; name: string }; mode: "consult" | "work" | "notify"; room: boolean; files: number }): PeerDeliveryReceipt | null;
  /** Null: it is no card of these. */
  answer(args: { threadId: string; requestId: string; behavior: string; message?: string; auth: RequestAuth }): Answer | null;
  /** Before these conversations are deleted; throws, and nothing is deleted, when their reminders cannot go. */
  forgetThreads(threadIds: readonly string[]): void;
  /** Reminds what is due now. */
  due(): void;
  stop(): void;
}

export function createLinkNotesHost(deps: LinkNotesHostDeps): LinkNotesHost {
  const { store, inbox } = deps;
  const clock = deps.now ?? Date.now;
  const file = join(deps.dataDir, LINK_NOTES_FILE);
  let reminders: NoteReminder[] = [];
  try {
    reminders = fileSchema.parse(JSON.parse(readFileSync(file, "utf8"))).reminders;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.warn("link notes: the reminders cannot be read; starting with none");
  }
  const write = (next: NoteReminder[]) => {
    writeFileAtomic(file, `${JSON.stringify({ version: 1, reminders: next })}\n`, { mode: 0o600 });
    reminders = next;
  };
  const tried = (act: () => void) => {
    try { act(); } catch (error) { console.error(`link notes: not saved (${error instanceof Error ? error.name : "error"})`); }
  };
  const language = (person: string) => { const home = inbox.home(person); return home ? deps.language(home.threadId) : undefined; };

  /** The owner answered it: its card, a line of theirs after it, or the line marked done. Gone counts as answered. */
  function answered({ person, id }: NoteReminder, lines: readonly Message[]): boolean {
    const at = lines.findIndex((line) => line.id === id), card = lines[at]?.card;
    return at < 0 || Boolean(card?.answered || card?.dismissed) || inbox.done(person, id)
      || lines.slice(at + 1).some((line) => line.role === "user" && !line.peerAsk && !line.relayed && line.sender?.id === person);
  }

  function due(): void {
    const now = clock(), ready = reminders.filter((one) => one.at <= now);
    if (!ready.length) return;
    // Before anything is told: it is told once.
    tried(() => write(reminders.filter((one) => one.at > now)));
    for (const one of ready) {
      // An ended or paused link says nothing more.
      const link = deps.linkOf(one.linkId);
      if (!link || !deps.standing(link)) continue;
      const lines = store.messagesFor(one.threadId);
      const from = lines.find((line) => line.id === one.id)?.inbox?.from;
      if (!from || answered(one, lines)) continue;
      const said = language(one.person);
      inbox.deliver(one.person, {
        kind: "notice", from: { name: from.name }, notify: "mention", title: serverLine(said, "server.links.note.title", { name: from.name }),
        text: serverLine(said, "server.links.note.reminder", { name: from.name, time: new Intl.DateTimeFormat(said ?? "en", { dateStyle: "medium", timeStyle: "short" }).format(one.at) }),
      });
    }
  }

  const timer = startDueTimer({ run: due, next: () => (reminders.length ? Math.min(...reminders.map((one) => one.at)) : null), ...(deps.now ? { now: deps.now } : {}) });
  timer.poke();

  const notes = createLinkNotes({
    ...deps, language, offersTasks: () => deps.tasks.on(),
    deliver: (person, delivery) => inbox.deliver(person, delivery),
    remind: (reminder) => { tried(() => write([...reminders, reminder])); timer.poke(); },
  });

  return {
    ...notes,
    handOff(link, { to, mode, room, files, ...send }) {
      if (!link || room || files || !notes.takes(link, mode)) return null;
      const delivered = notes.deliverNote({ link, ...send }) === "delivered";
      return peerDeliveryReceipt({ botId: to.id, botName: to.name, outcome: delivered ? "queued" : "failed", detail: delivered ? "delivered" : "not delivered" });
    },
    due,
    stop: () => timer.stop(),
    forgetThreads(threadIds) {
      const kept = reminders.filter((one) => !threadIds.includes(one.threadId));
      if (kept.length !== reminders.length) write(kept);
    },
    answer({ threadId, requestId, behavior, message = "", auth }) {
      if (!requestId.startsWith(NOTE_CARD)) return null;
      const line = store.messagesFor(threadId).find((one) => one.card?.requestId === requestId), card = line?.card;
      if (!line?.inbox || !card) return null;
      const person = inbox.personOf(threadId), botId = store.botByThread(threadId)?.id;
      if (!person || !botId || deps.personOf(auth) !== person) return { status: 403, body: { error: "Only who the note is for can answer it." } };
      if (card.answered || card.dismissed) return { status: 409, body: { error: "The request is no longer open." } };
      const picked = card.options.indexOf(message.trim());
      const no = behavior === "deny" || (behavior === "answer" && picked === 1);
      if (!no && (behavior !== "answer" || picked !== 0)) return { status: 400, body: { error: "Pick one of the options." } };
      store.patchMessage(threadId, line.id, { card: { ...card, ...(no ? { answered: "deny", dismissed: true } : { answered: "answer", answeredText: card.options[0] }) } });
      inbox.refresh(threadId);
      // The note's own words, without the name of who sent it.
      const prefix = `${line.inbox.from.name}: `, words = line.text?.startsWith(prefix) ? line.text.slice(prefix.length) : line.text ?? "";
      if (!no && !deps.tasks.open(person, botId, clip(words, TITLE_MAX), threadId)) {
        store.appendMessage(threadId, { role: "bot", kind: "activity", tool: { name: `notice: ${serverLine(deps.language(threadId), "server.links.note.notOpened")}`, ok: false } });
      }
      return { status: 200, body: { ok: true, outcome: no ? "denied" : "answered" } };
    },
  };
}
