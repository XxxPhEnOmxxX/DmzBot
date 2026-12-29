// Whoever has a phone today is not who had it yesterday: of someone known by the phone alone, nothing passes to the next
// day, through the core and up to the conversation the bot has (spec, W6).
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { createMessengerContact } from "../../host/messenger-contact.ts";
import { openWorkLines, type WorkLines } from "../../work-lines/lines.ts";
import { openMessengers, type MessengerDb } from "../db.ts";
import { createWho } from "../who.ts";
import { readNews } from "./whatsapp-qr-news.ts";

/** Midnight of the installation, on 2026-12-28 in São Paulo. */
const MIDNIGHT = Date.parse("2026-12-28T03:00:00Z"), HOUR = 3_600_000;
let dir: string, store: MessengerDb, lines: WorkLines;
beforeEach(() => { vi.stubEnv("TZ", "America/Sao_Paulo"); dir = mkdtempSync(join(tmpdir(), "dmz-phone-")); store = openMessengers(dir); lines = openWorkLines(dir); });
afterEach(() => { vi.unstubAllEnvs(); lines.close(); store.close(); rmSync(dir, { recursive: true, force: true }); });

/** Somebody writes from that phone, and the bot has it in a conversation of its own. */
function arrives(id: string, at: number, lid?: string, phone = "5511900000002") {
  const read = readNews({ key: { remoteJid: `${phone}@s.whatsapp.net`, ...(lid ? { remoteJidAlt: `${lid}@lid` } : {}), fromMe: false, id }, at, message: { conversation: id } }, "9000");
  if (read.is !== "news") throw new Error(read.is);
  const talk = createWho({ store, spaceOf: () => "one", personOf: () => null }).conversationOf("c", read.message);
  const { id: contact, ref } = store.db.prepare("SELECT k.id, k.ref FROM conversations v JOIN contacts k ON k.id = v.contact WHERE v.id = ?").get(talk) as { id: string; ref: string };
  const tasks: { threadId: string }[] = [];
  const bot = { id: "orders", name: "Orders" };
  const thread = createMessengerContact({
    db: store.db, channelName: () => "Office", lines: { registry: () => lines },
    store: {
      bots: [bot], bot: () => bot, tasks: () => tasks, taskByThread: (_bot: string, threadId: string) => ({ threadId }),
      createTask(...given: unknown[]) { const task = { threadId: `t-${id}` }; tasks.push(task); (given[8] as (one: object) => void)(task); return task; },
    },
  } as never).contactThread("c", bot.id, contact);
  return { talk, contact, ref, thread };
}

it("someone who writes from that phone on another day finds no contact, conversation or session of who had it", () => {
  const first = arrives("A1", MIDNIGHT - HOUR), again = arrives("A2", MIDNIGHT - 1), heir = arrives("B1", MIDNIGHT);
  expect(again, "the same day, it all goes on").toEqual(first);
  for (const what of ["talk", "contact", "ref", "thread"] as const) expect(heir[what], what).not.toBe(first[what]);
  expect(store.db.prepare("SELECT count(*) AS n FROM contacts").get()!.n, "and nothing of before is deleted").toBe(2);
  expect(lines.lineOfThread(heir.thread)!.id).not.toBe(lines.lineOfThread(first.thread)!.id);
});

it("someone WhatsApp names that same day goes on in the conversation they had, as one contact, and the heir of the phone still finds nothing", () => {
  const first = arrives("A1", MIDNIGHT - HOUR), named = arrives("A2", MIDNIGHT - 1, "7001");
  expect(named.thread).toBe(first.thread);
  expect(store.db.prepare("SELECT count(*) AS n FROM contacts").get()!.n).toBe(1);
  const heir = arrives("B1", MIDNIGHT);
  for (const one of [first, named]) for (const what of ["talk", "contact", "ref", "thread"] as const) expect(heir[what], what).not.toBe(one[what]);
  expect(arrives("A3", MIDNIGHT + HOUR, "7001", "5511900000009").thread, "and who had it goes on as they were, by a new phone").toBe(first.thread);
});
