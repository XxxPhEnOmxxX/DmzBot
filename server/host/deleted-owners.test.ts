import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { VisibleSet, type Viewer } from "../bot-visibility.ts";
import type { DecisionRow } from "../decision-log.ts";
import type { RequestAuth } from "../request-auth.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import type { StoreChange } from "../store.ts";
import { createPrivateRecords } from "./private-records.ts";
import { createDeletedOwners, KEPT_CONVERSATIONS } from "./deleted-owners.ts";

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "dmz-deleted-owners-")); });
afterEach(async () => { await removeTempDir(dir); });

function open(kept?: number) {
  const listeners: ((change: StoreChange) => void)[] = [];
  const store = { threadsGoing: (_ids: readonly string[]) => {}, onChange: (listener: (change: StoreChange) => void) => { listeners.push(listener); return () => {}; } };
  const owners = createDeletedOwners({ dataDir: dir, nobody: "p_nobody", privateTo: (id) => (id.startsWith("ana") ? "p_ana" : id.startsWith("rui") ? "p_rui" : id.startsWith("lost") ? "p_nobody" : null),
    roomOf: () => undefined, roomExists: () => false, hasRoutine: () => false, roomViewers: () => [], isActive: () => true, kept });
  owners.install(store);
  const remove = (threadId: string, botId: string | undefined = "bot") => {
    store.threadsGoing([threadId]);
    for (const listener of listeners) listener({ type: "thread.deleted", threadId, ...(botId ? { botId } : {}) });
  };
  return { owners, store, remove };
}

describe("whose a deleted conversation was", () => {
  it("is kept for a person's own alone, and only once it is really gone", () => {
    const { owners, store, remove } = open();
    remove("ana-1");
    remove("lost-1");
    remove("shared-1");
    remove("ana-of-a-deleted-bot", "");
    remove("ana-of-a-deleted-bot-too", undefined);
    store.threadsGoing(["ana-that-stayed"]);
    expect(owners.personOf("ana-1")).toBe("p_ana");
    // A whole deleted bot's conversation is kept too (2026-12-18-07): the one who made it still reads its audit lines.
    expect(owners.personOf("ana-of-a-deleted-bot")).toBe("p_ana");
    expect(owners.personOf("ana-of-a-deleted-bot-too")).toBe("p_ana");
    for (const id of ["lost-1", "shared-1", "ana-that-stayed"]) expect(owners.personOf(id)).toBeNull();
  });

  it("keeps the newest alone, up to its limit, across a restart", async () => {
    expect(KEPT_CONVERSATIONS).toBe(10_000);
    const first = open(2);
    for (const id of ["ana-1", "ana-2", "ana-3"]) first.remove(id);
    await vi.waitFor(() => expect(Object.keys(JSON.parse(readFileSync(join(dir, "deleted-conversations.json"), "utf8")) as object)).toEqual(["ana-2", "ana-3"]));
    expect(open(2).owners.personOf("ana-3")).toBe("p_ana");
  });

  it("reads a damaged file as nobody's", () => {
    writeFileSync(join(dir, "deleted-conversations.json"), "{");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(open().owners.personOf("ana-1")).toBeNull();
    vi.restoreAllMocks();
  });

  it("a deleted bot's audit line is read whole by the person whose conversation it was, and masked to everyone else", () => {
    const RUI = "rui@acme.test", ANA = "ana@acme.test", RUI_KEY = "p_rui", ANA_KEY = "p_ana";
    const { owners, remove } = open();
    // The bot and Rui's conversation are deleted together: the delete names no bot that stays.
    remove("rui-chat-of-gone-bot", "");
    const sets = new Map<string, VisibleSet>();
    const records = createPrivateRecords({
      visibleFor: (auth) => {
        const email = auth.kind === "session" ? auth.session.email ?? "" : "";
        const person = email === RUI ? RUI_KEY : ANA_KEY;
        if (!sets.has(email)) sets.set(email, new VisibleSet([], [], { kind: "all", email } as Viewer, undefined, owners.audiences({ of: () => undefined, person })));
        return sets.get(email)!;
      },
      botExists: () => false,
      routine: () => undefined,
    });
    const as = (email: string) => ({ kind: "session", scopes: ["admin", "client"], session: { id: `s-${email}`, email } }) as unknown as RequestAuth;
    const line = { at: "2026-12-18T10:00:00.000Z", threadId: "rui-chat-of-gone-bot", botId: "gone-bot", botName: "Gone", tool: "mcp__composio__SEND", summary: "send a mail to Bob", summaryCode: "notice.ran",
      summaryParams: { to: "Bob" }, rule: "composio", requestId: "req-1", decision: "user-approved", source: "user" } as DecisionRow;
    expect(records.decisionRow(as(RUI))(line), "Rui, who made it, reads the line whole").toBe(line);
    const seen = records.decisionRow(as(ANA))(line);
    expect(seen).toMatchObject({ botId: "private", threadId: "" });
    for (const key of ["rule", "summary", "summaryCode", "summaryParams", "requestId"]) expect(seen, key).not.toHaveProperty(key);
  });
});
