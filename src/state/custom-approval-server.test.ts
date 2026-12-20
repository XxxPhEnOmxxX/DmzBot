// In server mode "Custom" goes over HTTP for a person with bots.trust, never through a desktop's own channel, which
// speaks to the desktop's embedded server (2026-12-17-11).
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { IdentityState } from "@/identity/use-identity";
import { persistBotUpdate, persistTaskApproval } from "./store";

let identity: IdentityState = { status: "loading" };
vi.mock("@/identity/use-identity", async (original) => ({ ...(await original<object>()), currentIdentity: () => identity }));
const signedIn = (...permissions: string[]) => ({ status: "server", me: { permissions } }) as unknown as IdentityState;

const request = vi.fn(async () => ({ bot: {} as never }));
const setMode = vi.fn(async () => ({}) as never);
const bridge = { setMode } as never;
const signal = new AbortController().signal;

beforeEach(() => { request.mockClear(); setMode.mockClear(); identity = signedIn("bots.trust"); });

describe("Custom in server mode", () => {
  it("moves a bot over HTTP for who holds bots.trust, into it and out of it", async () => {
    await persistBotUpdate("b", { approvalMode: "custom" }, signal, request, undefined);
    await persistBotUpdate("b", { approvalMode: "ask" }, signal, request, bridge, { approvalMode: "custom" } as never);
    expect(request.mock.calls.map((call) => (call as unknown as [string, RequestInit])[1].body)).toEqual(['{"approvalMode":"custom"}', '{"approvalMode":"ask"}']);
    expect(setMode).not.toHaveBeenCalled();
  });

  it("moves a conversation over HTTP for who holds bots.trust", async () => {
    await persistTaskApproval("b", "t", { approvalMode: "custom" }, undefined, request);
    expect(request).toHaveBeenCalledWith("/api/bots/b/tasks/t", expect.objectContaining({ method: "PATCH", body: '{"approvalMode":"custom"}' }));
  });

  it.each([["without bots.trust", signedIn("bots.manage")], ["before /me answers", { status: "loading" } as IdentityState]])("stays the desktop's %s", async (_, who) => {
    identity = who;
    await expect(persistBotUpdate("b", { approvalMode: "custom" }, signal, request, undefined)).rejects.toThrow();
    await expect(persistTaskApproval("b", "t", { approvalMode: "custom" }, undefined, request)).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
  });
});
