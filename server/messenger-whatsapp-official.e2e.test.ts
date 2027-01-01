// The official WhatsApp mode on a real server with a fake engine and a fake of the service that only the server under test
// reaches (messengers/testing/whatsapp-official-server.ts). The connection is in no server's registry yet (registry.ts).
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect } from "node:net";
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { Mandate } from "../shared/mandate.ts";
import { readSeal } from "./messengers/seal.ts";
import { sealSender } from "./messengers/sender.ts";
import { serverLine } from "./server-lines.ts";
import { startWhatsAppOfficial, type WhatsAppOfficialServer } from "./messengers/testing/whatsapp-official-server.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";
import { liveFiles } from "./testing/live-files.ts";

const WAIT = { timeout: 90_000, interval: 150 };
const TOKEN = `EAA${randomBytes(20).toString("hex")}`, KEY = randomBytes(16).toString("hex"), PIN = "212834";
const LIA = "BR.222", MAY = "BR.333", NOA = "BR.444", EVA = "BR.555", DAY = 24 * 60 * 60_000;
const NUMBER = "106540352242922", ACCOUNT = "102290129340398", ANA = "BR.111", PHONE = "5511955550101", SAID = "plum price? ANA-SECRET";
const MANDATE: Mandate = { classes: ["write"], native: "refused", outside: "wait" };

/** Someone outside is written to in the day alone (starts.ts): for the server under test it is always about noon. */
const AT_NOON = (() => { const east = 12 - new Date().getUTCHours(); return `Etc/GMT${east > 0 ? "-" : "+"}${Math.abs(east)}`; })();

