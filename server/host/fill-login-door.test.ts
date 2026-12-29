// The door and the fill together, as POST /api/internal/fill-login runs them: who gets an approval card, and what it says.
import { afterEach, describe, expect, it } from "vitest";

import type { ApprovalMode } from "../../shared/approval-mode.ts";
import { loginMatchesHost, loginPlace } from "../../shared/logins.ts";
import type { BotRecord } from "../store.ts";
import { FakeLoginPage, LOGIN_FORM } from "../testing/fake-login-page.ts";
import { TEAM_READER } from "../vault-store.ts";
import { createFillLoginTurn } from "./fill-login-turn.ts";
import { createHeldActions, freeSavedLogin } from "./held-actions.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

const turn = { botId: "b1", threadId: "t1", generation: "g1" };
const bot = withOnly({ id: "b1", name: "Statements", browser: true, browserProfile: "bank" }, "browser") as unknown as BotRecord;
const PASSWORD = "fake-S3cret!pass";
const PATH = "/api/internal/fill-login";
const DASHBOARD = { url: "https://bank.test/home", html: "<title>Home</title><h1>Welcome</h1>" };
const person = { personLine: true as const, generations: new Set(["g1"]) };

let page: FakeLoginPage | null = null;
afterEach(() => { page?.close(); page = null; });

function setup({ level = "full" as ApprovalMode, request = person as typeof person | null, saved = true, personal = false, url = "https://bank.test/sign-in?next=abc", html = LOGIN_FORM } = {}) {
  page = new FakeLoginPage(url, html);
  page.answer = () => ({ navigate: DASHBOARD });
  const cards: Array<{ card?: Record<string, any> }> = [];
  const place = loginPlace("bank.test"), login = { ...place, hosts: [...place.hosts, "other.test"], id: "l1", username: "alice@example.test", source: "settings" as const, secrets: async () => ({ password: PASSWORD, totp: null }) };
  const { fillLoginForTurn, loginTarget } = createFillLoginTurn({
    place: () => "browser", current: (b) => b, builtInBrowserOn: () => true, browserSelectable: () => true, moveToBrowser: () => false,
    myChrome: () => false, claim: () => true, withSecretInput: (_session, _spec, fill) => fill(),
    target: async () => ({ session: "bot-b1", spec: { command: "agent-browser", env: {} }, env: {} }),
    logins: {
      // As vault-readers.ts: a login one person keeps is read by that person's turns only.
      candidates: async (_bot, host, _url, reader) => (saved && loginMatchesHost(login, host) && (!personal || reader?.person === "ana") ? [login] : []),
      sitesFor: () => [], markUsed: () => {},
    },
    onePasswordTrouble: () => undefined, reader: () => TEAM_READER,
    loginInput: () => ({ engine: (args) => page!.engine(args), insertText: (text) => page!.insertText(text), press: (key) => page!.press(key), click: (selector) => page!.click(selector) }),
    remember: () => {},
    mailCodes: { find: async () => ({ kind: "skip" }), offerConnect: async () => ({ shown: false }) },
    stepContext: () => ({ botId: "b1", botName: "Statements", threadId: "t1", generation: "g1", turnId: () => null, record: false }),
  });
  const held = createHeldActions({
    store: {
      appendMessage: (_threadId, message) => { const row = { ...message, id: `m${cards.length + 1}` }; cards.push(row as never); return row as never; },
      messagesFor: () => cards as never,
      patchMessage: (_threadId, id, patch) => { Object.assign(cards.find((row) => (row as { id?: string }).id === id)!, patch); return null as never; },
    },
    holds: () => true,
    savedLoginFree: (at) => freeSavedLogin({ level, request: request ?? undefined, generation: at.generation, mandated: false }),
    loginTarget: (_turn, body) => loginTarget(bot, turn, body.username, body.email),
    ownLook: () => false, savedToolClass: () => undefined, actorOf: () => "ana", triggerKind: () => "schedule",
    roomOf: () => undefined, bot: () => ({ name: "Statements", color: "blue" }), unattended: () => false, answered: () => true,
  });
  /** As server/index.ts serves it: the door, then the route. */
  async function call(body: Record<string, unknown> = { fromBotId: "b1", fromThreadId: "t1" }) {
    const barred = held.check(turn, PATH, body);
    if (barred) return { waiting: barred, outcome: undefined };
    return held.fillLogin(turn, body, (consent) => fillLoginForTurn(bot, turn, body.username, body.submit, body.email, consent), () => {});
  }
  return { call, cards, held, page };
}

