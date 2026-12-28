// On a real server, a group that nobody let the bot into leaves no word of what is written there: not in a database, a
// file, a log or an engine's prompt (spec 2026-12-27-96, section 3).
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { createMessengers } from "./identity/messengers.ts";
import { createOrg } from "./identity/org.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

const WAIT = { timeout: 40_000, interval: 150 };
const PLANTED = ["zinc-plated-secret", "member-551199", "Oriel Vance", "+5511912345678", "group-88421", "Harbour crew"];
let folder: string, data: string, server: IdentityServer, channel: string;

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), "dmz-messenger-group-"));
  server = await startIdentityServer({ NODE_OPTIONS: `--import=${new URL("./testing/simulated-messenger-hooks.mjs", import.meta.url).href}`, DMZ_TEST_SIMULATED_MESSENGER: folder });
  server.ownerCookie();
  const ana = server.cookieFor(["bots.create", "connectors.manage", "bots.manage", "bots.trust"]);
  const bot = ((await server.answer("GET", "/api/bots", ana)).body.bots as Array<{ id: string; defaultBot?: object }>).find((one) => one.defaultBot)!;
  await server.restart((dataDir) => {
    data = dataDir;
    server.database((db) => {
      const id = String(db.prepare("SELECT id FROM people WHERE email = 'person1@example.test'").get()!.id), messengers = createMessengers(db, createOrg(db).read);
      messengers.judgeWith({ bot: () => null, ownBotOf: () => bot.id, gaps: () => ({}) });
      const made = messengers.add(id, { kind: "simulated", name: "Office", place: { at: "company" }, default: { own: true } });
      channel = messengers.change(id, made.id, made.revision, { on: true }).id;
    });
  });
}, 240_000);
afterAll(async () => { await server?.stop(); rmSync(folder, { recursive: true, force: true }); });

const files = (at: string): string[] => readdirSync(at, { withFileTypes: true }).flatMap((one) => (one.isDirectory() ? files(join(at, one.name)) : one.isFile() ? [join(at, one.name)] : []));

it("keeps nothing of a group nobody decided on, and goes on with who writes directly", async () => {
  const [word, member, name, phone, group, title] = PLANTED as [string, string, string, string, string, string];
  const write = (news: object) => appendFileSync(join(folder, "in.jsonl"), `${JSON.stringify({ channel, news: { id: randomUUID(), at: Date.now(), ...news } })}\n`);
  const there = { conversation: { id: group, kind: "group", name: title }, from: { id: member, name, phone } };
  write({ is: "joined", bot: true, ...there });
  for (const more of [{}, { mentioned: true }, { replyTo: "m0" }, { forwarded: true }, { media: [{ kind: "document", name: `${word}.txt`, mime: "text/plain", base64: Buffer.from(word).toString("base64") }] }]) write({ is: "message", text: word, ...there, ...more });
  // Whoever is linked to nobody is told so: by then everything before it was dealt with.
  write({ is: "message", text: "is anyone there", conversation: { id: "direct-1", kind: "direct" }, from: { id: "direct-1" } });
  const out = () => (existsSync(join(folder, "out.jsonl")) ? readFileSync(join(folder, "out.jsonl"), "utf8").trim().split("\n").map((line) => (JSON.parse(line) as { conversation: string }).conversation) : []);
  await vi.waitFor(() => expect(out(), server.output().slice(-2_000)).toEqual(["direct-1"]), WAIT);

  const all = files(data).filter((file) => statSync(file).size > 0);
  expect(all.some((file) => file.endsWith("messengers.db"))).toBe(true);
  for (const planted of PLANTED) {
    expect(all.filter((file) => readFileSync(file).includes(planted)), planted).toEqual([]);
    expect(server.output().includes(planted), planted).toBe(false);
  }
}, 90_000);
