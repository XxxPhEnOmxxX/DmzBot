// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from "vitest";

const serverFetch = vi.hoisted(() => vi.fn<() => Promise<Response>>());
vi.mock("../lib/relay-server", () => ({ serverFetch }));
const { api } = await import("./api");
const { readDraft, saveDraft } = await import("../lib/flow-draft-store");

beforeEach(() => { localStorage.clear(); saveDraft("p_ada", "ch_1", [[{ remove: "in" }]]); serverFetch.mockReset().mockImplementation(async () => new Response("{}")); });

it("signing out takes the channel drafts out of this browser, also when the server cannot be reached", async () => {
  serverFetch.mockRejectedValue(new Error("offline"));
  await expect(api("/api/auth/logout", { method: "POST" })).rejects.toThrow("offline");
  expect(readDraft("p_ada", "ch_1")).toEqual([]);
});

it("no other request touches them", async () => {
  await api("/api/event-channels/ch_1", { method: "PUT", body: "{}" });
  await api("/api/auth/session");
  expect(readDraft("p_ada", "ch_1")).toHaveLength(1);
});