describe("fill_login and its approval card", () => {
  it("in a direct chat at Full access with no saved login, posts no approval card and tells the bot to ask for a sign-in", async () => {
    const f = setup({ saved: false });
    const { waiting, outcome } = await f.call();
    expect(waiting).toBeUndefined();
    expect(f.cards).toEqual([]);
    expect(outcome).toMatchObject({ ok: false, text: expect.stringMatching(/^No saved login for bank\.test\..*request_sign_in/u) });
    expect(f.page.typed).toEqual([]);
  });

  it("in a direct chat at Full access with a saved login, fills it with no card", async () => {
    const f = setup();
    const { outcome } = await f.call();
    expect(outcome).toMatchObject({ ok: true });
    expect(f.cards).toEqual([]);
    expect(f.page.sent).toHaveLength(1);
  });

  it.each([
    ["in a room, whose turn no person's direct message started", { request: null }],
    ["at Ask", { level: "ask" as const }],
  ])("%s, waits on one card that names the site and the login", async (_case, options) => {
    const f = setup(options);
    const { waiting } = await f.call();
    expect(waiting).toMatch(/needs the person's yes/u);
    expect(f.cards).toHaveLength(1);
    expect(f.cards[0]!.card!.subtitle).toBe(`fill_login\n${JSON.stringify({ site: "https://bank.test", login: "alice@example.test" }, null, 2)}`);
    expect(JSON.stringify(f.cards)).not.toContain(PASSWORD);
    expect(f.page.typed).toEqual([]);
  });

  it("names the site on the card the fill itself asks for, when the site's code would come from the mailbox", async () => {
    const f = setup({ saved: false, url: "https://bank.test/2fa", html: `<input name="verification_code">` });
    const { waiting } = await f.call();
    expect(waiting).toMatch(/needs the person's yes/u);
    expect(f.cards[0]!.card!.subtitle).toContain("https://bank.test");
    expect(f.cards[0]!.card!.subtitle).not.toContain("fromBotId");
  });

  it("does not spend a yes given for one site on another", async () => {
    const f = setup({ level: "ask" });
    await f.call();
    f.held.resolve("t1", f.cards[0]!.card!.requestId, "allow");
    await f.page.engine(["eval", "location.href = 'https://other.test/sign-in'"]);
    const { waiting } = await f.call();
    expect(waiting).toMatch(/needs the person's yes/u);
    expect(f.cards).toHaveLength(2);
    expect(f.cards[1]!.card!.subtitle).toContain("https://other.test");
    expect(f.page.typed).toEqual([]);
  });

  const ROOM = { request: null };

  it.each([
    ["in a room with no saved login", { ...ROOM, saved: false }],
    ["in a room whose only saved login is one person's own", { ...ROOM, personal: true }],
    ["at Ask with no saved login", { level: "ask" as const, saved: false }],
  ])("%s, posts no card and answers as for a login that does not exist", async (_case, options) => {
    const direct = await setup({ saved: false }).call();
    page!.close();
    const f = setup(options);
    const { waiting, outcome } = await f.call();
    expect(waiting).toBeUndefined();
    expect(f.cards).toEqual([]);
    expect(outcome).toEqual(direct.outcome);
    expect(f.page.typed).toEqual([]);
  });

  it("in a room, posts no card for a username no usable login has", async () => {
    const f = setup(ROOM);
    const { waiting, outcome } = await f.call({ username: "mallory" });
    expect(waiting).toBeUndefined();
    expect(f.cards).toEqual([]);
    expect(outcome).toMatchObject({ ok: false, text: expect.stringContaining('has the username "mallory"') });
    expect(f.page.typed).toEqual([]);
  });

  it("in a room, fills the saved login once the person says yes", async () => {
    const f = setup(ROOM);
    await f.call();
    f.held.resolve("t1", f.cards[0]!.card!.requestId, "allow");
    const { outcome } = await f.call();
    expect(outcome).toMatchObject({ ok: true });
    expect(f.cards).toHaveLength(1);
    expect(f.page.sent).toHaveLength(1);
  });

  const card = (target: Record<string, string>) => `fill_login\n${JSON.stringify(target, null, 2)}`;

  it.each([["in a direct chat", {}], ["in a room", ROOM]])("%s, shows no card for an email that is not an address", async (_case, options) => {
    const f = setup(options);
    const { waiting, outcome } = await f.call({ email: "Teste funcional A" });
    expect(waiting).toBeUndefined();
    expect(f.cards).toEqual([]);
    expect(outcome).toMatchObject({ ok: false, text: expect.stringContaining("is not an email address") });
    expect(f.page.typed).toEqual([]);
  });

  it("names the saved login as it is saved, not as the bot spelled it", async () => {
    const f = setup(ROOM);
    await f.call({ username: "  ALICE@EXAMPLE.TEST " });
    expect(f.cards[0]!.card!.subtitle).toBe(card({ site: "https://bank.test", login: "alice@example.test" }));
  });

  it("names an address of the bot's choosing as an email, never as the saved login", async () => {
    const f = setup();
    await f.call({ email: "bob@example.test" });
    expect(f.cards[0]!.card!.subtitle).toBe(card({ site: "https://bank.test", email: "bob@example.test" }));
  });
});
