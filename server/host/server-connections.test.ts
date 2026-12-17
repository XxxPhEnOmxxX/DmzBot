// Server mode: the answers the connections host asks for come from identity.db and the bots, at each call.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import type { Viewer } from "../bot-visibility.ts";
import type { BotAccessLevel } from "../../shared/bot-access.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import { personKeyOf } from "../person-key.ts";
import type { AppConfig } from "../config.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createDraftConnection } from "./email-draft-host.ts";
import { pageViewer, representativeCalendar, serverConnections } from "./server-connections.ts";

vi.mock("../composio.ts", () => ({ configured: () => true, connectedServiceSlugs: async () => ["gmail"], relayMcp: vi.fn() }));

const ADA = personKeyOf("ada"), BEN = personKeyOf("ben"), ADM = personKeyOf("admin");

function setup() {
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-server-rules-"));
  const active = new Set([ADA, BEN, ADM]);
  const permissions = new Map<string, Permission[]>([[ADA, ["bots.create"]], [BEN, ["bots.create"]], [ADM, ["connectors.manage", "bots.manage"]]]);
  const bots = [
    { id: "adas", name: "Ada's", createdBy: ADA },
    { id: "bens", name: "Ben's", createdBy: BEN, cwd: "/work/bens" },
    { id: "bens-dmzbot", name: "DmzBot", defaultBot: { person: BEN } },
    { id: "read", name: "Read only", createdBy: BEN },
    { id: "gone", name: "Gone", createdBy: ADA, hidden: true },
  ];
  const seen: Viewer[] = [];
  const level = (viewer: Viewer, botId: string): BotAccessLevel => {
    seen.push(viewer);
    if (botId === "bens-dmzbot") return viewer.kind === "member" && viewer.person === BEN ? "edit" : "none";
    return botId === "read" ? "view" : "chat";
  };
  const made = serverConnections({
    dataDir, bots: () => bots, level,
    people: {
      byKey: (key) => ([ADA, BEN, ADM].includes(key) ? { key, id: key, name: key, email: `${key}@acme.test`, state: active.has(key) ? "active" as const : "disabled" as const } : null),
      isActive: (key) => active.has(key),
      permissionsOf: (key) => (active.has(key) ? new Set(permissions.get(key)) : null),
    },
  });
  return { ...made, rules: made.server!, active, dataDir, seen };
}

describe("server mode's answers about personal connections", () => {
  it("leaves local mode with no team and no rules", () => {
    expect(serverConnections(null)).toEqual({ team: null });
  });

  it("makes this installation the team Composio users are drawn from, the same after a restart", () => {
    const { team, dataDir } = setup();
    expect(team!.id).toMatch(/^in_[0-9a-f]{32}$/);
    expect(serverConnections({ dataDir, bots: () => [], level: () => "none", people: { byKey: () => null, isActive: () => false, permissionsOf: () => null } }).team).toEqual(team);
  });

  it("asks the box whether connections may exist: off in a test process", () => {
    const { rules } = setup();
    expect(rules.available()).toBe(false);
    expect(rules.checking!()).toBe(false);
  });

  it("takes managing, being active and talking to a bot from the directory as it is now", () => {
    const { rules, active, seen } = setup();
    expect(rules.manages(ADM)).toBe(true);
    expect(rules.manages(ADA)).toBe(false);
    expect(rules.canChat(ADA, "adas")).toBe(true);
    expect(seen.at(-1)).toMatchObject({ kind: "member", person: ADA, email: `${ADA}@acme.test` });
    expect(seen.at(-1)).not.toHaveProperty("manages");
    rules.canChat(ADM, "adas");
    expect(seen.at(-1)).toMatchObject({ manages: true });
    expect(rules.canChat(ADA, "read"), "seeing it is not talking to it").toBe(false);
    expect(rules.canChat(ADA, "bens-dmzbot")).toBe(false);
    expect(rules.canChat(personKeyOf("stranger"), "adas")).toBe(false);
    active.delete(ADA);
    expect(rules.active(ADA)).toBe(false);
    expect(rules.canChat(ADA, "adas")).toBe(false);
    expect(rules.manages(ADA)).toBe(false);
  });

  it("names whose each bot is, and lists only those she talks to, warning where another reads what is saved", () => {
    const { rules } = setup();
    expect(rules.botOwner("adas")).toBe(ADA);
    expect(rules.botOwner("bens-dmzbot")).toBe(BEN);
    expect(rules.botOwner("unknown")).toBeNull();
    expect(rules.bots(ADA)).toEqual([
      { id: "adas", name: "Ada's", sharedFolder: false },
      { id: "bens", name: "Ben's", sharedFolder: true },
    ]);
  });
});

const session = (userId: string): RequestAuth => ({ kind: "session", via: "cookie", scopes: ["client"], session: {
  id: `s-${userId}`, tokenHash: "0".repeat(64), label: userId, scopes: ["client"], createdAt: 1, lastSeenAt: 1, expiresAt: 9_000_000_000_000,
  email: `${userId}@acme.test`, userId, identityPerson: true,
} });
const loopback = { kind: "loopback", trust: "user", scopes: ["admin", "client"] } as unknown as RequestAuth;
/** Ada allowed "adas" and not "bens". */
const served = (person: string, botId: string) => person === ADA && botId === "adas";

describe("a bot's page calling an app", () => {
  it("uses the viewer's own connections, and only on a bot that viewer let them serve", () => {
    const viewer = pageViewer({ serves: served });
    expect(viewer(session("ada"), "adas")).toBe(ADA);
    expect(viewer(session("ada"), "bens")).toBeNull();
    expect(viewer(session("ben"), "adas")).toBeNull();
    expect(viewer(loopback, "adas")).toBeNull();
  });
});

describe("the calendar asked whether a person is busy", () => {
  const host = (rules: object | undefined) => ({ rules: rules as never, personApps: () => ["googlecalendar"], people: { appsAccess: () => ({ url: "u", token: "t" }) as never } });
  it("is never a person's own on a server: someone else's question would read it", () => {
    expect(representativeCalendar(host({}))(ADA)).toBeNull();
    expect(representativeCalendar(host(undefined))(ADA)).not.toBeNull();
  });
});

describe("sending or saving an e-mail draft from a card", () => {
  const connection = (serves: () => boolean) => createDraftConnection({
    bot: () => ({ id: "bens", name: "Ben's" }) as never, cfg: () => ({}) as AppConfig, rules: { appsCallRefusal: () => undefined },
    person: () => ADA,
    teamConnections: { rules: {} as never, serves, personApps: () => ["gmail"], via: () => [{} as AppConfig, undefined], people: { appsAccess: () => ({ url: "u", token: "t" }) } as never },
  });
  it("uses the person's own Gmail only for a bot they let it serve", async () => {
    const calls = [{ slug: "GMAIL_CREATE_EMAIL_DRAFT", arguments: {} }] as never;
    expect(await connection(() => false)(session("ada"), "bens", calls)).toMatchObject({ ok: false, refusal: { errorKey: "serverError.emailDraft.ownGmail" } });
    expect((await connection(() => true)(session("ada"), "bens", calls)).ok).toBe(true);
  });
});
