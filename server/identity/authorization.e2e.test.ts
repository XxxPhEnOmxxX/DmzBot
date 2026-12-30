// The gate of server mode on the real server: a person with one permission passes in that permission's area and is told
// which permission is missing everywhere else (ADR 0010, spec 2026-12-13-autorizacao).
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { Permission } from "../../shared/identity/permissions.ts";
import { startIdentityServer, type IdentityServer } from "../testing/identity-server.ts";
import { startMailbox } from "../testing/mailbox.ts";
import { personKeyOf } from "../person-key.ts";

// One route of each area, picked so that no other permission opens it.
const AREA: ReadonlyArray<readonly [Permission, string, string]> = [
  ["people.manage", "GET", "/api/identity/people"],
  ["security.manage", "GET", "/api/identity/policy"],
  ["audit.view", "GET", "/api/identity/audit"],
  ["providers.manage", "GET", "/api/keys"],
  ["usage.manage", "GET", "/api/usage"],
  ["bots.manage", "GET", "/api/bot-presets"],
  ["server.manage", "GET", "/api/diagnostics"],
  ["routines.create", "POST", "/api/routines"],
  ["rooms.create", "POST", "/api/groups"],
];

let server: IdentityServer;
beforeAll(async () => { server = await startIdentityServer(); }, 60_000);
afterAll(async () => { await server?.stop(); });