describe("WhatsApp by the official API", () => {
  let folder: string, whatsapp: WhatsAppOfficialServer, server: IdentityServer, owner: string, channel = "", code = "";
  const at = (name: string) => join(folder, name);
  const text = () => server.output().slice(-2_000);
  const ok = async (method: string, path: string, body?: unknown) => {
    const answer = (await server.answer(method, path, owner, {}, body)) as { status: number; body: any };
    expect(answer.status, `${method} ${path}: ${JSON.stringify(answer.body)}`).toBeLessThan(300);
    return answer.body;
  };
  const studio = async (operation: object) => {
    const { mark } = await ok("POST", "/api/studio/preview", { operations: [operation] });
    return await ok("POST", "/api/studio/apply", { operations: [operation], mark });
  };
  const revision = async () => (await ok("GET", `/api/messengers/${channel}`)).revision as number;
  /** What the service does to reach this server: the public name of the address is the receiver beside it. */
  const reach = async (address: string, call: { method: string; header(name: string): string | undefined; query: URLSearchParams; body: Buffer }) => {
    const signature = call.header("x-hub-signature-256"), query = call.query.toString();
    const answer = await fetch(`http://127.0.0.1:${server.port() + 1}${new URL(address).pathname}${query ? `?${query}` : ""}`, { method: call.method, headers: signature ? { "x-hub-signature-256": signature } : {}, ...(call.method === "POST" ? { body: call.body } : {}) });
    return { status: answer.status, text: await answer.text() };
  };
  const PEOPLE = { [ANA]: ["Ana", PHONE], [LIA]: ["Lia", "5511955550102"], [MAY]: ["May", "5511955550103"], [NOA]: ["Noa", "5511955550104"], [EVA]: ["Eva", "5511955550105"] } as const;
  type Who = keyof typeof PEOPLE;
  const comes = (messages: object[], who: Who = ANA) => whatsapp.fake.call(whatsapp.fake.valueOf({ contacts: [{ profile: { name: PEOPLE[who][0] }, user_id: who }], messages }, NUMBER));
  const from = (who: Who, id: string, ago: number, more: object) => ({ from: PEOPLE[who][1], from_user_id: who, id, timestamp: String(Math.floor((Date.now() - ago) / 1000)), ...more });
  const wrote = (id: string, body: string, who: Who = ANA, ago = 0) => from(who, id, ago, { type: "text", text: { body } });
  const brings = async (call: ReturnType<typeof comes>) => { expect((await reach(`https://bots.example.com/hooks/mg_${channel}`, call)).status, text()).toBe(200); };
  /** As the service tries again what a server not yet up did not take. */
  const again = async (call: ReturnType<typeof comes>) => { await vi.waitFor(async () => { await brings(call); }, WAIT); };
  const sent = (to: Who) => whatsapp.fake.taken.filter((one) => one.to === to).map((one) => one.text);
  const taken = () => whatsapp.fake.taken.map((one) => one.text);
  type Line = { card?: { requestId: string; subtitle: string; options: string[]; startRequest?: object } };
  type Dump = { askSocket: string; mcpConfig: { mcpServers: { agents: { env: Record<string, string> } } } };
  let sales = { id: "", threadId: "" };
  const dump = () => JSON.parse(readFileSync(server.dumpPath, "utf8")) as Dump;
  const hold = () => { rmSync(at("release"), { force: true }); rmSync(server.dumpPath, { force: true }); };
  /** Waits for the turn these words began, which is held until `letGo`. */
  const turnOf = async (words: string) => { await vi.waitFor(() => { expect(readFileSync(server.dumpPath, "utf8"), text()).toContain(words); }, WAIT); };
  const letGo = async () => { writeFileSync(at("release"), ""); await vi.waitFor(async () => { expect((await ok("GET", "/api/bots")).bots.find(({ id }: { id: string }) => id === sales.id).busy).toBeFalsy(); }, WAIT); };
  const tool = async (path: string, body: object) => {
    const answer = await fetch(`http://127.0.0.1:${server.port()}/api/internal/${path}`, { method: "POST", headers: { authorization: `Bearer ${dump().mcpConfig.mcpServers.agents.env.DMZ_COMMS_TOKEN}`, "content-type": "application/json" }, body: JSON.stringify(body) });
    return { status: answer.status, body: await answer.json() as { text?: string; error?: string } };
  };
  /** Asks as the turn that runs now would. */
  const asks = (input: object) => {
    const socket = connect(dump().askSocket);
    const answer = new Promise<Record<string, unknown>>((resolve, reject) => {
      let had = "";
      socket.on("data", (chunk) => { had += String(chunk); if (had.includes("\n")) { socket.destroy(); resolve(JSON.parse(had.split("\n")[0]!)); } });
      socket.on("error", reject);
    });
    answer.catch(() => {});
    socket.write(`${JSON.stringify({ t: "ask", id: randomUUID(), tool: "AskUserQuestion", input })}\n`);
    return answer;
  };

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), "dmz-whatsapp-e2e-"));
    whatsapp = await startWhatsAppOfficial({ token: TOKEN, appSecret: KEY });
    whatsapp.fake.account(ACCOUNT);
    whatsapp.fake.number(NUMBER, { account: ACCOUNT, pin: PIN });
    writeFileSync(at("replies.json"), JSON.stringify({ "plum price": "Plums are ten.", "kiwi price": "Kiwis are two.", "my papers": "Got both.", "old question": "Here is the answer.", "be in the afternoon": "Afternoon works.", "lemon price": "Lemons are one.", "introduce yourself in a few words": "Stock here, hello." }));
    writeFileSync(at("calls.json"), JSON.stringify({ "hold-": [{ name: "Bash", input: { command: "sleep" }, hold: true }] }));
    server = await startIdentityServer({ ...whatsapp.env, TZ: AT_NOON, DMZ_WEBHOOK_PUBLIC_URL: "https://bots.example.com", FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_MARKER_REPLIES: at("replies.json"), FAKE_CLAUDE_TOOL_CALLS_FILE: at("calls.json"), FAKE_CLAUDE_RELEASE: at("release"), DMZ_TEST_DIE_ON_RECEIVE: at("die") }, { features: { singleLine: true } });
    owner = server.ownerCookie();
    whatsapp.fake.serve(reach);
  }, 240_000);
  afterAll(async () => { await server?.stop(); await whatsapp?.close(); rmSync(folder, { recursive: true, force: true }); });

  it("connects a number, which is pointed here, with the address and the code to who administers it", async () => {
    const bot = sales = (await ok("POST", "/api/bots", { name: "sales", visibility: "everyone" })).bot;
    await studio({ op: "add_channel", kind: "whatsapp-official", name: "Office", place: { at: "company" }, bot: { bot: bot.id } });
    const [made] = (await ok("GET", "/api/messengers")).channels as Array<{ id: string; links: { id: string }[] }>;
    channel = made!.id;
    await studio({ op: "change_link", channel, revision: await revision(), link: made!.links[0]!.id, permissions: ["reply-direct", "media", "write-contact", "start-user"], strangers: true, mandate: MANDATE });
    const address = await ok("GET", `/api/messengers/${channel}/call-address`) as { url: string; token: string };
    expect(address.url).toBe(`https://bots.example.com/hooks/mg_${channel}`);
    code = address.token;
    await ok("POST", `/api/messengers/${channel}/connect`, { revision: await revision(), fields: { phoneNumberId: NUMBER, accountId: ACCOUNT, token: TOKEN, appSecret: KEY, pin: PIN } });
    await vi.waitFor(async () => { expect((await ok("GET", `/api/messengers/${channel}`)).state, text()).toBe("on"); }, WAIT);
    expect(whatsapp.fake.numberOf(NUMBER).address).toBe(address.url);
  }, 240_000);

  it("answers who writes, once, whatever the service repeats, and takes nothing that is not signed", async () => {
    const call = comes([wrote("wamid.1", SAID)]);
    whatsapp.fake.wrote(ANA);
    const forged = await reach(`https://bots.example.com/hooks/mg_${channel}`, { ...call, header: () => `sha256=${"0".repeat(64)}` });
    expect(forged.status).toBe(401);
    expect((await reach(`https://bots.example.com/hooks/mg_${channel}`, call)).status).toBe(200);
    await vi.waitFor(() => { expect(taken(), text()).toEqual([expect.stringContaining("Plums are ten.")]); }, WAIT);
    expect((await reach(`https://bots.example.com/hooks/mg_${channel}`, call)).status).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    expect(taken()).toHaveLength(1);
    whatsapp.fake.check();
  }, 240_000);

  it("takes what came while it was restarting once the service tries again, in one turn and in order", async () => {
    whatsapp.fake.offer("9101", 2_000);
    whatsapp.fake.offer("9102", 400);
    const call = comes([
      from(ANA, "wamid.doc", 0, { type: "document", document: { id: "9101", mime_type: "application/pdf", filename: "rg.pdf", caption: "my papers" } }),
      from(ANA, "wamid.voice", 0, { type: "audio", audio: { id: "9102", mime_type: "audio/ogg", voice: true } }),
    ]);
    const before = sent(ANA).length, restarted = server.restart();
    // A call the server that is going down still takes is news that came live, and each one is a turn of its own.
    await vi.waitFor(async () => { await expect(fetch(`http://127.0.0.1:${server.port() + 1}/`)).rejects.toThrow(); }, { timeout: 60_000, interval: 5 });
    await vi.waitFor(async () => { await brings(call); }, WAIT);
    await restarted;
    await again(call);
    await vi.waitFor(() => { expect(sent(ANA).slice(before), text()).toEqual([expect.stringContaining("Got both.")]); }, WAIT);
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    expect(sent(ANA)).toHaveLength(before + 1);
    const turn = readFileSync(server.dumpPath, "utf8");
    expect(turn).toContain("rg.pdf");
    expect(turn.indexOf("my papers")).toBeLessThan(turn.lastIndexOf("audio"));
    whatsapp.fake.check();
  }, 240_000);

  it("sends once more, and only once, an answer it died without hearing was taken", async () => {
    const before = sent(ANA).length, died = whatsapp.diesOnSending("Kiwis are two.");
    whatsapp.fake.wrote(ANA);
    await again(comes([wrote("wamid.kiwi", "kiwi price?")]));
    await died;
    await server.restart();
    // Silence is worse to who waits for an answer than a second copy (outbox.ts), and the service takes no id twice.
    const twice = [expect.stringContaining("Kiwis are two."), expect.stringContaining("Kiwis are two.")];
    await vi.waitFor(() => { expect(sent(ANA).slice(before), text()).toEqual(twice); }, WAIT);
    await server.restart();
    await new Promise((resolve) => setTimeout(resolve, 8_000));
    expect(sent(ANA).slice(before)).toEqual(twice);
    whatsapp.fake.check();
  }, 240_000);

  it("holds an answer past the window, says only that something waits, and gives it once they write", async () => {
    whatsapp.fake.template({ name: "waiting", language: "en", status: "APPROVED", category: "UTILITY", components: [{ type: "BODY", text: "Something waits for you. Answer to see it." }] });
    const [listed] = await vi.waitFor(async () => {
      const { templates } = await ok("GET", `/api/messengers/${channel}/templates`);
      expect(templates, text()).toHaveLength(1);
      return templates as Array<{ mark: string; category: string }>;
    }, WAIT);
    await studio({ op: "set_channel_templates", channel, revision: await revision(), templates: [{ name: "waiting", language: "en", mark: listed!.mark, category: listed!.category, reminder: true }] });
    await brings(comes([wrote("wamid.old", "old question", LIA, 2 * DAY)], LIA));
    await vi.waitFor(() => { expect(sent(LIA), text()).toEqual(["Something waits for you. Answer to see it."]); }, WAIT);
    whatsapp.fake.wrote(LIA);
    await brings(comes([wrote("wamid.ok", "ok", LIA)], LIA));
    await vi.waitFor(() => { expect(sent(LIA)[1], text()).toContain("Here is the answer."); }, WAIT);
    whatsapp.fake.check();
  }, 240_000);

  it("writes first by a template with two fields, on the yes, and goes on in free words once they answer", async () => {
    const VISIT = "Your visit is on {{day}} at {{time}}. To get no more, reply STOP.";
    whatsapp.fake.template({ name: "visit", language: "en", status: "APPROVED", category: "UTILITY", parameter_format: "NAMED", components: [{ type: "BODY", text: VISIT }] });
    const listed = await vi.waitFor(async () => {
      const { templates } = await ok("GET", `/api/messengers/${channel}/templates`);
      expect(templates, text()).toHaveLength(2);
      return templates as Array<{ name: string; mark: string; category: string }>;
    }, WAIT);
    await studio({ op: "set_channel_templates", channel, revision: await revision(), templates: listed.map(({ name, mark, category }) => ({ name, language: "en", mark, category, reminder: name === "waiting" })) });
    await vi.waitFor(() => { expect(sent(LIA), "what was said before is all out").toHaveLength(3); }, WAIT);
    const before = sent(LIA).length;
    hold();
    await ok("POST", `/api/bots/${sales.id}/messages`, { text: "hold-visit tell Lia about the visit", threadId: sales.threadId, sendId: randomUUID() });
    await turnOf("about the visit");
    expect(await tool("write-first", { to: "Lia", matter: "The visit", template: { name: "visit", fields: { day: "12/01", time: "9h" } } })).toMatchObject({ status: 200 });
    await letGo();
    const card = ((await ok("GET", `/api/threads/${sales.threadId}/messages?limit=100`)).messages as Line[]).find(({ card }) => card?.startRequest)!.card!;
    const words = "Your visit is on 12/01 at 9h. To get no more, reply STOP.";
    expect(card.subtitle).toContain(words);
    expect(sent(LIA)).toHaveLength(before);
    await ok("POST", `/api/threads/${sales.threadId}/respond`, { requestId: card.requestId, behavior: "answer", message: serverLine("en", "server.messengers.orderAgreed") });
    await vi.waitFor(() => { expect(sent(LIA).slice(before), text()).toEqual([words]); }, WAIT);
    expect(whatsapp.fake.taken.at(-1)!.body.type).toBe("template");
    whatsapp.fake.wrote(LIA);
    await brings(comes([wrote("wamid.noon", "can it be in the afternoon?", LIA)], LIA));
    await vi.waitFor(() => { expect(sent(LIA)[before + 1], text()).toContain("Afternoon works."); }, WAIT);
    whatsapp.fake.check();
  }, 240_000);

  it("takes an order by phone to who never wrote, where the channel registers by phone and finds nobody", async () => {
    const phone = "+5511955550199";
    hold();
    await ok("POST", `/api/bots/${sales.id}/messages`, { text: `hold-number tell Rui at ${phone} about the new time`, threadId: sales.threadId, sendId: randomUUID() });
    await turnOf("about the new time");
    expect(await tool("write-first", { to: `Rui ${phone}`, matter: "The new time", template: { name: "visit", fields: { day: "13/01", time: "10h" } } })).toMatchObject({ status: 200 });
    await letGo();
    const card = ((await ok("GET", `/api/threads/${sales.threadId}/messages?limit=100`)).messages as Line[]).findLast(({ card }) => card?.startRequest)!.card!;
    expect(card.subtitle).toContain(phone);
    await ok("POST", `/api/threads/${sales.threadId}/respond`, { requestId: card.requestId, behavior: "answer", message: serverLine("en", "server.messengers.orderDoNot") });
  }, 240_000);

  it("keeps a question past the window, and gives it with its three buttons once they write", async () => {
    const id = (await ok("GET", "/api/identity/me")).person.id as string;
    await server.restart((dataDir) => server.database((db) => {
      const seal = readSeal(dataDir)!, row = randomUUID(), space = `whatsapp-official/${ACCOUNT}`;
      db.prepare("INSERT INTO messenger_people (id, space, ref, person_id, sealed, how, created_by, created_at) VALUES (?, ?, ?, ?, ?, 'hand', ?, ?)").run(row, space, seal.refOf(space, MAY), id, sealSender(seal, "person", row, { id: MAY }), id, Date.now());
    }));
    hold();
    await again(comes([wrote("wamid.close", "hold-close the month", MAY, 3 * DAY)], MAY));
    await turnOf("close the month");
    const answer = asks({ questions: [{ question: "Close the report?", options: [{ label: "Yes" }, { label: "No" }, { label: "Later" }] }] });
    await vi.waitFor(() => { expect(sent(MAY), text()).toEqual(["Something waits for you. Answer to see it."]); }, WAIT);
    whatsapp.fake.wrote(MAY);
    await brings(comes([wrote("wamid.okay", "ok", MAY)], MAY));
    await vi.waitFor(() => { expect(sent(MAY)[1], text()).toContain("Close the report?"); }, WAIT);
    const asked = whatsapp.fake.taken.filter((one) => one.to === MAY)[1]!.body;
    expect(asked.interactive.action.buttons.map((one: { reply: { title: string } }) => one.reply.title)).toEqual(["Yes", "No", "Later"]);
    await brings(comes([wrote("wamid.later", "3", MAY)], MAY));
    expect(JSON.stringify(await answer)).toContain("Later");
    await letGo();
    whatsapp.fake.check();
  }, 240_000);

  it("loses nothing and doubles nothing when it dies between reading what came and writing it down", async () => {
    writeFileSync(at("die"), "lemon price");
    whatsapp.fake.wrote(NOA);
    const call = comes([wrote("wamid.lemon", "lemon price?", NOA)], NOA);
    await expect(brings(call)).rejects.toThrow();
    expect(sent(NOA)).toEqual([]);
    await server.restart();
    await again(call);
    await brings(call);
    await vi.waitFor(() => { expect(sent(NOA), text()).toEqual([expect.stringContaining("Lemons are one.")]); }, WAIT);
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    expect(sent(NOA)).toHaveLength(1);
    expect(existsSync(at("die")), "it did die where it was to").toBe(false);
    whatsapp.fake.check();
  }, 240_000);

  it("hands a conversation over to another bot of the channel, which answers on the same number", async () => {
    const stock = (await ok("POST", "/api/bots", { name: "stock", visibility: "everyone" })).bot;
    await studio({ op: "link_bot", channel, revision: await revision(), to: { bot: stock.id }, permissions: ["reply-direct"], strangers: true, mandate: MANDATE });
    hold();
    whatsapp.fake.wrote(EVA);
    await brings(comes([wrote("wamid.eva", "hold-pass do you have plums?", EVA)], EVA));
    await turnOf("do you have plums?");
    const passed = await tool("messenger", { action: "transfer", to: "stock" });
    expect(passed, passed.body.error).toMatchObject({ status: 200 });
    writeFileSync(at("release"), "");
    await vi.waitFor(() => { expect(sent(EVA).at(-1), text()).toContain("Stock here, hello."); }, WAIT);
    whatsapp.fake.check();
  }, 240_000);

  it("takes no channel of this kind as a person's own where the rule of the company forbids it", async () => {
    const was = (await ok("GET", "/api/messengers")).policy;
    await studio({ op: "set_channel_policy", policy: "forbid", was });
    const own = ((await ok("GET", "/api/bots")).bots as Array<{ id: string; defaultBot?: object }>).find((one) => one.defaultBot)!;
    const refused = await server.answer("POST", "/api/studio/preview", owner, {}, { operations: [{ op: "add_channel", kind: "whatsapp-official", name: "Mine", place: { at: "bot", id: own.id } }] });
    expect(refused).toMatchObject({ status: expect.any(Number), body: { error: serverLine("en", "server.messengers.refused.policy") } });
    await studio({ op: "set_channel_policy", policy: was, was: "forbid" });
  }, 120_000);

  it("keeps the token, the key, the PIN, the code and the phone out of the log and of what is on disk", async () => {
    const backup = await server.answer("POST", "/api/teams/export", owner, {}, { format: "backup" }), audit = await server.answer("GET", "/api/identity/audit?limit=100", owner);
    expect([backup.status, audit.status]).toEqual([200, 200]);
    const log = server.output() + JSON.stringify(backup.body) + JSON.stringify(audit.body), found: string[] = [];
    let read = false;
    await server.restart((dataDir) => {
      // The search does find what is kept in the clear.
      for (const [, bytes] of liveFiles(dataDir)) read ||= bytes.includes(ACCOUNT);
      for (const [name, bytes] of liveFiles(dataDir)) for (const [what, secret] of Object.entries({ TOKEN, KEY, PIN: `"${PIN}"`, code, PHONE })) if (bytes.includes(secret)) found.push(`${what} in ${name}`);
    });
    expect([read, found]).toEqual([true, []]);
    for (const secret of [TOKEN, KEY, code, PHONE, "ANA-SECRET"]) expect(log).not.toContain(secret);
  }, 240_000);

  it("takes the address off the service when the channel is removed", async () => {
    await vi.waitFor(async () => { expect((await ok("GET", `/api/messengers/${channel}`)).state, text()).toBe("on"); }, WAIT);
    expect(whatsapp.fake.numberOf(NUMBER).address).toContain(`/hooks/mg_${channel}`);
    await studio({ op: "remove_channel", channel, revision: await revision() });
    await vi.waitFor(() => { expect(whatsapp.fake.numberOf(NUMBER).address, text()).toBeNull(); }, WAIT);
    whatsapp.fake.check();
  }, 240_000);
});
