import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { PERMISSIONS } from "../../shared/identity/permissions.ts";
import { memberBot } from "../bot-visibility.ts";
import { personKey } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createCloudTeamHost } from "./cloud-team-host.ts";
import { createVisibilityHost } from "./visibility-host.ts";

/** A person of identity.db, signed in: their key comes from their id, never from the address. */
function signedIn(userId: string, permissions: readonly string[] = [], admin = false): RequestAuth {
  return {
    kind: "session", via: "cookie", scopes: admin ? ["admin", "client"] : ["client"],
    session: { id: `session-${userId}`, userId, identityPerson: true, email: `${userId}@acme.test` },
    principal: { permissions: new Set(permissions) },
  } as never;
}

const ana = signedIn("ana");
const diego = signedIn("diego");
const manager = signedIn("mia", ["bots.manage"]);
// The 11 administrative permissions carry the admin scope (identity/sessions.ts); bots.manage is one of them.
const everyPermission = signedIn("otto", PERMISSIONS, true);
const adminWithoutBots = signedIn("sam", ["people.manage", "server.manage"], true);
const loopback: RequestAuth = { kind: "loopback", scopes: ["admin", "client"] };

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

function host(perPerson: boolean) {
  const store = {
    bots, groups,
    bot: (id: string) => bots.find((bot) => bot.id === id),
    group: (id: string) => groups.find((group) => group.id === id),
    botByThread: (id: string) => bots.find((bot) => bot.tasks.some((task) => task.threadId === id)),
    groupByThread: (id: string) => groups.find((group) => group.threadId === id),
  };
  const team = createCloudTeamHost({ team: null, perPerson, dataDir: mkdtempSync(join(tmpdir(), "dmz-visibility-")), store, starters, markers: new Set<string>(), nobody: "nobody" });
  return createVisibilityHost({
    store: () => store as never, routines: () => null, perPerson,
    audiencesFor: (viewer) => team.audiencesFor(viewer),
    threadsReferencing: () => [],
  });
}

const reads = (visibility: ReturnType<typeof host>, auth: RequestAuth) => {
  const visible = visibility.visibleTo(visibility.viewerFor(auth));
  return ["helper-main", "ana-chat", "diego-chat", "gone-chat", "locked-main", "launch-chat"].filter((threadId) => visible.thread(threadId));
};

describe("server mode", () => {
  const server = host(true);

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

  it("leaves this machine's own callers seeing everything", () => {
    expect(server.viewerFor(loopback)).toEqual({ kind: "all" });
    expect(reads(server, loopback)).toHaveLength(6);
  });

  it("answers a bot id no bot has the same as a hidden bot", () => {
    const visible = server.visibleTo(server.viewerFor(ana));
    expect(server.subjectVisible({ kind: "bot", id: "nobody-here" }, visible)).toBe(false);
    expect(server.subjectVisible({ kind: "bot", id: "locked" }, visible)).toBe(false);
  });
});

describe("local mode", () => {
  const local = host(false);

  it("shows an admin session everything and a member every conversation of the bots they see", () => {
    expect(local.viewerFor(everyPermission)).toEqual({ kind: "all" });
    expect(local.viewerFor(ana)).toEqual({ kind: "member", email: "ana@acme.test" });
    expect(reads(local, ana)).toEqual(["helper-main", "ana-chat", "diego-chat", "gone-chat"]);
    expect(local.visibleTo(local.viewerFor(ana)).filtersThreads).toBe(false);
  });
});
