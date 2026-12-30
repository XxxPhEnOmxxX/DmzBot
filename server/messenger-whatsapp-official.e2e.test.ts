// The official WhatsApp mode on a real server with a fake engine and a fake of the service that only the server under test
// reaches (messengers/testing/whatsapp-official-server.ts). The connection is in no server's registry yet (registry.ts).
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { Mandate } from "../shared/mandate.ts";
import { startWhatsAppOfficial, type WhatsAppOfficialServer } from "./messengers/testing/whatsapp-official-server.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";
import { liveFiles } from "./testing/live-files.ts";

const WAIT = { timeout: 90_000, interval: 150 };
const TOKEN = `EAA${randomBytes(20).toString("hex")}`, KEY = randomBytes(16).toString("hex"), PIN = "212834";
const NUMBER = "106540352242922", ACCOUNT = "102290129340398", ANA = "BR.111", PHONE = "5511955550101", SAID = "plum price? ANA-SECRET";
const MANDATE: Mandate = { classes: ["write"], native: "refused", outside: "wait" };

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
  const comes = (messages: object[]) => whatsapp.fake.call(whatsapp.fake.valueOf({ contacts: [{ profile: { name: "Ana" }, user_id: ANA }], messages }, NUMBER));
  const wrote = (id: string, body: string) => ({ from: PHONE, from_user_id: ANA, id, timestamp: String(Math.floor(Date.now() / 1000)), type: "text", text: { body } });
  const taken = () => whatsapp.fake.taken.map((one) => one.text);

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), "dmz-whatsapp-e2e-"));
    whatsapp = await startWhatsAppOfficial({ token: TOKEN, appSecret: KEY });
    whatsapp.fake.account(ACCOUNT);
    whatsapp.fake.number(NUMBER, { account: ACCOUNT, pin: PIN });
    writeFileSync(at("replies.json"), JSON.stringify({ "plum price": "Plums are ten." }));
    server = await startIdentityServer({ ...whatsapp.env, DMZ_WEBHOOK_PUBLIC_URL: "https://bots.example.com", FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_MARKER_REPLIES: at("replies.json") }, { features: { singleLine: true } });
    owner = server.ownerCookie();
    whatsapp.fake.serve(reach);
  }, 240_000);
  afterAll(async () => { await server?.stop(); await whatsapp?.close(); rmSync(folder, { recursive: true, force: true }); });

  it("connects a number, which is pointed here, with the address and the code to who administers it", async () => {
    const bot = (await ok("POST", "/api/bots", { name: "sales", visibility: "everyone" })).bot;
    await studio({ op: "add_channel", kind: "whatsapp-official", name: "Office", place: { at: "company" }, bot: { bot: bot.id } });
    const [made] = (await ok("GET", "/api/messengers")).channels as Array<{ id: string; links: { id: string }[] }>;
    channel = made!.id;
    await studio({ op: "change_link", channel, revision: await revision(), link: made!.links[0]!.id, strangers: true, mandate: MANDATE });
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

  it("keeps the token, the key, the PIN, the code and the phone out of the log and of what is on disk", async () => {
    const log = server.output(), found: string[] = [];
    await server.restart((dataDir) => {
      for (const [name, bytes] of liveFiles(dataDir)) for (const [what, secret] of Object.entries({ TOKEN, KEY, PIN: `"${PIN}"`, code, PHONE })) if (bytes.includes(secret)) found.push(`${what} in ${name}`);
    });
    expect(found).toEqual([]);
    for (const secret of [TOKEN, KEY, code, PHONE, "ANA-SECRET"]) expect(log).not.toContain(secret);
  }, 240_000);
});
