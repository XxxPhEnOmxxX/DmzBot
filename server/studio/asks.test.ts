import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { StudioAsk } from "../../shared/studio-asks.ts";
import type { StoreChange } from "../store.ts";
import { createAskList, createStudioAsks, groupAsk, releaseAsk, serveGroupAsks, serveReleaseAsks } from "./asks.ts";

let folder: string, file: string, listeners: ((change: StoreChange) => void)[], states: Record<string, "closed" | null>;
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), "dmz-asks-")); file = join(folder, "asks.json"); listeners = []; states = {}; });
afterEach(() => rmSync(folder, { recursive: true, force: true }));

const make = () => createAskList({
  file, onChange: (listener) => void listeners.push(listener),
  pending: async ({ threadId, requestId }) => (requestId in states ? states[requestId]! : ({ threadId, requestId, reason: "", nodes: [], preview: null }) satisfies StudioAsk),
});
const posted = (requestId: string, card: object = {}) => {
  for (const listener of listeners) listener({ type: "message", threadId: "t", message: { card: { requestId, studioRequest: { requestId }, ...card } } } as unknown as StoreChange);
};
const ids = async (list: ReturnType<typeof make>) => (await list.of("p")).map(({ requestId }) => requestId);

describe("the requests that wait, for the map", () => {
  it("keeps the cards of the tool that wait, once each, also across a restart", async () => {
    const list = make();
    posted("a"); posted("a"); posted("done", { answered: "allow" }); posted("gone", { expired: true }); posted("other", { studioRequest: undefined });
    expect(await ids(list)).toEqual(["a"]);
    listeners = [];
    expect(await ids(make())).toEqual(["a"]);
  });

  it("forgets what is over, and keeps what is only not this person's", async () => {
    const list = make();
    posted("a"); posted("b");
    states = { a: "closed", b: null };
    expect(await ids(list)).toEqual([]);
    states = {};
    expect(await ids(list)).toEqual(["b"]);
  });

  it("keeps the groups cards too, read by who answers for them", async () => {
    const list = make();
    posted("g", { studioRequest: undefined, orgRequest: { requestId: "g" } });
    expect(await ids(list)).toEqual(["g"]);
    const ask = { threadId: "t", requestId: "g", person: "p" };
    expect(await groupAsk(ask)).toBeNull();
    serveGroupAsks(async () => "closed");
    expect(await groupAsk(ask)).toBe("closed");
  });

  it("keeps of mcp_server the cards that give access alone, read by the chat's host", async () => {
    const list = make(), mcp = (requestId: string, action: string) => posted(requestId, { studioRequest: undefined, mcpRequest: { requestId, action } });
    mcp("r", "release"); mcp("a", "release_address"); mcp("e", "enable"); mcp("c", "classify");
    expect(await ids(list)).toEqual(["r", "a"]);
    const ask = { threadId: "t", requestId: "r", person: "p" };
    expect(await releaseAsk(ask)).toBeNull();
    serveReleaseAsks(async () => "closed");
    expect(await releaseAsk(ask)).toBe("closed");
  });

  it("starts empty from a file it cannot read", async () => {
    writeFileSync(file, "{ not json");
    expect(await ids(make())).toEqual([]);
  });

  it("answers nothing until the tool hands them in", async () => {
    const asks = createStudioAsks(), list = make();
    expect(await asks.of("p")).toEqual([]);
    posted("a");
    asks.serve((person) => list.of(person));
    expect(await asks.of("p")).toMatchObject([{ requestId: "a" }]);
  });
});
