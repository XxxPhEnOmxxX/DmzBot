// A login saved from a sign-in card, and fill_login, through the real server in server mode on real Chrome: the bots'
// browser is the Chrome engine (agent-browser is off on a server, decisions.md#agent-browser-e-14-19). The sign-in page
// is a loopback site with a real form; the Chrome fixture serves 127.0.0.1 and localhost, two sites, so "the site a login
// is saved for" and "the page the person signed in on" differ as example.com and login.microsoftonline.com did. The
// server's egress gate refuses internal addresses, so the page's origins are released through the product's own route.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { launchVerificationServer, runControlDmz, type VerificationServer } from "../../scripts/control-dmz.ts";
import { isOutsideMark } from "../../shared/outside-mark.ts";
import { resolveAgentBrowserBinary } from "../browser-engine.ts";
import { ensureUiBrowser, UI_TOOLS_DIR } from "../../scripts/testing/control-dmz-ui.ts";
import { FixtureServer } from "./cdp/testing/fixtures.ts";
import { withOnly } from "../testing/bot-with-everything.ts";

// Runs when agent-browser resolves (tools directory, DMZ_AGENT_BROWSER_PATH or PATH), whose Chrome the server uses
// (AGENT_BROWSER_EXECUTABLE_PATH names another), or DMZ_UI_E2E=1 asks for the download; otherwise skipped.
const enabled = process.platform !== "win32" && (process.env.DMZ_UI_E2E === "1" || Boolean(resolveAgentBrowserBinary({ dataDir: UI_TOOLS_DIR, env: process.env })));
if (!enabled) console.log("skipping saved-login e2e on Chrome: no agent-browser binary resolves; set DMZ_UI_E2E=1 to install the pinned release");
const suite = enabled ? describe : describe.skip;

// Obvious fakes only.
const PASSWORD = "fake-E2E-Passw0rd!";
const USERNAME = "alice@example.com";
const FORM = (title: string) => `<!doctype html><meta charset="utf-8"><title>${title}</title><h1>${title}</h1>
  <form id="form" method="post" action="/session"><label>Email <input id="email" name="email" type="email" autocomplete="username"></label>
  <label>Password <input id="password" name="password" type="password" autocomplete="current-password"></label>
  <button type="submit">Sign in</button></form>
  <p role="alert" id="alert"></p>
  <script>
    for (const field of document.querySelectorAll("input")) field.addEventListener("input", () => navigator.sendBeacon("/typed", field.name + "=" + field.value));
    // As a single-page sign-in does: the form goes by fetch, a refusal is said on the same page, an acceptance moves on.
    document.getElementById("form").addEventListener("submit", async (event) => {
      event.preventDefault();
      const answer = await (await fetch("/session", { method: "POST", body: new URLSearchParams(new FormData(event.target)) })).json();
      if (answer.next) location.href = answer.next; else document.getElementById("alert").textContent = answer.error;
    });
  </script>`;