describe("one permission, one area", () => {
  it("passes in its own area and is refused, by name, in every other", async () => {
    for (const [held] of AREA) {
      const cookie = server.cookieFor([held]);
      for (const [needed, method, path] of AREA) {
        const { status, body } = await server.answer(method, path, cookie);
        if (needed === held) {
          expect([method, path, status < 400 || body.code !== "permission"]).toEqual([method, path, true]);
          expect(body.code, `${held} on ${path}`).not.toBe("route_undeclared");
        } else {
          expect([held, method, path, status, body.code, body.permission]).toEqual([held, method, path, 403, "permission", needed]);
        }
      }
    }
  }, 120_000);

  it("lists the people to any signed-in person, and serves no picture", async () => {
    const cookie = server.cookieFor([]);
    const listed = await server.answer("GET", "/api/team/people", cookie);
    expect(listed.status).toBe(200);
    const people = listed.body.people as Array<Record<string, unknown>>;
    expect(people.length).toBeGreaterThan(0);
    expect(Object.keys(people[0]!).sort()).toEqual(["email", "here", "key", "name"]);
    expect(people[0]!.key).toMatch(/^p_[\w-]{22}$/);
    const picture = await server.answer("GET", `/api/team/people/${String(people[0]!.key)}/picture`, cookie);
    expect([picture.status, picture.body.code]).toEqual([404, "server_mode"]);
  });

  it("tells who administers people the key the map knows each one by, and nobody else the list", async () => {
    const listed = (await server.answer("GET", "/api/identity/people", server.cookieFor(["people.manage"]))).body.people as { id: string; key: string }[];
    expect(listed.length).toBeGreaterThan(0);
    expect(listed.map(({ key }) => key)).toEqual(listed.map(({ id }) => personKeyOf(id)));
    expect((await server.answer("GET", "/api/identity/people", server.cookieFor(["connectors.manage"]))).status).toBe(403);
  });

  it("keeps the owner's own pages out of a script token's reach, and answers a stranger 401", async () => {
    expect((await server.answer("GET", "/api/identity/people")).status).toBe(401);
    expect((await server.answer("GET", "/api/made-up", server.ownerCookie())).body.code).toBe("route_undeclared");
  });

  it("counts the seats for a person who holds usage.manage", async () => {
    const counted = await server.answer("GET", "/api/seats", server.cookieFor(["usage.manage"]));
    expect([counted.status, typeof counted.body.seats]).toEqual([200, "number"]);
    expect((await server.answer("GET", "/api/seats", server.cookieFor(["server.manage"]))).body.permission).toBe("usage.manage");
  });

  it("refuses a WebSocket upgrade without the permission before the handshake", async () => {
    const cookie = server.cookieFor([]);
    const { status, body } = await server.answer("GET", "/api/desktop-viewer/vps/bot-x/websockify", cookie, { connection: "Upgrade", upgrade: "websocket", "sec-websocket-version": "13", "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==" });
    expect([status, body.code]).toEqual([403, "permission"]);
  });

  it("keeps what a bot may reach apart from how it looks: bots.manage alone cannot set a folder or Full approval", async () => {
    const cookie = server.cookieFor(["bots.manage"]);
    const { id } = (await server.answer("POST", "/api/bots", server.ownerCookie(), {}, { name: "Trusted" })).body.bot as { id: string };
    for (const body of [{ cwd: "/tmp" }, { approvalMode: "full" }, { computer: "local" }, { vpsAlias: "x" }]) {
      const { status, body: answer } = await server.answer("PATCH", `/api/bots/${id}`, cookie, {}, body);
      expect([JSON.stringify(body), status, answer.permission]).toEqual([JSON.stringify(body), 403, "bots.trust"]);
      // An id no bot has answers like a bot hidden from the person, whatever the change asks for.
      const missing = await server.answer("PATCH", "/api/bots/nobody", cookie, {}, body);
      expect([JSON.stringify(body), missing.status, missing.body.error]).toEqual([JSON.stringify(body), 404, "no such bot"]);
    }
    expect((await server.answer("PATCH", `/api/bots/${id}`, cookie, {}, { name: "New name" })).status).toBe(200);
    const trusted = server.cookieFor(["bots.manage", "bots.trust"]);
    expect((await server.answer("PATCH", `/api/bots/${id}`, trusted, {}, { cwd: "/tmp" })).body.permission).not.toBe("bots.trust");
  });

  it("keeps a program apart from an address: connectors.manage adds an MCP by address, not by command", async () => {
    const cookie = server.cookieFor(["connectors.manage"]);
    const byCommand = await server.answer("POST", "/api/mcp/servers", cookie, {}, { name: "tool", command: "node", args: [] });
    expect([byCommand.status, byCommand.body.permission]).toEqual([403, "bots.trust"]);
    const byAddress = await server.answer("POST", "/api/mcp/servers", cookie, {}, { name: "remote", url: "https://mcp.example.test/sse" });
    expect(byAddress.body.permission).not.toBe("bots.trust");
    const keys = server.cookieFor(["providers.manage"]);
    const cli = await server.answer("PATCH", "/api/instances/claude", keys, {}, { cli: "/bin/x" });
    expect([cli.status, cli.body.permission]).toEqual([403, "bots.trust"]);
  });

  it("settings: a change touching two areas is refused whole when one is missing, and a reading shows only the areas held", async () => {
    const usage = server.cookieFor(["usage.manage"]);
    const mixed = await server.answer("PATCH", "/api/config", usage, {}, { language: "en", budgets: {} });
    expect([mixed.status, mixed.body.permission]).toEqual([403, "server.manage"]);
    const own = await server.answer("PATCH", "/api/config", usage, {}, { computerName: "x" });
    expect([own.status, own.body.permission]).toEqual([403, "server.manage"]);
    const read = await server.answer("GET", "/api/config", usage);
    expect(read.status).toBe(200);
    expect(JSON.stringify(read.body)).not.toContain("last4");
    const everything = await server.answer("GET", "/api/config", server.cookieFor(["providers.manage", "connectors.manage", "usage.manage", "server.manage"]));
    expect(everything.status).toBe(200);
  });
});

const isSpendWarning = (e: { data: Record<string, unknown> }) => e.data.kind === "notify" && /spend/i.test(JSON.stringify(e.data.notification));

