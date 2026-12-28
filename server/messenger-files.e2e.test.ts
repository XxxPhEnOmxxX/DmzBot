// The files of a conversation by a messenger, both ways, on a real server with a fake engine, the simulated service and a
// transcriber of this test's own.
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { MessengerPermission } from "../shared/messengers.ts";
import { createMessengers } from "./identity/messengers.ts";
import { createOrg } from "./identity/org.ts";
import { readSeal } from "./messengers/seal.ts";
import { sealSender } from "./messengers/sender.ts";
import { oggBytes } from "./testing/audio-fixtures.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";

type Line = { role: string; text?: string };
type Out = { conversation: string; text?: string; files: string[]; kinds: string[] };
const WAIT = { timeout: 40_000, interval: 150 };
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

describe("the files of a conversation by a messenger", () => {
  let folder: string, server: IdentityServer, ana: string, person: string, bot: { id: string; threadId: string }, channel: string, transcriber: Server, heard: number;
  const at = (name: string) => join(folder, name);
  const writes = (more: object) => {
    const news = { is: "message", id: randomUUID(), at: Date.now(), conversation: { id: "ana-phone", kind: "direct" }, from: { id: "ana-phone", name: "Ana" }, ...more };
    appendFileSync(at("in.jsonl"), `${JSON.stringify({ channel, news })}\n`);
  };
  const out = (): Out[] => (existsSync(at("out.jsonl")) ? readFileSync(at("out.jsonl"), "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line) as Out) : []);
  const theirs = async () => ((await server.answer("GET", `/api/threads/${bot.threadId}/messages?limit=100`, ana)).body.messages as Line[]).filter(({ role }) => role === "user").map(({ text }) => text ?? "");
  const paths = (text: string) => [...text.matchAll(/ path="([^"]+)"/g)].map((match) => match[1]!);
  const registry = <T>(use: (messengers: ReturnType<typeof createMessengers>, dataDir: string) => T) => server.restart((dataDir) => server.database((db) => {
    const messengers = createMessengers(db, createOrg(db).read);
    messengers.judgeWith({ bot: () => null, ownBotOf: () => bot.id, gaps: () => ({}) });
    use(messengers, dataDir);
  }));
  const allow = (permissions: readonly MessengerPermission[]) => registry((messengers) => {
    messengers.changeLink(person, channel, messengers.channel(channel)!.revision, messengers.linksOf(channel)[0]!.id, { permissions });
  });

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), "dmz-messenger-files-e2e-"));
    heard = 0;
    transcriber = createServer((req, res) => {
      req.resume();
      req.on("end", () => { heard += 1; res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ text: "bring the invoice" })); });
    });
    await new Promise<void>((resolve) => { transcriber.listen(0, "127.0.0.1", resolve); });
    writeFileSync(at("replies.json"), JSON.stringify({ "two files": "Seen both.", "bring the invoice": "On my way.", "hold-report": "Here it is.", "only words": "Read." }));
    writeFileSync(at("calls.json"), JSON.stringify({ "hold-": [{ name: "Bash", input: { command: "sleep" }, hold: true }] }));
    server = await startIdentityServer({
      NODE_OPTIONS: `--import=${new URL("./testing/simulated-messenger-hooks.mjs", import.meta.url).href}`, DMZ_TEST_SIMULATED_MESSENGER: folder,
      DMZ_FISH_AUDIO_API: `http://127.0.0.1:${(transcriber.address() as AddressInfo).port}`, DMZ_FISH_AUDIO_API_KEY: "fish-synthetic",
      FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_MARKER_REPLIES: at("replies.json"), FAKE_CLAUDE_TOOL_CALLS_FILE: at("calls.json"), FAKE_CLAUDE_RELEASE: at("release"),
    });
    server.ownerCookie();
    ana = server.cookieFor(["bots.create", "connectors.manage", "bots.manage", "bots.trust"]);
    bot = ((await server.answer("GET", "/api/bots", ana)).body.bots as Array<typeof bot & { defaultBot?: object }>).find((one) => one.defaultBot)!;
    person = server.database((db) => String(db.prepare("SELECT id FROM people WHERE email = 'person1@example.test'").get()!.id));
    await server.restart((dataDir) => server.database((db) => {
      const seal = readSeal(dataDir)!, messengers = createMessengers(db, createOrg(db).read);
      messengers.judgeWith({ bot: () => null, ownBotOf: () => bot.id, gaps: () => ({}) });
      const made = messengers.add(person, { kind: "simulated", name: "Office", place: { at: "company" }, default: { own: true } });
      messengers.changeLink(person, made.id, made.revision, messengers.linksOf(made.id)[0]!.id, { permissions: ["reply-direct", "media"] });
      channel = messengers.change(person, made.id, messengers.channel(made.id)!.revision, { on: true }).id;
      const row = randomUUID();
      db.prepare("INSERT INTO messenger_people (id, space, ref, person_id, sealed, how, created_by, created_at) VALUES (?, ?, ?, ?, ?, 'hand', ?, ?)")
        .run(row, "simulated", seal.refOf("simulated", "ana-phone"), person, sealSender(seal, "person", row, { id: "ana-phone" }), person, Date.now());
    }));
  }, 240_000);
  afterAll(async () => { await server?.stop(); transcriber?.close(); rmSync(folder, { recursive: true, force: true }); });

  it("come as attachments of the message, and count as read from outside", async () => {
    writes({ text: "two files", media: [{ kind: "image", mime: "image/png", name: "press.png", base64: PNG.toString("base64") }, { kind: "document", mime: "application/pdf", name: "note.pdf", base64: Buffer.from("%PDF-1").toString("base64") }] });
    await vi.waitFor(() => { expect(out().map(({ text }) => text), server.output().slice(-2_000)).toContain("Seen both."); }, WAIT);
    const text = (await theirs()).find((one) => one.includes("two files"))!;
    expect(text).toMatch(/<attached-image path="[^"]+\.png" name="press\.png" \/>\n\n<attached-file path="[^"]+\.pdf" name="note\.pdf" \/>$/);
    expect(paths(text).map((path) => readFileSync(path))).toEqual([PNG, Buffer.from("%PDF-1")]);
    expect(readFileSync(join(server.dumpPath, "..", "turn-taint.json"), "utf8")).toContain('"messenger"');
  }, 90_000);

  it("a recording is heard as it came, once, and answered by what was said", async () => {
    writes({ media: [{ kind: "voice", mime: "audio/ogg; codecs=opus", base64: oggBytes(1).toString("base64") }] });
    await vi.waitFor(() => { expect(out().at(-1)?.text, server.output().slice(-2_000)).toBe("On my way."); }, WAIT);
    expect((await theirs()).at(-1)).toMatch(/^bring the invoice\n\n<attached-file path="[^"]+\.ogg"[^\n]+\n\n\([^\n]+\)$/);
    expect(heard).toBe(1);
  }, 90_000);

  it("a document the bot attaches goes with its answer", async () => {
    writes({ text: "hold-report please" });
    let turn!: { cwd: string; mcpConfig: { mcpServers: { agents: { env: { DMZ_COMMS_TOKEN: string } } } } };
    const call = async (path: string, body: object) => (await fetch(`http://127.0.0.1:${server.port()}/api/internal/${path}`, {
      method: "POST", headers: { authorization: `Bearer ${turn.mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN}`, "content-type": "application/json" }, body: JSON.stringify(body),
    }));
    await vi.waitFor(async () => {
      expect((await theirs()).at(-1)).toContain("hold-report");
      turn = JSON.parse(readFileSync(server.dumpPath, "utf8")) as typeof turn;
      writeFileSync(join(turn.cwd, "report.pdf"), "%PDF-2");
      const answer = await call("attach-file", { path: join(turn.cwd, "report.pdf") });
      expect(answer.status, await answer.text()).toBe(200);
    }, WAIT);
    writeFileSync(at("release"), "");
    await vi.waitFor(() => { expect(out().some(({ files, kinds }) => files[0] === "report.pdf" && kinds[0] === "document"), JSON.stringify(out())).toBe(true); }, WAIT);
    expect(out().some(({ text }) => text === "Here it is.")).toBe(true);
    rmSync(at("release"));
  }, 90_000);

  it("without the permission are not fetched: the person is told, and only the words get a turn", async () => {
    await allow(["reply-direct"]);
    const before = out().length, had = (await theirs()).length, media = [{ kind: "document", mime: "application/pdf", name: "x.pdf", base64: "JVBERg==" }];
    writes({ media });
    await vi.waitFor(() => { expect(out()).toHaveLength(before + 1); }, WAIT);
    expect(out().at(-1)!.text).toMatch(/can't receive files/i);
    writes({ text: "only words", media });
    await vi.waitFor(() => { expect(out().at(-1)?.text).toBe("Read."); }, WAIT);
    const now = (await theirs()).slice(had);
    expect(now).toHaveLength(1);
    expect(now[0]).toMatch(/^only words\n\n\(.*x\.pdf/);
  }, 150_000);
});
