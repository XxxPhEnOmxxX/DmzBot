// What the owner's gate takes out of a shared bot's activity and memory journal (2026-12-17-09): nothing of another
// person's conversation is listed to the owner, and none of its changes can be undone by them.
import type { IncomingMessage, ServerResponse } from "node:http";
import { describe, expect, it } from "vitest";

import { personKey } from "../person-key.ts";
import type { VisibleSet } from "../bot-visibility.ts";
import { json } from "../harness/http.ts";
import { flushMemoryJournal, journalTurnWrite, readMemoryJournal } from "../memory-journal.ts";
import { writeMemoryDoc } from "../memory-store.ts";
import type { RequestAuth } from "../request-auth.ts";
import { ensureWorkspace } from "../workspace.ts";
import { createBotOwnerGate } from "./bot-owner-gate.ts";

const session = { identityPerson: "ana-id", email: "ana@example.com" };
const ana = { kind: "session", session, principal: { permissions: new Set() } } as unknown as RequestAuth;
const visible = { hides: (threadId: string) => threadId === "bia-chat" } as unknown as VisibleSet;
const botId = `owned-${process.pid}`;
const gate = createBotOwnerGate({ bot: () => ({ createdBy: personKey(session as never) }) });
const request = (path: string) => ({ url: path }) as IncomingMessage;

function answered(path: string, body: unknown): unknown {
  let sent = "";
  const res = { writeHead: () => undefined, end: (data: string) => { sent = data; } } as unknown as ServerResponse;
  expect(gate(request(path), res, ana, "GET", path, visible)).toBeNull();
  json(res, 200, body);
  return JSON.parse(sent);
}

describe("the owner of a shared bot", () => {
  it("is listed nothing of another person's conversation", () => {
    const rows = [{ threadId: "ana-chat" }, { threadId: "bia-chat" }, { at: "no conversation" }];
    expect(answered(`/api/bots/${botId}/activity`, { rows })).toEqual({ rows: [rows[0], rows[2]] });
    const entries = [{ path: "MEMORY.md", threadId: "bia-chat" }, { path: "memory/threads/bia-chat.md" }, { path: "MEMORY.md" }];
    expect(answered(`/api/bots/${botId}/memory/journal`, { entries })).toEqual({ entries: [entries[2]] });
  });

  it("cannot undo what another person's conversation changed", async () => {
    ensureWorkspace(botId);
    const changed = async (threadId: string, text: string) => {
      journalTurnWrite(botId, "MEMORY.md", threadId, () => writeMemoryDoc(botId, "MEMORY.md", text));
      await flushMemoryJournal(botId);
      return readMemoryJournal(botId, 1)[0]!.id;
    };
    const mine = await changed("ana-chat", "from ana");
    const theirs = await changed("bia-chat", "from bia");
    const undo = (id: string) => { const path = `/api/bots/${botId}/memory/journal/${id}/revert`; return () => gate(request(path), undefined, ana, "POST", path, visible); };
    expect(undo(theirs)).toThrow("no such memory change");
    expect(undo(mine)()).toBeNull();
  });
});
