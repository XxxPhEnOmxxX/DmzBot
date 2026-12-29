// "Look for groups" on a real server (spec 2026-12-27-96, G13): looking keeps nothing of the groups the account is in, only
// one the list had can be added, and the added one stays as silent as any pending group until someone lets the bot in.
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import type { MessengerGroupView } from "../shared/messengers.ts";
import { createMessengers } from "./identity/messengers.ts";
import { createOrg } from "./identity/org.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

const WAIT = { timeout: 40_000, interval: 150 };
const CHOSEN = { id: "group-99017", name: "Harbour crew" }, OTHER = { id: "group-66032", name: "Silent quarry" };
const WORD = "zinc-plated-secret";
let folder: string, data: string, server: IdentityServer, channel: string;

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), "dmz-group-find-"));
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

const tell = (line: object) => appendFileSync(join(folder, "in.jsonl"), `${JSON.stringify({ channel, ...line })}\n`);
const write = (news: object) => tell({ news: { id: randomUUID(), at: Date.now(), ...news } });
const ask = async (method: string, path: string, body?: unknown) => (await server.answer(method, path, server.ownerCookie(), {}, body)) as { status: number; body: any };
const files = (at: string): string[] => readdirSync(at, { withFileTypes: true }).flatMap((one) => (one.isDirectory() ? files(join(at, one.name)) : one.isFile() ? [join(at, one.name)] : []));
const absent = (planted: readonly string[]) => {
  const all = files(data).filter((file) => statSync(file).size > 0);
  expect(all.some((file) => file.endsWith("messengers.db"))).toBe(true);
  for (const word of planted) {
    expect(all.filter((file) => readFileSync(file).includes(word)), word).toEqual([]);
    expect(server.output().includes(word), word).toBe(false);
  }
};

it("lists without keeping, adds only what it listed, and reads nothing of it while it is pending", async () => {
  for (const group of [CHOSEN, OTHER]) tell({ member: group });
  const list = async () => ((await ask("GET", `/api/messengers/${channel}/groups`)).body.groups ?? []) as { found: string; name: string | null }[];
  await vi.waitFor(async () => { expect(await list(), server.output().slice(-2_000)).toHaveLength(2); }, WAIT);
  const listed = await list(), groups = async () => (await ask("GET", `/api/messengers/${channel}`)).body.groups as MessengerGroupView[];
  expect(listed.map(({ name }) => name)).toEqual([CHOSEN.name, OTHER.name]);
  expect(JSON.stringify(listed)).not.toContain(CHOSEN.id);
  expect(await groups()).toEqual([]);
  absent([CHOSEN.name, CHOSEN.id, OTHER.name, OTHER.id]);

  // Security: the id of the service, which a client may have learnt elsewhere, is no key.
  const add = (found: string) => ({ op: "add_messenger_group", channel, found });
  for (const found of [OTHER.id, "anything"]) expect((await ask("POST", "/api/studio/preview", { operations: [add(found)] })).status, found).toBe(400);
  const { mark } = (await ask("POST", "/api/studio/preview", { operations: [add(listed[0]!.found)] })).body;
  expect((await ask("POST", "/api/studio/apply", { operations: [add(listed[0]!.found)], mark })).status).toBe(200);
  expect(await groups()).toMatchObject([{ name: CHOSEN.name, state: "pending", revision: 0 }]);
  expect((await list()).map(({ name }) => name)).toEqual([OTHER.name]);

  const there = { conversation: { ...CHOSEN, kind: "group" }, from: { id: "member-551199", name: "Oriel Vance" } };
  write({ is: "message", text: WORD, mentioned: true, ...there });
  write({ is: "message", text: "is anyone there", conversation: { id: "direct-1", kind: "direct" }, from: { id: "direct-1" } });
  const out = () => (existsSync(join(folder, "out.jsonl")) ? readFileSync(join(folder, "out.jsonl"), "utf8").trim().split("\n").map((line) => (JSON.parse(line) as { conversation: string }).conversation) : []);
  await vi.waitFor(() => expect(out(), server.output().slice(-2_000)).toEqual(["direct-1"]), WAIT);
  absent([WORD, "Oriel Vance", "member-551199", CHOSEN.name, CHOSEN.id, OTHER.name, OTHER.id]);
}, 120_000);
