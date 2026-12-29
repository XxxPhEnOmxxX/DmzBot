// An invited person comes in and finds what was asked for them (2026-12-27-90), on a real server with two simulated
// messengers that share no account (testing/simulated-messenger-hooks.mjs) and a loopback mail server.
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { createArrivals } from "./identity/arrivals.ts";
import { createMessengers } from "./identity/messengers.ts";
import { createOrg } from "./identity/org.ts";
import { personKeyOf } from "./person-key.ts";
import { startIdentityServer, type IdentityServer } from "./testing/identity-server.ts";
import { startMailbox, type Mailbox } from "./testing/mailbox.ts";

const WAIT = { timeout: 30_000, interval: 100 }, PASSWORD = "harbor-violet-27-lantern", EMAIL = "new.buyer@example.test";
/** The text of a message as typed: nodemailer sends it quoted-printable. */
const decoded = (data: string) => data.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/g, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));

describe("an invited person", () => {
  let folder: string, mailbox: Mailbox, server: IdentityServer, owner: string, cookie: string, unit: string, yard: string, office: string;
  const mailTo = (to: string) => mailbox.sent.filter((one) => one.to === to).map(({ data }) => decoded(data));

  const at = (name: string) => join(folder, name);
  const writes = (channel: string, phone: string, text: string) => {
    const news = { is: "message", id: randomUUID(), at: Date.now(), conversation: { id: phone, kind: "direct" }, from: { id: phone, name: "Someone" }, text };
    appendFileSync(at("in.jsonl"), `${JSON.stringify({ channel, kind: channel === yard ? "free" : "replies", news })}\n`);
  };
  const out = (channel: string, phone: string): string[] => (existsSync(at("out.jsonl")) ? readFileSync(at("out.jsonl"), "utf8").trim().split("\n").filter(Boolean) : [])
    .map((line) => JSON.parse(line) as { channel: string; conversation: string; text: string }).filter((one) => one.channel === channel && one.conversation === phone).map(({ text }) => text);
  const mine = async (who: string) => (await server.answer("GET", "/api/me/messengers", who)).body as { linked: unknown[]; codes: { id: string; channel: string; from: unknown }[]; channels: { id: string; linked: boolean }[] };
  /** What the invitation to a channel has its person send there. */
  const invitationTo = (name: string): string => {
    const letter = mailTo(EMAIL).find((text) => text.includes(name))!, link = new URL(/https:\/\/simulated\.invalid\/[^\s"<]+/.exec(letter)![0].replaceAll("&amp;", "&"));
    return (link.searchParams.get("text") ?? link.searchParams.get("start"))!;
  };
  const yes = async (who: string, channel: string) => {
    await vi.waitFor(async () => { expect((await mine(who)).codes.filter((one) => one.channel === channel && one.from)).toHaveLength(1); }, WAIT);
    server.database((db) => { db.prepare("UPDATE sessions SET reauth_at = ?").run(Date.now()); });
    return await server.answer("POST", `/api/me/messengers/codes/${(await mine(who)).codes.find((one) => one.channel === channel)!.id}/confirm`, who, {}, {});
  };

  beforeAll(async () => {
    folder = mkdtempSync(join(tmpdir(), "dmz-arrival-e2e-"));
    writeFileSync(at("replies.json"), JSON.stringify({ "from the desk": "Seen on the web.", "from the yard": "Seen in the yard.", "from the office": "Seen in the office." }));
    mailbox = await startMailbox();
    server = await startIdentityServer({
      NODE_OPTIONS: `--import=${new URL("./testing/simulated-messenger-hooks.mjs", import.meta.url).href}`, DMZ_TEST_SIMULATED_MESSENGER: folder, DMZ_TEST_MESSENGER_PROFILES: "1",
      FAKE_CLAUDE_MARKERS_LATEST: "1", FAKE_CLAUDE_MARKER_REPLIES: at("replies.json"), DMZ_SIGNIN_SMTP_URL: mailbox.url,
    });
    owner = server.ownerCookie();
    await server.restart(() => server.database((db) => {
      const org = createOrg(db), messengers = createMessengers(db, org.read), id = String(db.prepare("SELECT id FROM people WHERE profile_id = 'owner'").get()!.id);
      messengers.judgeWith({ bot: () => null, ownBotOf: () => null, gaps: () => ({}) });
      unit = org.createUnit(id, { name: "Buying" }).id;
      const channel = (kind: string, name: string) => {
        const made = messengers.add(id, { kind, name, place: { at: "company" }, default: { own: true } });
        return messengers.change(id, made.id, made.revision, { on: true }).id;
      };
      [yard, office] = [channel("free", "Yard"), channel("replies", "Office")];
    }));
  }, 240_000);
  afterAll(async () => { await server?.stop(); await mailbox?.close(); rmSync(folder, { recursive: true, force: true }); });

  it("is put in the group, and invited to channels of each one's own bot without having opened the web", async () => {
    const invited = await server.answer("POST", "/api/identity/invites", owner, {}, { email: EMAIL, profileId: "member", arrival: { unit, role: "member", channels: [yard, office] } });
    expect(invited.status, JSON.stringify(invited.body)).toBe(200);
    await vi.waitFor(() => { expect(mailTo(EMAIL)).toHaveLength(1); }, WAIT);
    const token = /\/convite#([A-Za-z0-9_-]+)/.exec(mailTo(EMAIL)[0]!)![1]!;
    const entered = await server.answer("POST", "/api/identity/invites/accept", undefined, {}, { token, name: "New Buyer", password: PASSWORD });
    expect([entered.status, entered.body]).toEqual([200, { status: "done" }]);
    const kept = () => server.database((db) => {
      const org = createOrg(db), id = String(db.prepare("SELECT id FROM people WHERE email = ?").get(EMAIL)!.id);
      return { arrival: createArrivals(db, { org, messengers: createMessengers(db, org.read) }).of(id), role: org.read().people.get(unit)?.get(id), history: db.prepare("SELECT operations FROM org_changes").all().map(({ operations }) => String(operations)) };
    });
    await vi.waitFor(() => { expect(kept(), server.output().slice(-2_000)).toMatchObject({ arrival: { unitState: "done", channels: [{ id: yard, state: "done" }, { id: office, state: "done" }] }, role: "member" }); }, WAIT);
    expect(mailTo(EMAIL)).toHaveLength(3);
    cookie = entered.cookies.join("; ");
    // The line in the structure's history, beside the rest.
    expect(kept().history).toEqual([expect.stringContaining('"add_person"')]);
  }, 90_000);

  it("speaks by both with a yes to each, in the one conversation they have on the web", async () => {
    writes(yard, "buyer-phone", invitationTo("Yard"));
    writes(office, "buyer-chat", invitationTo("Office"));
    for (const channel of [yard, office]) expect((await yes(cookie, channel)).status, server.output().slice(-2_000)).toBe(200);
    expect((await mine(cookie)).channels.map(({ id, linked }) => [id, linked]).sort()).toEqual([[yard, true], [office, true]].sort());
    const bot = ((await server.answer("GET", "/api/bots", cookie)).body.bots as { id: string; threadId: string; defaultBot?: object }[]).find((one) => one.defaultBot)!;
    const lines = async () => ((await server.answer("GET", `/api/threads/${bot.threadId}/messages?limit=100`, cookie)).body.messages as { role: string; text?: string }[]).filter(({ text }) => /^(?:from the|Seen)/.test(text ?? "")).map(({ text }) => text);
    expect((await server.answer("POST", `/api/bots/${bot.id}/messages`, cookie, {}, { text: "from the desk", threadId: bot.threadId })).status).toBeLessThan(300);
    await vi.waitFor(async () => { expect(await lines()).toContain("Seen on the web."); }, WAIT);
    writes(yard, "buyer-phone", "from the yard");
    await vi.waitFor(() => { expect(out(yard, "buyer-phone").at(-1), server.output().slice(-2_000)).toBe("Seen in the yard."); }, WAIT);
    writes(office, "buyer-chat", "from the office");
    await vi.waitFor(() => { expect(out(office, "buyer-chat").at(-1)).toBe("Seen in the office."); }, WAIT);
    expect(await lines()).toEqual(["from the desk", "Seen on the web.", "from the yard", "Seen in the yard.", "from the office", "Seen in the office."]);
    expect([...out(yard, "buyer-phone"), ...out(office, "buyer-chat")]).not.toContain("Seen on the web.");
  }, 120_000);

  it("keeps their account: nobody else links it where they are linked", async () => {
    const other = server.cookieFor(["bots.create"]);
    await server.answer("GET", "/api/bots", other);
    server.database((db) => { db.prepare("UPDATE sessions SET reauth_at = ?").run(Date.now()); });
    const asked = await server.answer("POST", "/api/me/messengers/codes", other, {}, { channel: yard });
    expect(asked.status, JSON.stringify(asked.body)).toBe(201);
    writes(yard, "buyer-phone", String(asked.body.code));
    // Told only in general words, with nothing of whose it is.
    const refused = await yes(other, yard);
    expect([refused.status, JSON.stringify(refused.body)]).toEqual([409, expect.not.stringMatching(/New Buyer|new\.buyer/)]);
    expect((await mine(other)).linked).toEqual([]);
    expect((await mine(cookie)).linked).toHaveLength(2);
  }, 90_000);

  it("is a stranger on the channel whose administration undoes the link, told so, and goes on by the other", async () => {
    const id = server.database((db) => String(db.prepare("SELECT id FROM people WHERE email = ?").get(EMAIL)!.id));
    const channels = async () => ((await server.answer("GET", "/api/studio", owner)).body.items as { holder: string; family: string; name: string; state?: string }[])
      .filter(({ holder, family, name }) => holder === `person:${personKeyOf(id)}` && family === "person-channel" && ["Yard", "Office"].includes(name)).map(({ name }) => name).sort();
    expect(await channels()).toEqual(["Office", "Yard"]);
    expect((await server.answer("DELETE", `/api/messengers/${yard}/people/${id}`, cookie)).status, "not by the person here").toBe(404);
    expect(await server.answer("DELETE", `/api/messengers/${yard}/people/${id}`, owner)).toMatchObject({ status: 200, body: { ok: true } });
    expect(await channels()).toEqual(["Office"]);
    const told = ((await server.answer("GET", "/api/inbox", cookie)).body.rows as { text: string }[]).map(({ text }) => text).filter((text) => text.includes("Yard"));
    expect(told).toContainEqual(expect.stringMatching(/unlinked|desfez o vínculo/));
    const before = out(yard, "buyer-phone").length;
    writes(yard, "buyer-phone", "from the yard");
    writes(office, "buyer-chat", "from the office");
    await vi.waitFor(() => { expect(out(office, "buyer-chat").filter((text) => text === "Seen in the office.")).toHaveLength(2); }, WAIT);
    // Sent before the other, which has its answer.
    expect(out(yard, "buyer-phone").slice(before)).not.toContain("Seen in the yard.");
    expect((await mine(cookie)).linked).toHaveLength(1);
  }, 90_000);
});