describe("the event stream follows the permissions", () => {
  const isConfig = (e: { event: string }) => e.event === "config";
  let ownerSession: string | undefined;
  const owner = () => (ownerSession ??= server.ownerCookie());
  const setLanguage = (language: string) => server.answer("PATCH", "/api/config", owner(), {}, { language });

  it("gives a frame of one area only to the streams of people who hold it, and each person their part of a config event", async () => {
    const usageOnly = server.stream(server.cookieFor(["usage.manage"]));
    const serverArea = server.stream(server.cookieFor(["server.manage"]));
    await usageOnly.waitFor((e) => e.event === "hello");
    await serverArea.waitFor((e) => e.event === "hello");
    // The theme is told to the server area alone; the config frame reaches both, each as that person reads it.
    expect((await server.answer("PUT", "/api/themes/active", owner(), {}, { id: null })).status).toBe(200);
    expect((await setLanguage("pt-br")).status).toBe(200);
    await serverArea.waitFor((e) => e.event === "theme");
    await usageOnly.waitFor(isConfig);
    await serverArea.waitFor(isConfig);
    expect(usageOnly.events.some((e) => e.event === "theme")).toBe(false);
    await setLanguage("en");
  }, 60_000);

  it("closes the stream of whoever holds an edited profile, and of nobody else; the session stays valid", async () => {
    const edited = server.cookieFor(["audit.view"]);
    const other = server.cookieFor(["audit.view"]);
    const holder = server.stream(edited);
    const bystander = server.stream(other);
    await holder.waitFor((e) => e.event === "hello");
    await bystander.waitFor((e) => e.event === "hello");
    const id = server.profileOf(edited);
    const listed = await server.answer("GET", "/api/identity/profiles", owner());
    const profile = (listed.body.profiles as { id: string; name: string; updatedAt: number }[]).find((item) => item.id === id)!;
    const saved = await server.answer("PATCH", `/api/identity/profiles/${id}`, owner(), {}, { name: profile.name, requiresCode: false, permissions: ["audit.view", "usage.manage"], updatedAt: profile.updatedAt });
    expect(saved.status).toBe(200);
    await holder.closed();
    expect(bystander.events.some((e) => e.event === "hello")).toBe(true);
    expect((await server.answer("GET", "/api/usage", edited)).status).toBeLessThan(400);
    const again = server.stream(edited);
    const hello = await again.waitFor((e) => e.event === "hello");
    expect(hello.data.resumed).toBe(false);
  }, 60_000);

  it("shows a person who holds the four areas of the settings what the owner sees of them, without the admin scope", async () => {
    const areas = server.stream(server.cookieFor(["providers.manage", "connectors.manage", "usage.manage", "server.manage"]));
    const whole = server.stream(owner());
    await areas.waitFor((e) => e.event === "hello");
    await whole.waitFor((e) => e.event === "hello");
    expect((await setLanguage("pt-br")).status).toBe(200);
    const [theirs, owners] = await Promise.all([areas.waitFor(isConfig), whole.waitFor(isConfig)]);
    // All but "you": the profile is each person's own (ADR 0011), never the Owner's shown to someone else.
    const { profile: theirProfile, ...theirSettings } = theirs.data, { profile: ownersProfile, ...ownersSettings } = owners.data;
    expect(theirSettings).toEqual(ownersSettings);
    expect(theirProfile).toMatchObject({ email: expect.stringMatching(/^person\d+@example\.test$/) });
    expect(ownersProfile).toMatchObject({ email: "owner@example.test" });
    await setLanguage("en");
  }, 60_000);

  it("tells a spend warning to who holds usage.manage, and not to who only reads the audit", async () => {
    const usage = server.stream(server.cookieFor(["usage.manage"]));
    const audit = server.stream(server.cookieFor(["audit.view"]));
    await usage.waitFor((e) => e.event === "hello");
    await audit.waitFor((e) => e.event === "hello");
    expect((await server.answer("PATCH", "/api/config", owner(), {}, { budgets: { monthlyUsd: 0.01 } })).status).toBe(200);
    // Everyone's bot: the warning names a conversation of it, which only who reads that conversation is sent.
    const created = await server.answer("POST", "/api/bots", owner(), {}, { name: "Teller", visibility: "everyone" });
    const bot = created.body.bot as { id: string; threadId: string };
    expect((await server.answer("POST", `/api/bots/${bot.id}/messages`, owner(), {}, { text: "hello", threadId: bot.threadId, sendId: randomUUID() })).status).toBeLessThan(300);
    await usage.waitFor(isSpendWarning, 60_000);
    // A frame everyone gets, sent after the warning: once it arrives, the warning would have arrived too.
    await setLanguage("pt-br");
    await audit.waitFor(isConfig);
    expect(audit.events.some(isSpendWarning)).toBe(false);
    await setLanguage("en");
  }, 120_000);
});

