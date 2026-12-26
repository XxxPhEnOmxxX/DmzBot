import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { PERMISSIONS } from "../../shared/identity/permissions.ts";
import { memberBot } from "../bot-visibility.ts";
import { personKey } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createCloudTeamHost } from "./cloud-team-host.ts";
import { configureUnitAccess } from "../unit-access.ts";
import { createVisibilityHost } from "./visibility-host.ts";

/** A person of identity.db, signed in: their key comes from their id, never from the address. */
function signedIn(userId: string, permissions: readonly string[] = []): RequestAuth {
  return {
    kind: "session", via: "cookie",
    session: { id: `session-${userId}`, userId, identityPerson: true, email: `${userId}@acme.test` },
    principal: { permissions: new Set(permissions) },
  } as never;
}

const ana = signedIn("ana");
const diego = signedIn("diego");
const manager = signedIn("mia", ["bots.manage"]);
// The 11 administrative permissions carry the admin scope (identity/sessions.ts); bots.manage is one of them.
const everyPermission = signedIn("otto", PERMISSIONS);
const adminWithoutBots = signedIn("sam", ["people.manage", "server.manage"]);

const keyOf = (auth: RequestAuth) => (auth.kind === "session" ? personKey(auth.session) : "");

const bots = [
  { id: "helper", name: "Helper", createdBy: "", threadId: "helper-main", tasks: [{ threadId: "helper-main" }, { threadId: "ana-chat" }, { threadId: "diego-chat" }, { threadId: "gone-chat" }] },
  { id: "locked", name: "Locked", threadId: "locked-main", visibility: "admins", tasks: [{ threadId: "locked-main" }] },
];
const groups = [{ id: "launch", threadId: "launch-chat", memberIds: ["locked"], audienceFloor: "admins" }];
// "gone" is a person who has since been deactivated: their private chat stays theirs.
const starters = new Map([["ana-chat", keyOf(ana)], ["diego-chat", keyOf(diego)], ["gone-chat", personKey({ id: "", userId: "gone", identityPerson: true })]]);

// Nobody is recorded on it: whoever manages bots and reads the bot reads it, and not the owner for being the owner.
bots[0]!.createdBy = keyOf(diego);

function host() {
  const store = {
    bots, groups,
    bot: (id: string) => bots.find((bot) => bot.id === id),
    group: (id: string) => groups.find((group) => group.id === id),
    botByThread: (id: string) => bots.find((bot) => bot.tasks.some((task) => task.threadId === id)),
    groupByThread: (id: string) => groups.find((group) => group.threadId === id),
  };
  const team = createCloudTeamHost({ dataDir: mkdtempSync(join(tmpdir(), "dmz-visibility-")), store, starters, markers: new Set<string>(), nobody: "nobody" });
  return createVisibilityHost({
    store: () => store as never, routines: () => null,
    audiencesFor: (viewer) => team.audiencesFor(viewer),
    threadsReferencing: () => [],
  });
}

const reads = (visibility: ReturnType<typeof host>, auth: RequestAuth) => {
  const visible = visibility.visibleTo(visibility.viewerFor(auth));
  return ["helper-main", "ana-chat", "diego-chat", "gone-chat", "locked-main", "launch-chat"].filter((threadId) => visible.thread(threadId));
};

