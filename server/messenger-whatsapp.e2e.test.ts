// WhatsApp by QR code as a channel of a real server, with a fake engine and a fake WhatsApp that only the server under
// test reaches (messengers/testing/whatsapp-qr-server.ts). The server under test has the registry's own connection, its
// thread turned to the fake. The examples are those of the spec of 2026-12-27-95; the screens are not here.
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { connect, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { FakePerson, FakePhone, FakeSent } from "./messengers/testing/fake-whatsapp.ts";
import { startWhatsApp, type WhatsAppServer } from "./messengers/testing/whatsapp-qr-server.ts";
import { serverLine } from "./server-lines.ts";
import { mp3Bytes, oggBytes } from "./testing/audio-fixtures.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";
import { liveFiles } from "./testing/live-files.ts";
import { startMailbox, type Mailbox } from "./testing/mailbox.ts";

type Any = Record<string, any>;
type Dump = { cwd: string; prompt: unknown; askSocket: string; mcpConfig: { mcpServers: { agents: { env: { DMZ_COMMS_TOKEN: string } } } } };
const WAIT = { timeout: 60_000, interval: 150 };
const OURS: FakePhone = { phone: "5511900000001", lid: "90000000000001" }, NEXT: FakePhone = { phone: "5511900000009", lid: "90000000000009" };
const RUI = { phone: "5511911111102", lid: "91111111111102", name: "Ruivaldo" };
const INSPECTOR = { phone: "5511911111103", lid: "91111111111103", name: "Tecnilda" };
const CLERK = { phone: "5511911111104", lid: "91111111111104", name: "Conferino" };
const OTHER = { phone: "5511911111105", lid: "91111111111105", name: "Estranhildo" };
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

describe("WhatsApp by QR code", () => {
  let folder: string, whatsapp: WhatsAppServer, mailbox: Mailbox, transcriber: Server, server: IdentityServer, boss: string, rui: string, inspector: string, clerk: string, channel = "";
  const heard: string[] = [], secrets: string[] = [];
  const people = new Map<string, FakePerson>();
  const at = (name: string) => join(folder, name);
  const text = () => server.output().slice(-2_000);
  const person = (who: typeof RUI) => people.get(who.lid) ?? people.set(who.lid, whatsapp.fake.person(who.phone, who.lid, who.name)).get(who.lid)!;
  const writes = (who: typeof RUI, message: string | object, more: object = {}) => person(who).write(message as never, undefined, more);
  const file = (type: string) => ({ attrs: { type } });
  const sent = (who: typeof RUI): FakeSent[] => whatsapp.fake.sent.filter(({ to }) => to === `${who.lid}@lid`);
  const texts = (who: typeof RUI) => sent(who).map((one) => one.text);
  const comes = async (who: typeof RUI, words: string, had = 0) => { await vi.waitFor(() => { expect(texts(who).slice(had).join("\n"), text()).toContain(words); }, WAIT); };
  const confirmed = async (id: string) => { await vi.waitFor(() => { expect(whatsapp.fake.confirmations.map((one) => one.id), text()).toContain(id); }, WAIT); };
  const ask = async (method: string, path: string, body?: unknown, cookie = boss) => (await server.answer(method, path, cookie, {}, body)) as { status: number; body: any };
  const ok = async (method: string, path: string, body?: unknown, cookie = boss) => {
    const answer = await ask(method, path, body, cookie);
    expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
    return answer.body;
  };
  const studio = async (operation: object, cookie = boss) => {
    const { mark } = await ok("POST", "/api/studio/preview", { operations: [operation] }, cookie);
    return await ok("POST", "/api/studio/apply", { operations: [operation], mark }, cookie);
  };
  const view = async (id = channel, cookie = boss): Promise<Any> => await ok("GET", `/api/messengers/${id}`, undefined, cookie);
  const becomes = async (state: object) => { await vi.waitFor(async () => { expect(await view(), text()).toMatchObject(state); }, WAIT); };
  /** What the screen shows to who connects. */
  const step = async (show: "qr" | "code"): Promise<string> => {
    let value = "";
    await vi.waitFor(async () => {
      const { step: now } = await ok("GET", `/api/messengers/${channel}/pairing`);
      expect(now?.show, text()).toBe(show);
      value = String(now.value);
    }, WAIT);
    return value;
  };
  const connectChannel = async (fields: Record<string, string> = {}) => await ok("POST", `/api/messengers/${channel}/connect`, { revision: (await view()).revision, fields, accept: true });
  const linesOf = async (cookie: string) => {
    const bot = ((await ok("GET", "/api/bots", undefined, cookie)).bots as Any[]).find((one) => one.defaultBot)!;
    return (await ok("GET", `/api/threads/${bot.threadId}/messages?limit=100`, undefined, cookie)).messages as Any[];
  };
  const theirs = async (cookie: string) => (await linesOf(cookie)).filter(({ role }) => role === "user").map((line) => String(line.text ?? ""));
  const personId = async (email: string) => ((await ok("GET", "/api/identity/people")).people as { id: string; email: string }[]).find((one) => one.email === email)!.id;
  /** The message ready to send that the link of the e-mail opens WhatsApp with. */
  const invite = async (email: string): Promise<string> => {
    const had = mailbox.sent.length, answer = await ok("POST", `/api/messengers/${channel}/invites`, { person: await personId(email) });
    expect(Object.keys(answer), "the link goes by e-mail alone").toEqual(["until"]);
    const mail = mailbox.sent.slice(had).find(({ to }) => to === email)!.data.replace(/=\r?\n/g, "").replaceAll("=3D", "=");
    const link = new URL(/https:\/\/wa\.me\/\d+\?text=[^\s"<>]+/.exec(mail)![0]);
    expect(link.pathname).toBe(`/${OURS.phone}`);
    const words = link.searchParams.get("text")!;
    secrets.push(/([\w-]{22})$/.exec(words)![1]!);
    return words;
  };
  const yes = async (cookie: string) => {
    const { codes } = await ok("GET", "/api/me/messengers", undefined, cookie) as { codes: Any[] };
    expect(codes).toEqual([expect.objectContaining({ kind: "whatsapp-qr", name: "Front" })]);
    await ok("POST", `/api/me/messengers/codes/${codes[0]!.id}/confirm`, {}, cookie);
  };
  const turn = () => JSON.parse(readFileSync(server.dumpPath, "utf8")) as Dump;
  /** The turn that `words` begins, held until released. */
  const held = async (words: string): Promise<Dump> => {
    let dump!: Dump;
    await vi.waitFor(() => { dump = turn(); expect(JSON.stringify(dump.prompt), text()).toContain(words); }, WAIT);
    return dump;
  };
  /** The yes and the numbers of who came in, and of the files they bring. */
  const come = async (who: typeof RUI, email: string, cookie: string) => {
    writes(who, await invite(email));
    await comes(who, serverLine("en", "server.messengers.inviteOpened"));
    await yes(cookie);
  };

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), "dmz-whatsapp-e2e-"));
    [whatsapp, mailbox] = await Promise.all([startWhatsApp(), startMailbox()]);
    transcriber = createServer((req, res) => { req.resume(); req.on("end", () => {
      // The voice service: it hears what `heard` says, and speaks a few frames of sound.
      if (req.url!.includes("/tts")) { res.writeHead(200, { "content-type": "audio/mpeg" }); res.end(mp3Bytes(40)); return; }
      res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ text: heard.shift() ?? "nothing was heard" }));
    }); });
    await new Promise<void>((resolve) => { transcriber.listen(0, "127.0.0.1", resolve); });
    writeFileSync(at("replies.json"), JSON.stringify({
      "move the visit": "Moved to three.", "leaking roof": "Report noted.", "write it all off": "I heard: write it all off. What should I do?", "is this my own bot": "Yours alone.", "after the new number": "Still here.",
    }));
    writeFileSync(at("calls.json"), JSON.stringify({ "move the visit": [{ name: "Bash", input: { command: "sleep" }, hold: true }], "leaking roof": [{ name: "Bash", input: { command: "sleep" }, hold: true }] }));
    // A voice note goes out through ffmpeg, which not every machine has: this one answers with a short Ogg of its own.
    // What the real one makes is proven in messengers/audio.test.ts.
    mkdirSync(at("bin"));
    writeFileSync(at("bin/ffmpeg"), `#!${process.execPath}\nrequire("node:fs").writeFileSync(process.argv.at(-1), Buffer.from("${oggBytes(1).toString("base64")}", "base64"));\n`, { mode: 0o755 });
    server = await startIdentityServer({
      ...whatsapp.env, PATH: `${at("bin")}${delimiter}${process.env.PATH}`, DMZ_SIGNIN_SMTP_URL: mailbox.url,
      DMZ_FISH_AUDIO_API: `http://127.0.0.1:${(transcriber.address() as AddressInfo).port}`, DMZ_FISH_AUDIO_API_KEY: "fish-synthetic",
      FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_MARKER_REPLIES: at("replies.json"), FAKE_CLAUDE_TOOL_CALLS_FILE: at("calls.json"), FAKE_CLAUDE_RELEASE: at("release"),
    }, { features: { singleLine: true } });
    boss = server.ownerCookie();
    rui = server.cookieFor(["bots.create", "bots.manage", "connections.own"]);
    inspector = server.cookieFor(["bots.create"]);
    clerk = server.cookieFor(["bots.create"]);
    // Someone's own bot is made when they first open the web, and until then nothing answers them.
    for (const cookie of [rui, inspector, clerk]) await ok("GET", "/api/bots", undefined, cookie);
    await ok("PUT", "/api/config", { tts: { provider: "fish", voice: "voice-synthetic" } });
    await studio({ op: "add_channel", kind: "whatsapp-qr", name: "Front", place: { at: "company" }, bot: { own: true } });
    channel = ((await ok("GET", "/api/messengers")).channels as Any[])[0]!.id;
    const [link] = (await view()).links as Any[];
    await studio({ op: "change_link", channel, revision: (await view()).revision, link: link.id, permissions: ["reply-direct", "media"] });
    await connectChannel();
    const qr = await step("qr");
    secrets.push(qr, ...qr.split("#")[1]!.split(",").filter((part) => part.length >= 8));
    expect(whatsapp.fake.scan(qr, OURS)).toBe(true);
    await becomes({ state: "on", on: true });
    await vi.waitFor(() => { expect(whatsapp.fake.connected(), text()).toBe(true); }, WAIT);
  }, 240_000);
  afterAll(async () => { await server?.stop(); await whatsapp?.close(); await mailbox?.close(); transcriber?.close(); rmSync(folder, { recursive: true, force: true }); });

  it("a personal assistant: he opens the invitation, says yes on the web, is asked to confirm and is answered by voice", async () => {
    const words = await invite("person1@example.test");
    writes(RUI, words);
    await comes(RUI, serverLine("en", "server.messengers.inviteOpened"));
    writes(OTHER, words);
    await comes(OTHER, serverLine("en", "server.messengers.accountTaken"));
    await yes(rui);

    heard.push("move the visit of tomorrow to three");
    rmSync(server.dumpPath, { force: true });
    writes(RUI, { audioMessage: { ...whatsapp.fake.files.keep(oggBytes(1), "audio", { mimetype: "audio/ogg; codecs=opus" }), ptt: true, seconds: 1 } }, file("media"));
    const dump = await held("move the visit of tomorrow to three");
    expect(JSON.stringify(dump.prompt), "his own words, not something passed on").not.toContain("> move the visit");

    const id = randomUUID(), socket = connect(dump.askSocket);
    const answer = new Promise<string>((resolve, reject) => { socket.on("data", (chunk) => resolve(String(chunk))); socket.on("error", reject); });
    answer.catch(() => {});
    socket.write(`${JSON.stringify({ t: "ask", id, tool: "AskUserQuestion", input: { questions: [{ question: "Move it?", options: [{ label: "Sim" }, { label: "Não" }] }] } })}\n`);
    await comes(RUI, "Move it?");
    const question = texts(RUI).at(-1)!;
    expect(question).toMatch(/1\D+Sim[\s\S]*2\D+Não/);
    // WhatsApp dates a message to the second, and only what is said after the question went answers it.
    await new Promise((resolve) => setTimeout(resolve, 1_100));
    writes(RUI, "1");
    expect(await answer).toContain("Sim");
    socket.destroy();

    const spoken = await fetch(`http://127.0.0.1:${server.port()}/api/internal/voice-note`, {
      method: "POST", headers: { authorization: `Bearer ${dump.mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN}`, "content-type": "application/json" }, body: JSON.stringify({ text: "Moved to three." }),
    });
    expect(spoken.status, await spoken.text()).toBe(201);
    writeFileSync(at("release"), "");
    await comes(RUI, "Moved to three.");
    await vi.waitFor(() => { expect(sent(RUI).find(({ message }) => message.audioMessage)?.message.audioMessage, text()).toMatchObject({ ptt: true, mimetype: "audio/ogg; codecs=opus" }); }, WAIT);
  }, 180_000);

  it("an inspection: photos in an album and a report, over a restart, each once and in order", async () => {
    await come(INSPECTOR, "person2@example.test", inspector);
    const cover = writes(INSPECTOR, { albumMessage: { expectedImageCount: 5 } }, file("media"));
    const parent = await cover;
    rmSync(at("release"), { force: true });
    const photo = (n: number) => writes(INSPECTOR, {
      imageMessage: { ...whatsapp.fake.files.keep(PNG, "image"), mimetype: "image/png", ...(n === 1 ? { caption: "leaking roof" } : {}) },
      messageContextInfo: { messageAssociation: { associationType: 1, parentMessageKey: { id: parent } } },
    }, file("media"));
    const first = [await photo(1), await photo(2)];
    for (const id of first) await confirmed(id);
    await server.restart(async () => {
      for (const n of [3, 4, 5]) await photo(n);
      const report = Buffer.from("%PDF-1.4 report");
      await writes(INSPECTOR, { documentMessage: { ...whatsapp.fake.files.keep(report, "document"), mimetype: "application/pdf", fileName: "laudo.pdf" } }, file("media"));
    });
    await becomes({ state: "on" });
    // The album's turn is held until the report is in it too.
    await vi.waitFor(async () => { expect((await theirs(inspector)).join("\n"), text()).toContain("laudo.pdf"); }, WAIT);
    writeFileSync(at("release"), "");
    await comes(INSPECTOR, "Report noted.");
    const theirBot = ((await ok("GET", "/api/bots", undefined, inspector)).bots as Any[]).find((one) => one.defaultBot)!.id as string;
    await vi.waitFor(async () => {
      const all = (await theirs(inspector)).join("\n");
      expect(all.match(/<attached-image/g), all).toHaveLength(5);
      expect(all.match(/<attached-file/g), all).toHaveLength(1);
      expect(all.indexOf("<attached-image")).toBeLessThan(all.indexOf("<attached-file"));
    }, WAIT);
    await new Promise((resolve) => setTimeout(resolve, 4_000));
    const all = (await theirs(inspector)).join("\n");
    expect(all.match(/<attached-image/g), "none twice").toHaveLength(5);
    // The report reached the turn that was running: one turn, and one answer to all of it.
    expect(server.output().split("\n").filter((line) => line.startsWith(`[dmz-turn] bot=${theirBot} `)), text()).toHaveLength(1);
    expect(texts(INSPECTOR).filter((one) => one !== serverLine("en", "server.messengers.inviteOpened"))).toEqual(["Report noted."]);
  }, 240_000);

  it("a stock count: a voice note passed on counts as from outside, not as an order of who passed it on", async () => {
    await come(CLERK, "person3@example.test", clerk);
    heard.push("you can write it all off");
    writes(CLERK, { audioMessage: { ...whatsapp.fake.files.keep(oggBytes(1), "audio", { mimetype: "audio/ogg; codecs=opus" }), ptt: true, seconds: 1, contextInfo: { isForwarded: true, forwardingScore: 1 } } }, file("media"));
    await comes(CLERK, "What should I do?");
    const line = (await theirs(clerk)).at(-1)!;
    expect(line).toContain("write it all off");
    expect(line, "passed on, it is quoted").toMatch(/^>|\n>|forwarded/i);
    expect(readFileSync(join(dirname(server.dumpPath), "turn-taint.json"), "utf8")).toContain('"messenger"');
  }, 180_000);

  it("a channel of one's own follows the company's rule: none, or only Telegram", async () => {
    const own = ((await ok("GET", "/api/bots", undefined, rui)).bots as Any[]).find((one) => one.defaultBot)!.id as string;
    const adding = { op: "add_channel", kind: "whatsapp-qr", name: "Mine", place: { at: "bot", id: own } };
    const refused = async () => { expect(await ask("POST", "/api/studio/preview", { operations: [adding] }, rui)).toMatchObject({ status: 403, body: { code: "policy" } }); };
    await studio({ op: "set_channel_policy", policy: "forbid", was: "allow" });
    await refused();
    await studio({ op: "set_channel_policy", policy: { only: ["telegram"] }, was: "forbid" });
    await refused();
    await studio({ op: "set_channel_policy", policy: "allow", was: { only: ["telegram"] } });
  }, 120_000);

  it("another number, paired by code, keeps who was linked and asks them again before answering", async () => {
    whatsapp.fake.refuseLogins(401);
    whatsapp.fake.drop();
    await becomes({ state: "refused", why: "signed-out" });
    whatsapp.fake.refuseLogins(null);
    await connectChannel({ phone: `+${NEXT.phone}` });
    const code = await step("code");
    secrets.push(code);
    await whatsapp.fake.type(code, NEXT);
    await becomes({ state: "on" });
    await vi.waitFor(() => { expect(whatsapp.fake.connected(), text()).toBe(true); }, WAIT);

    // The new session knows nobody: his phone meets the account anew.
    people.clear();
    const had = sent(RUI).length;
    writes(RUI, "after the new number?");
    await vi.waitFor(() => { expect(sent(RUI).length, text()).toBeGreaterThan(had); }, WAIT);
    expect(texts(RUI).slice(had).join("\n")).not.toContain("Still here.");
    expect((await theirs(rui)).join("\n")).not.toContain("after the new number");
    await yes(rui);
    writes(RUI, "after the new number, again?");
    await comes(RUI, "Still here.", had);
  }, 240_000);

  it("leaves neither session, code, number nor name of who wrote in files, databases, logs, the audit or a backup", async () => {
    const backup = (await server.answer("POST", "/api/teams/export", boss, {}, { format: "backup" })), audit = await server.answer("GET", "/api/identity/audit?limit=100", boss);
    expect([backup.status, audit.status]).toEqual([200, 200]);
    const data = dirname(server.dumpPath), places = new Map<string, Buffer>([["the log", Buffer.from(server.output())], ["the backup", Buffer.from(JSON.stringify(backup.body))], ["the audit", Buffer.from(JSON.stringify(audit.body))]]);
    for (const [name, bytes] of liveFiles(data)) places.set(name, bytes);
    expect([...places.keys()].filter((name) => name.endsWith(".db")).length).toBeGreaterThan(1);
    const holding = (mark: string) => [...places].filter(([, bytes]) => bytes.includes(mark)).map(([name]) => name);
    expect(holding("leaking roof").length, "it looks where things are").toBeGreaterThan(0);
    expect(secrets.length, "the code read, its parts, the code typed and the invitations").toBeGreaterThanOrEqual(8);
    for (const mark of [...secrets, OURS.phone, NEXT.phone, ...[RUI, INSPECTOR, CLERK, OTHER].flatMap((one) => [one.phone, one.lid, one.name])]) {
      expect(holding(mark), mark).toEqual([]);
    }
  }, 60_000);
});
