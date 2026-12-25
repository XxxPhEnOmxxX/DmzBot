import { beforeEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => [] as Array<[string, RequestInit | undefined]>);
const answers = vi.hoisted(() => ({ next: [] as unknown[] }));
vi.mock("@/state/store", () => ({
  api: vi.fn(async (path: string, init?: RequestInit) => {
    calls.push([path, init]);
    const answer = answers.next.shift();
    if (answer instanceof Error) throw answer;
    return answer;
  }),
}));

import { appResourceOf, loadGrants, releasedTo, resetGrants, saveRelease, snapshotGrants } from "./resource-grants";

beforeEach(() => {
  calls.length = 0;
  answers.next = [];
  resetGrants();
});

describe("who may use each resource, on the screens", () => {
  it("reads every release once and says who a resource is released to", async () => {
    answers.next = [{ grants: { "mcp:crm": { all: true, bots: [] }, "app:gmail": { all: false, bots: ["a"] } } }];
    await loadGrants();
    const { grants } = snapshotGrants();
    expect(releasedTo(grants, "mcp:crm", "b")).toBe(true);
    expect(releasedTo(grants, "app:gmail", "a")).toBe(true);
    expect(releasedTo(grants, "app:gmail", "b")).toBe(false);
    expect(releasedTo(grants, "mcp:erp", "a")).toBe(false);
  });

  it("counts a bot the server says gets it through a group", async () => {
    answers.next = [{ grants: {} }, { resource: "mcp:crm", all: false, bots: [], groups: ["g"], through: ["b"] }];
    await loadGrants();
    await saveRelease("mcp:crm", { scope: "bots", bots: [], groups: ["g"] });
    expect(releasedTo(snapshotGrants().grants, "mcp:crm", "b")).toBe(true);
    expect(snapshotGrants().grants!["mcp:crm"]).toMatchObject({ groups: ["g"], through: ["b"] });
  });

  it("sends the choice, keeps what the server answered and passes on when a withdrawal takes effect", async () => {
    answers.next = [{ grants: {} }, { resource: "mcp:crm", all: false, bots: ["a"], takesEffect: "next-turn" }];
    await loadGrants();
    expect(await saveRelease("mcp:crm", { scope: "bots", bots: ["a"] })).toEqual({ takesEffect: "next-turn" });
    expect(calls[1]).toEqual(["/api/resource-grants/mcp/crm", { method: "PUT", body: JSON.stringify({ scope: "bots", bots: ["a"] }) }]);
    expect(releasedTo(snapshotGrants().grants, "mcp:crm", "a")).toBe(true);
  });

  it("says when the releases could not be read, and takes nothing as released", async () => {
    answers.next = [new Error("down")];
    await loadGrants();
    expect(snapshotGrants()).toMatchObject({ error: true, grants: null });
    expect(releasedTo(snapshotGrants().grants, "mcp:crm", "a")).toBe(false);
  });

  it("names an app's resource the way the server does", () => {
    expect(appResourceOf("x")).toBe("app:twitter");
    expect(appResourceOf("Gmail")).toBe("app:gmail");
  });
});