describe("server mode", () => {
  const server = host();

  it("shows a person their own private chat alone, and the bot's owner not the one nobody is recorded on", () => {
    expect(reads(server, ana)).toEqual(["ana-chat"]);
    expect(reads(server, diego)).toEqual(["diego-chat"]);
  });

  it("gives bots.manage the settings of every bot, and of the conversations only the ones nobody is recorded on of the bots it reads", () => {
    const visible = server.visibleTo(server.viewerFor(manager));
    expect([visible.bot("locked"), visible.level("locked"), visible.level("helper")]).toEqual([true, "edit", "edit"]);
    expect(visible.group("launch")).toBe(false);
    // The settings are whole: who sees the bot and its server, which a member's copy leaves out.
    expect(memberBot({ ...bots[1]!, vpsAlias: "box" }, visible)).toMatchObject({ visibility: "admins", vpsAlias: "box", tasks: [] });
    expect(reads(server, manager)).toEqual(["helper-main"]);
  });

  it("shows whoever holds every permission, the Owner included, nobody else's private chat", () => {
    expect(server.viewerFor(everyPermission)).toMatchObject({ kind: "member", person: keyOf(everyPermission) });
    expect(reads(server, everyPermission)).toEqual(["helper-main"]);
    expect(server.visibleTo(server.viewerFor(everyPermission)).bot("locked")).toBe(true);
  });

  it("gives the admin scope without bots.manage no bot it was not given", () => {
    const visible = server.visibleTo(server.viewerFor(adminWithoutBots));
    expect([visible.bot("locked"), visible.level("helper")]).toEqual([false, "chat"]);
    expect(reads(server, adminWithoutBots)).toEqual([]);
  });

  it("keeps a deactivated person's private chat from everyone else", () => {
    for (const auth of [ana, manager, everyPermission]) expect(reads(server, auth)).not.toContain("gone-chat");
  });

  it("never hands one person's cached view to another, or a manager's to who is not one", () => {
    // Same address, two people of identity.db: the view follows the key.
    const reused = { ...signedIn("ana-again"), session: { id: "s2", userId: "ana-again", identityPerson: true, email: "ana@acme.test" } } as RequestAuth;
    expect(reads(server, ana)).toContain("ana-chat");
    expect(reads(server, reused)).not.toContain("ana-chat");
    const before = signedIn("mia");
    expect(server.visibleTo(server.viewerFor(manager)).bot("locked")).toBe(true);
    expect(server.visibleTo(server.viewerFor(before)).bot("locked")).toBe(false);
  });

  it("answers a bot id no bot has the same as a hidden bot", () => {
    const visible = server.visibleTo(server.viewerFor(ana));
    expect(server.subjectVisible({ kind: "bot", id: "nobody-here" }, visible)).toBe(false);
    expect(server.subjectVisible({ kind: "bot", id: "locked" }, visible)).toBe(false);
  });

  it("leaves the audience of a group's room to the group, which alone widens and narrows it", () => {
    const room = { id: "unit-room", threadId: "unit-chat", memberIds: ["locked"], defaultKind: "unit", audienceFloor: { people: [keyOf(ana)] } };
    // The host's store has no patchGroup, so a settle that wrote would throw.
    expect(() => host().settleRoomFloor(room as never)).not.toThrow();
  });
});

describe("the group of a bot, on a script token's copy (2026-12-13-11)", () => {
  const units = new Map([["sales", { parentId: null, defaultLevel: "chat" as const, archived: false, name: "Sales" }], ["old", { parentId: null, defaultLevel: "chat" as const, archived: true, name: "Old" }]]);
  const token = { ...ana, session: { ...(ana as { session: object }).session, token: true } } as unknown as RequestAuth;
  const copy = (auth: RequestAuth, id: string, unitId: string) => {
    configureUnitAccess({ read: () => ({ units, people: new Map(), coordinators: new Map([[unitId, "helper"]]) }), active: () => new Set() });
    const { visibleTo, viewerFor } = host();
    const bot = bots.find((one) => one.id === id)! as (typeof bots)[number] & { unitId?: string };
    bot.unitId = unitId;
    try {
      // As on the wire: the stored group is taken off (index.ts, wireBot) and the person's copy adds it back.
      const { unitId: _stored, ...wired } = bot;
      return { shown: memberBot(wired, visibleTo(viewerFor(auth))), seen: visibleTo(viewerFor(auth)).bot(id) };
    } finally {
      delete bot.unitId;
      configureUnitAccess(null);
    }
  };

  it("names the group of a bot the token lists, and no coordinator", () => {
    const { shown } = copy(token, "helper", "sales");
    expect(shown).toMatchObject({ unitId: "sales" });
    expect(shown).not.toHaveProperty("leadIds");
    // The signed-in person's copy is as before.
    expect(copy(ana, "helper", "sales").shown).toMatchObject({ unitId: "sales", leadIds: ["helper"] });
  });

  it("names no archived group", () => {
    expect(copy(token, "helper", "old").shown).not.toHaveProperty("unitId");
  });

  it("gives a token no bot it did not list before", () => {
    expect(copy(token, "locked", "sales").seen).toBe(false);
  });
});