suite("a login saved from a card, and fill_login, on real Chrome in server mode", () => {
  let site: FixtureServer;
  let fixture: VerificationServer;
  let planPath = "";
  /** The forms the sign-in page received: field → value. */
  const sent: Array<Record<string, string>> = [];
  /** What the page's own scripts saw typed, as "field=value": each input event of a form field. */
  const typed: string[] = [];
  /** The next answer of POST /session: where the sign-in goes, or null for "Incorrect password." on the sign-in page itself. */
  let accept: string | null = null;
  const HOSTS = ["a.b.localhost", "bob.localhost", "www.b.localhost"];
  const host = (name: string) => `http://${name}:${site.port}`;
  const own = () => `http://127.0.0.1:${site.port}`;
  const other = () => `http://localhost:${site.port}`;

  const api = async (method: string, path: string, body?: unknown) => {
    const answer = await fixture.api!(method, path, body);
    return { status: answer.status, body: answer.body as any, text: JSON.stringify(answer.body) };
  };
  /** The turns the bots took in the running test: the file keeps every test's, so each test starts after the last one's. */
  let seen = 0;
  const evidence = () => (existsSync(`${planPath}.evidence.jsonl`)
    ? readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line)) : []).slice(seen);
  const answered = (turn: number, tool: string) => evidence()[turn].evidence.filter((entry: any) => entry.step?.tool === tool).map((entry: any) => entry.response.result);
  // What the browser says comes marked as outside data, ahead of it.
  const textOf = (result: any) => (result.content as Array<{ text?: string }>).map((part) => part.text ?? "").filter((part) => !isOutsideMark(part)).join("\n");

  beforeAll(async () => {
    const browser = await ensureUiBrowser(process.env, () => {}, UI_TOOLS_DIR);
    site = await FixtureServer.start();
    site.route("/login", { body: FORM("Sign in") });
    site.route("/invoices", { body: "<!doctype html><title>Invoices</title><h1>March invoices</h1>" });
    site.route("/typed", (request) => {
      let raw = "";
      request.on("data", (chunk) => { raw += String(chunk); });
      request.on("end", () => { typed.push(raw); });
      return { status: 204, body: "" };
    });
    site.route("/session", (request) => {
      let raw = "";
      request.on("data", (chunk) => { raw += String(chunk); });
      request.on("end", () => { sent.push(Object.fromEntries(new URLSearchParams(raw))); });
      return { type: "application/json", body: JSON.stringify(accept ? { next: accept } : { error: "Incorrect password." }) };
    });
    fixture = await launchVerificationServer({}, undefined, undefined, { binaryPath: browser.binary, executablePath: browser.chrome ?? "" }, { scripted: true });
    planPath = join(fixture.info.dataDir, "room-plan.json");
    expect((await api("PATCH", "/api/config", { features: { browser: true } })).status).toBe(200);
    for (const address of [own(), other(), ...HOSTS.map(host)]) expect((await api("POST", "/api/agent-addresses", { use: "browser", address })).status).toBe(200);
  }, 600_000);

  afterAll(async () => {
    await fixture?.close();
    await site?.close();
  }, 60_000);

  const clearLogins = async () => {
    for (const login of (await api("GET", "/api/logins")).body.logins as Array<{ id: string }>) expect((await api("DELETE", `/api/logins/${login.id}`)).status).toBe(200);
  };
  // "ask" keeps the card for a saved login; Auto and Full access go without one (Q921).
  const newBot = async (name: string, approvalMode: "ask" | "auto" | "full" = "ask") => {
    const bot = (await api("POST", "/api/bots", withOnly({ name }, "browser", "credentials"))).body.bot;
    expect((await api("PATCH", `/api/bots/${bot.id}`, { computer: "browser", browserProfile: "guest", approvalMode })).status).toBe(200);
    return bot as { id: string; threadId: string };
  };
  const plan = (value: unknown) => {
    seen += evidence().length;
    writeFileSync(planPath, JSON.stringify(value));
  };
  const send = (bot: { id: string; threadId: string }, text: string) =>
    runControlDmz(["send", "--bot", bot.id, "--task", bot.threadId, "--text", text, "--url", fixture.info.url], { env: fixture.auth!.env });

  // Opening a page marks the conversation, so a person's saved password is filled only after their yes to a card; the
  // yes lets the same call through once.
  const allow = async (bot: { threadId: string }) => {
    const pending = async () => ((await api("GET", `/api/threads/${bot.threadId}/messages`)).body.messages as any[])
      .find((message) => message.card?.heldAction && !message.card.answered)?.card;
    await expect.poll(async () => Boolean(await pending()), { timeout: 30_000 }).toBe(true);
    expect((await api("POST", `/api/threads/${bot.threadId}/respond`, { requestId: (await pending()).requestId, behavior: "allow" })).status).toBe(200);
  };
  const held = { tool: "fill_login", arguments: {}, expectError: true };

  // Q921: at Auto and Full access, the person's saved login on its own site goes with no card. On a site with no saved
  // login there is nothing to release, so no card either: the bot is told to ask for a sign-in.
  it.each(["auto", "full"] as const)("at %s, fills a saved login in one call with no card, and on a site with no login types nothing and posts none", async (level) => {
    await clearLogins();
    sent.length = 0;
    typed.length = 0;
    accept = `${own()}/invoices`;
    const bot = await newBot(`Free ${level}`, level);
    expect((await api("POST", "/api/logins", { site: "127.0.0.1", username: USERNAME, password: PASSWORD })).status).toBe(201);
    const open = (url: string) => ({ server: "browser", tool: "agent_browser_open", arguments: { url } });
    const cards = async () => ((await api("GET", `/api/threads/${bot.threadId}/messages`)).body.messages as any[]).filter((message) => message.card?.heldAction);
    plan({ [bot.id]: { turns: [
      { steps: [open(`${own()}/login`), { tool: "fill_login", arguments: {} }], reply: "Signed in." },
      { steps: [open(`${other()}/login`), held], reply: "No login there." },
    ] } });

    await send(bot, "Sign in to 127.0.0.1.");
    await expect.poll(() => evidence().length, { timeout: 60_000 }).toBe(1);
    const [filled] = answered(0, "fill_login");
    expect(filled.isError, textOf(filled)).toBeFalsy();
    expect(sent).toEqual([{ email: USERNAME, password: PASSWORD }]);
    expect(await cards()).toEqual([]);
    expect(await runControlDmz(["wait", "--bot", bot.id, "--task", bot.threadId, "--timeout", "30", "--url", fixture.info.url], { env: fixture.auth!.env })).toMatchObject({ status: "settled" });

    typed.length = 0;
    await send(bot, "Now sign in to localhost.");
    await expect.poll(() => evidence().length, { timeout: 60_000 }).toBe(2);
    expect(textOf(answered(1, "fill_login")[0])).toMatch(/^No saved login for localhost\./u);
    expect(await cards()).toEqual([]);
    expect(typed).toEqual([]);
    expect(JSON.stringify(evidence())).not.toContain(PASSWORD);
    // The next test counts the saved logins it made itself.
    await clearLogins();
  }, 240_000);

  it("saves a login from the sign-in card with the page the person signed in on, and fill_login signs in there after their yes without the bot ever seeing the password", async () => {
    accept = `${other()}/invoices`;
    sent.length = 0;
    const bot = await newBot("Signer");
    plan({ [bot.id]: { turns: [
      { steps: [
        { server: "browser", tool: "agent_browser_open", arguments: { url: `${own()}/login` } },
        { tool: "request_sign_in", arguments: { site: `${other()}/invoices`, reason: "The invoices are behind a login." } },
      ], reply: "I asked you to sign in to localhost." },
      // A careless bot repeats the password in its reply; the transcript must not keep it.
      { steps: [held], reply: "I need your yes first." },
      { steps: [{ tool: "fill_login", arguments: {} }], reply: `Signed in. The password was ${PASSWORD}.` },
    ] } });

    await send(bot, "Download this month's invoices.");
    await expect.poll(() => evidence().length, { timeout: 60_000 }).toBe(1);
    const messages = async () => (await api("GET", `/api/threads/${bot.threadId}/messages`)).body.messages as any[];
    await expect.poll(async () => (await messages()).some((message) => message.kind === "signin"), { timeout: 15_000 }).toBe(true);
    const card = (await messages()).find((message) => message.kind === "signin");

    const target = await api("GET", `/api/bots/${bot.id}/sign-in-cards/${card.id}/save-login?threadId=${bot.threadId}`);
    expect(target).toMatchObject({ status: 200, body: { site: "localhost", signInHost: "127.0.0.1" } });
    const saved = await api("POST", `/api/bots/${bot.id}/sign-in-cards/${card.id}/save-login`,
      { threadId: bot.threadId, username: USERNAME, password: PASSWORD, signInHost: "127.0.0.1" });
    expect(saved).toMatchObject({ status: 200, body: { done: true, resumed: true, saved: true, site: "localhost and 127.0.0.1" } });
    expect(saved.text).not.toContain(PASSWORD);

    await expect.poll(() => evidence().length, { timeout: 60_000 }).toBe(2);
    const resumed = evidence()[1];
    expect(JSON.stringify(resumed.prompt)).toContain("the person saved a login for localhost and 127.0.0.1. Open its login page in your browser and call fill_login there: it fills the form and submits it.");
    expect(resumed.system).toContain(`Your saved logins, for fill_login on these sites and their sign-in pages: localhost (${USERNAME}).`);
    expect(sent).toEqual([]);
    await allow(bot);
    await expect.poll(() => evidence().length, { timeout: 60_000 }).toBe(3);
    const [filled] = answered(2, "fill_login");
    expect(filled.isError, textOf(filled)).toBeFalsy();
    expect(textOf(filled)).toBe(`Filled the username and the password for ${USERNAME} on 127.0.0.1 and submitted it; the page is now ${other()}/invoices (“Invoices”). Check you are signed in.`);
    expect(sent).toEqual([{ email: USERNAME, password: PASSWORD }]);

    const logins = await api("GET", "/api/logins");
    expect(logins.body.logins).toEqual([expect.objectContaining({ site: "localhost", hosts: ["localhost", "127.0.0.1"], exactHost: false, source: "card", bots: [bot.id] })]);
    await expect.poll(async () => (await messages()).some((message) => message.role === "bot" && String(message.text).startsWith("Signed in.")), { timeout: 15_000 }).toBe(true);
    const reply = (await messages()).find((message) => message.role === "bot" && String(message.text).startsWith("Signed in."));
    expect(reply.text).toBe("Signed in. The password was ••••••.");
    expect(JSON.stringify(evidence())).not.toContain(PASSWORD);
    expect(JSON.stringify(await messages())).not.toContain(PASSWORD);
    expect(logins.text).not.toContain(PASSWORD);
    // The bot's browser goes through the server's egress gate (a socks proxy of its own), as the stand-in's command did.
    const chromes = execFileSync("ps", ["-eo", "args"], { encoding: "utf8" }).split("\n").filter((line) => line.includes(fixture.info.dataDir) && /--proxy-server=/u.test(line));
    expect(chromes.length).toBeGreaterThan(0);
    for (const line of chromes) expect(line).toMatch(/--proxy-server=socks5:\/\/127\.0\.0\.1:[1-9]\d*/u);
    expect(readFileSync(join(fixture.info.dataDir, "logins.json.enc")).includes(Buffer.from(PASSWORD))).toBe(false);
  }, 240_000);

  it("fills a login saved for a site on its subdomains, refuses eval on that page right after, offers no login to another name that only shares its suffix, and clears a refused login", async () => {
    await clearLogins();
    sent.length = 0;
    typed.length = 0;
    const bot = await newBot("Filler");
    // A name under .localhost is its own site up to one label (b.localhost), as alice.github.io is under github.io.
    expect((await api("POST", "/api/logins", { site: "b.localhost", username: USERNAME, password: PASSWORD })).status).toBe(201);
    expect((await api("POST", "/api/logins", { site: "accounts.localhost", username: "alice", password: "fake-pages-pass" })).status).toBe(201);
    const readPassword = { server: "browser", tool: "agent_browser_eval", arguments: { expression: "document.querySelector('#password').value" } };
    const open = (name: string) => ({ server: "browser", tool: "agent_browser_open", arguments: { url: `${host(name)}/login` } });
    plan({ [bot.id]: { turns: [
      { steps: [open("a.b.localhost"), { tool: "fill_login", arguments: { submit: false }, expectError: true }], reply: "I need your yes first." },
      { steps: [{ tool: "fill_login", arguments: { submit: false } }, { ...readPassword, expectError: true }], reply: "Filled, not sent." },
      { steps: [open("bob.localhost"), held], reply: "No login here." },
      { steps: [open("www.b.localhost"), held], reply: "I need your yes first." },
      { steps: [held], reply: "The site refused it." },
    ] } });
    const settled = async (count: number) => {
      await expect.poll(() => evidence().length, { timeout: 60_000 }).toBe(count);
      expect(await runControlDmz(["wait", "--bot", bot.id, "--task", bot.threadId, "--timeout", "30", "--url", fixture.info.url], { env: fixture.auth!.env })).toMatchObject({ status: "settled" });
    };
    /** The person's message, the card for the held call, their yes, and the turn that makes the call. */
    const turn = async (text: string, count: number) => {
      await send(bot, text);
      await expect.poll(() => evidence().length, { timeout: 60_000 }).toBe(count - 1);
      await allow(bot);
      await settled(count);
    };

    await turn("Sign in to b.localhost.", 2);
    expect(textOf(answered(1, "fill_login")[0])).toBe(`Filled the username and the password for ${USERNAME} on a.b.localhost. Submit the form now (its sign-in button, or Enter). The password is cleared from the page in 60 seconds. You never see the password; do not read it back from the page.`);
    const [evaluated] = answered(1, "agent_browser_eval");
    expect(evaluated.isError).toBe(true);
    expect(textOf(evaluated)).toMatch(/^A saved password was just filled on this page, so agent_browser_eval is refused here/u);
    expect(typed).toContain(`password=${PASSWORD}`);
    expect(sent).toEqual([]);

    typed.length = 0;
    // With nothing a yes would release, the answer comes in the same turn and no card is posted.
    const cards = async () => ((await api("GET", `/api/threads/${bot.threadId}/messages`)).body.messages as any[]).filter((message) => message.card?.heldAction).length;
    const before = await cards();
    await send(bot, "Sign in to Bob's page.");
    await settled(3);
    expect(await cards()).toBe(before);
    expect(textOf(answered(2, "fill_login")[0])).toBe(`No saved login for bob.localhost. A login fills on its own site and the sign-in hosts saved with it, never on another site. Your saved logins: accounts.localhost (alice), b.localhost (${USERNAME}). Open that site's login page, or call request_sign_in so the person signs in.`);
    expect(typed).toEqual([]);

    accept = null;
    await turn("Try www.", 5);
    expect(textOf(answered(4, "fill_login")[0])).toBe(`The site did not accept the login for ${USERNAME} on www.b.localhost. It said: “Incorrect password.”. Check the saved login in Settings → Vault, or call request_sign_in. The password was cleared from the page.`);
    expect(sent).toEqual([{ email: USERNAME, password: PASSWORD }]);
    expect(JSON.stringify(evidence())).not.toContain(PASSWORD);
  }, 300_000);

  // Chrome checks a submitted password against known leaks and opens a warning in the tab, which then takes no more input:
  // the password here is a published demo one, on a classic form that answers with a redirect. The check needs the network.
  it("signs in again in the same tab with a password Chrome knows from a leak", async () => {
    await clearLogins();
    let posted = 0;
    site.route("/classic", { body: `<!doctype html><title>Classic</title><form method="post" action="/classic-session"><label>Username <input name="username" type="text"></label><label>Password <input name="password" type="password"></label><button type="submit">Login</button></form>` });
    site.route("/classic-session", (request) => {
      request.resume();
      posted += 1;
      return { status: 303, headers: { location: "/invoices" }, body: "" };
    });
    const bot = await newBot("Returner", "full");
    expect((await api("POST", "/api/logins", { site: "127.0.0.1", username: "tomsmith", password: "SuperSecretPassword!" })).status).toBe(201);
    const turn = { steps: [{ server: "browser", tool: "agent_browser_open", arguments: { url: `${own()}/classic` } }, { tool: "fill_login", arguments: {} }], reply: "Done." };
    plan({ [bot.id]: { turns: [turn, turn] } });
    for (const count of [1, 2]) {
      await send(bot, "Sign in to 127.0.0.1.");
      await expect.poll(() => evidence().length, { timeout: 90_000 }).toBe(count);
      const [filled] = answered(count - 1, "fill_login");
      expect(filled.isError, textOf(filled)).toBeFalsy();
      expect(posted).toBe(count);
      expect(await runControlDmz(["wait", "--bot", bot.id, "--task", bot.threadId, "--timeout", "30", "--url", fixture.info.url], { env: fixture.auth!.env })).toMatchObject({ status: "settled" });
    }
  }, 240_000);

  it("fills a login kept to one bot on its guest browser even while another bot uses guest too, since each guest browser is its own", async () => {
    await clearLogins();
    sent.length = 0;
    typed.length = 0;
    const capacity = await newBot("Capacity");
    await newBot("Costs");
    expect((await api("POST", "/api/logins", { site: "127.0.0.1", username: USERNAME, password: PASSWORD, bots: [capacity.id] })).status).toBe(201);
    const logins = (await api("GET", "/api/logins")).body.logins as Array<{ bots: unknown }>;
    expect(logins).toEqual([expect.objectContaining({ bots: [capacity.id] })]);
    plan({ [capacity.id]: { turns: [{ steps: [
      { server: "browser", tool: "agent_browser_open", arguments: { url: `${own()}/login` } },
      { tool: "fill_login", arguments: { submit: false }, expectError: true },
    ], reply: "I need your yes first." }, { steps: [{ tool: "fill_login", arguments: { submit: false } }], reply: "Filled." }] } });

    await send(capacity, "Sign in to 127.0.0.1.");
    await expect.poll(() => evidence().length, { timeout: 60_000 }).toBe(1);
    await allow(capacity);
    await expect.poll(() => evidence().length, { timeout: 60_000 }).toBe(2);
    expect(answered(1, "fill_login")[0].isError, textOf(answered(1, "fill_login")[0])).toBeFalsy();
    expect(evidence()[0].system).toContain(`127.0.0.1 (${USERNAME})`);
    expect(typed).toContain(`password=${PASSWORD}`);
    expect(sent).toEqual([]);
    expect(JSON.stringify(evidence())).not.toContain(PASSWORD);
  }, 240_000);
});