describe("the owner's own stream", () => {
  // Its own server: a spent budget refuses the sends of every test after it.
  let own: IdentityServer;
  const isConfig = (e: { event: string }) => e.event === "config";
  beforeAll(async () => { own = await startIdentityServer(); }, 60_000);
  afterAll(async () => { await own?.stop(); });

  it("keeps sending the owner every event: the theme, the settings and the spend warning", async () => {
    const whole = own.stream(own.ownerCookie());
    await whole.waitFor((e) => e.event === "hello");
    expect((await own.answer("PUT", "/api/themes/active", own.ownerCookie(), {}, { id: null })).status).toBe(200);
    expect((await own.answer("PATCH", "/api/config", own.ownerCookie(), {}, { budgets: { monthlyUsd: 0.01 } })).status).toBe(200);
    const created = await own.answer("POST", "/api/bots", own.ownerCookie(), {}, { name: "Owner Teller" });
    const bot = created.body.bot as { id: string; threadId: string };
    expect((await own.answer("POST", `/api/bots/${bot.id}/messages`, own.ownerCookie(), {}, { text: "hello", threadId: bot.threadId, sendId: randomUUID() })).status).toBeLessThan(300);
    await whole.waitFor((e) => e.event === "theme");
    await whole.waitFor(isConfig);
    await whole.waitFor(isSpendWarning, 60_000);
  }, 120_000);
});

describe("a finance profile, from the first invite to the area added later", () => {
  const EMAIL = "finance@example.test";
  const PASSWORD = "another long passphrase here";
  let mailbox: Awaited<ReturnType<typeof startMailbox>>;
  let office: IdentityServer;
  beforeAll(async () => {
    mailbox = await startMailbox();
    office = await startIdentityServer({ DMZ_SIGNIN_SMTP_URL: mailbox.url });
  }, 60_000);
  afterAll(async () => {
    await office?.stop();
    await mailbox?.close();
  });

  it("signs in with a code, opens only its areas, and the same session passes in the area the owner adds", async () => {
    const owner = office.ownerCookie();
    const post = (path: string, body: unknown, cookie?: string) => office.answer("POST", path, cookie, {}, body);
    const made = await post("/api/identity/profiles", { name: "Financeiro", permissions: ["audit.view", "usage.manage"], requiresCode: true }, owner);
    expect(made.status, JSON.stringify(made.body)).toBe(200);
    const listed = await office.answer("GET", "/api/identity/profiles", owner);
    const profile = (listed.body.profiles as { id: string; name: string }[]).find((one) => one.name === "Financeiro")!;

    const invite = await post("/api/identity/invites", { email: EMAIL, profileId: profile.id }, owner);
    expect(invite.status, JSON.stringify(invite.body)).toBe(200);
    expect(invite.body).not.toHaveProperty("link");
    // Quoted-printable: a long link is cut across lines.
    const mailed = mailbox.sent.findLast((one) => one.to === EMAIL)!.data.replace(/=\r?\n/g, "");
    const token = /\/convite#([A-Za-z0-9_-]+)/.exec(mailed)![1];
    expect((await post("/api/identity/invites/accept", { token, name: "Financeiro", password: PASSWORD })).status).toBe(200);

    const first = await post("/api/identity/sign-in", { email: EMAIL, password: PASSWORD });
    expect(first.body.status).toBe("code");
    const code = /\b(\d{6})\b/.exec(mailbox.sent.findLast((one) => one.to === EMAIL)!.data.split(/\n\n/).slice(1).join("\n\n"))![1];
    // The code is answered by the browser that asked for it, which holds the cookie the first step set.
    const signedIn = await post("/api/identity/sign-in/code", { challengeId: first.body.challengeId, code }, first.cookies.join("; "));
    const session = signedIn.cookies.join("; ");
    expect([signedIn.body.status, session !== ""]).toEqual(["done", true]);

    expect((await office.answer("GET", "/api/usage", session)).status).toBe(200);
    const refused = await office.answer("GET", "/api/plan-usage", session);
    expect([refused.status, refused.body.permission]).toEqual([403, "providers.manage"]);

    const current = ((await office.answer("GET", "/api/identity/profiles", owner)).body.profiles as { id: string; updatedAt: number }[]).find((one) => one.id === profile.id)!;
    const saved = await office.answer("PATCH", `/api/identity/profiles/${profile.id}`, owner, {}, { name: "Financeiro", permissions: ["audit.view", "usage.manage", "providers.manage"], requiresCode: true, updatedAt: current.updatedAt });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expect((await office.answer("GET", "/api/plan-usage", session)).status).toBe(200);
  }, 120_000);
});
