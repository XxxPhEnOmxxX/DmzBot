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
import { botUsedOnlyBy, pageViewer, representativeCalendar, serverConnections } from "./server-connections.ts";

vi.mock("../composio.ts", () => ({ configured: () => true, connectedServiceSlugs: async () => ["gmail"], relayMcp: vi.fn() }));

const ADA = personKeyOf("ada"), BEN = personKeyOf("ben"), ADM = personKeyOf("admin");

function setup() {
  const dataDir = mkdtempSync(join(tmpdir(), "dmz-server-rules-"));
  const active = new Set([ADA, BEN, ADM]);
  const permissions = new Map<string, Permission[]>([[ADA, ["bots.create", "connections.own"]], [BEN, ["bots.create", "connections.own"]], [ADM, ["connectors.manage", "bots.manage"]]]);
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
    dataDir, bots: () => bots, level, grants: { granted: (botId, resource) => botId === "read" && resource === "app:notion" },
    people: {
      byKey: (key) => ([ADA, BEN, ADM].includes(key) ? { key, id: key, name: key, email: `${key}@acme.test`, state: active.has(key) ? "active" as const : "disabled" as const } : null),
      isActive: (key) => active.has(key),
      permissionsOf: (key) => (active.has(key) ? new Set(permissions.get(key)) : null),
    },
  });
  return { ...made, rules: made.server!, active, permissions, dataDir, seen };
}

describe("server mode's answers about personal connections", () => {
  it("leaves local mode with no team and no rules", () => {
    expect(serverConnections(null)).toEqual({ team: null });
  });

  it("answers whether a bot was released a company app from the grants", () => {
    const { rules } = setup();
    expect(rules.granted("read", "notion")).toBe(true);
    expect(rules.granted("read", "slack")).toBe(false);
  });

  it("makes this installation the team Composio users are drawn from, the same after a restart", () => {
    const { team, dataDir } = setup();
    expect(team!.id).toMatch(/^in_[0-9a-f]{32}$/);
    expect(serverConnections({ dataDir, bots: () => [], level: () => "none", grants: { granted: () => false }, people: { byKey: () => null, isActive: () => false, permissionsOf: () => null } }).team).toEqual(team);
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

const session = (userId: string): RequestAuth => ({ kind: "session", via: "cookie", session: {
  id: `s-${userId}`, tokenHash: "0".repeat(64), label: userId, createdAt: 1, lastSeenAt: 1, expiresAt: 9_000_000_000_000,
  email: `${userId}@acme.test`, userId, identityPerson: true,
} });
const noSession: RequestAuth = { kind: "turn" };
/** Ada allowed "adas" and not "bens". */
const served = (person: string, botId: string) => person === ADA && botId === "adas";

describe("a bot's page calling an app", () => {
  it("uses the viewer's own connections, and only on a bot that viewer let them serve", () => {
    const viewer = pageViewer({ serves: served });
    expect(viewer(session("ada"), "adas")).toBe(ADA);
    expect(viewer(session("ada"), "bens")).toBeNull();
    expect(viewer(session("ben"), "adas")).toBeNull();
    expect(viewer(noSession, "adas")).toBeNull();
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

describe("who may have connections of their own", () => {
  it("is whoever holds connections.own now, asked at each call", () => {
    const { rules, dataDir } = setup();
    expect(rules.mayConnect(ADA)).toBe(true);
    expect(rules.mayConnect(personKeyOf("stranger"))).toBe(false);
    expect(dataDir).toBeTruthy();
  });
  it("is not whoever lost it, and is the others' still", () => {
    const made = setup();
    made.permissions.set(ADA, ["bots.create"]);
    expect(made.rules.mayConnect(ADA)).toBe(false);
    expect(made.rules.mayConnect(BEN)).toBe(true);
    made.permissions.set(ADA, ["bots.create", "connections.own"]);
    expect(made.rules.mayConnect(ADA)).toBe(true);
  });
});

describe("a bot only one person uses", () => {
  const alone = { everyone: "none" as const, people: {} };
  const bots = [
    { id: "adas", name: "Ada's", createdBy: ADA, access: alone },
    { id: "ada-dmz", name: "DmzBot", defaultBot: { person: ADA }, section: "Sales", access: alone },
    { id: "bens", name: "Ben's", createdBy: BEN, access: alone },
    { id: "open", name: "Open", createdBy: ADA, access: { everyone: "chat" as const, people: {} } },
    { id: "with-ben", name: "With Ben", createdBy: ADA, access: { everyone: "none" as const, people: { [BEN]: "chat" as const } } },
    { id: "listed", name: "Listed", createdBy: ADA, access: { everyone: "none" as const, people: { [ADA]: "edit" as const } } },
    { id: "sales", name: "Sales", createdBy: ADA, access: alone, section: "Sales" },
    { id: "in-room", name: "In a room", createdBy: ADA, access: alone },
  ];
  const only = botUsedOnlyBy({ bots: () => bots, inRoom: (botId) => botId === "in-room" });

  it("is hers when she owns it and no one else may use it", () => {
    expect(only(ADA, "adas")).toBe(true);
    expect(only(ADA, "ada-dmz")).toBe(true);
    expect(only(ADA, "listed")).toBe(true);
  });

  it("is not hers once another person, everyone, a department or a room may use it", () => {
    for (const id of ["open", "with-ben", "sales", "in-room"]) expect(only(ADA, id), id).toBe(false);
  });

  it("is never someone else's, and not a bot nobody has", () => {
    expect(only(ADA, "bens")).toBe(false);
    expect(only(BEN, "adas")).toBe(false);
    expect(only(BEN, "ada-dmz")).toBe(false);
    expect(only(ADA, "nobody")).toBe(false);
  });
});
