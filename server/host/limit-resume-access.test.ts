// Who continues or releases a usage limit in a conversation they can see, and what of the report a member is told.
import { describe, expect, it } from "vitest";

import { personKey } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createLimitResumeAccess } from "./limit-resume-access.ts";

const session = (email: string, permissions: string[] = []) =>
  ({ kind: "session", principal: { permissions: new Set(permissions) }, session: { email }, scopes: [] }) as unknown as RequestAuth & { kind: "session" };
const ana = session("ana@example.test"), bia = session("bia@example.test"), owner = session("owner@example.test");
const admin = session("admin@example.test", ["providers.manage"]);
const keyOf = (auth: RequestAuth & { kind: "session" }) => personKey(auth.session);

const access = createLimitResumeAccess({
  visibleFor: () => ({ bot: () => true, thread: (threadId) => threadId !== "hidden" }),
  bot: () => ({ createdBy: keyOf(owner) }),
  turnPerson: () => keyOf(ana),
  privateTo: (threadId) => (threadId === "bias-chat" ? keyOf(bia) : null),
});

describe("continuing or releasing a limit", () => {
  it("is for who asked, the bot's owner, the conversation's own person, or providers.manage", () => {
    expect(access.refusal(ana, "bot", "shared")).toBeNull();
    expect(access.refusal(owner, "bot", "shared")).toBeNull();
    expect(access.refusal(admin, "bot", "shared")).toBeNull();
    expect(access.refusal(bia, "bot", "bias-chat")).toBeNull();
    expect(access.refusal(bia, "bot", "shared")).toMatchObject({ status: 403 });
  });

  it("is for nobody who cannot see the conversation", () => {
    for (const auth of [ana, owner, admin]) expect(access.refusal(auth, "bot", "hidden")).toMatchObject({ status: 404 });
  });

  it("tells a member only what is held, under the engine's kind, and an administrator everything", () => {
    const report = { checkedAt: 1, engines: [
      { engine: "claude", name: "Ana's account", driver: "claude" as const, window: "weekly" as const, usedPercent: 100, resetsAt: 2, blocked: true, held: true, windows: [{ window: "weekly" as const, usedPercent: 100, resetsAt: 2 }] },
      { engine: "codex", name: "Codex", driver: "codex" as const, window: "weekly" as const, usedPercent: 40, resetsAt: 3, blocked: false },
    ] };
    expect(access.report(bia, report).engines).toEqual([{ engine: "claude", name: "Claude", driver: "claude", window: "weekly", usedPercent: 100, resetsAt: 2, blocked: true, held: true }]);
    expect(access.report(admin, report)).toBe(report);
  });
});
