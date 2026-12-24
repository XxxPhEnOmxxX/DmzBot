// The agents' internet access (2026-12-14-28): the list of destinations a person edits, the page of reached
// destinations and how each one names its bot and who asked. The contracts are the spec's, with the trail B decisions
// (docs/changes/decisions.md#contratos-da-trilha-b-da-05).
import { beforeEach, describe, expect, it } from "vitest";

import { setLocale } from "@/lib/i18n";
import {
  botLabel, destinationText, networkAllowPatch, personLabel, REACHED_PAGE_SIZE, reachedPath, reachedReducer, withDestination, withoutDestination,
  type ReachedDestination, type ReachedState,
} from "./agent-network-state";

beforeEach(() => setLocale("en"));

const reached = (host: string, over: Partial<ReachedDestination> = {}): ReachedDestination =>
  ({ host, port: 443, bot: "payroll", person: "p_AdaZyXwVuTsRqPoNmLkJiH", count: 1, lastAt: "2026-12-14T10:00:00.000Z", ...over });

describe("adding a destination", () => {
  it("adds it trimmed, at the end", () => {
    expect(withDestination(["api.example.test"], "  *.example.test ")).toEqual({ list: ["api.example.test", "*.example.test"] });
  });
  it("refuses an empty one", () => {
    expect(withDestination([], "   ")).toEqual({ error: "empty" });
  });
  it("refuses one already on the list, whatever its case", () => {
    expect(withDestination(["api.example.test"], "API.Example.test")).toEqual({ error: "duplicate" });
  });
  it("leaves the checking of what a destination is to the server", () => {
    expect(withDestination([], "not a destination")).toEqual({ list: ["not a destination"] });
  });
});

describe("removing a destination", () => {
  it("takes only that one", () => {
    expect(withoutDestination(["a.example.test", "b.example.test"], "a.example.test")).toEqual(["b.example.test"]);
  });
});

describe("the bot's list, as sent", () => {
  it("sends the list while it has destinations", () => {
    expect(networkAllowPatch(["api.example.test"])).toEqual({ networkAllow: ["api.example.test"] });
  });
  it("takes the list away when it is empty, so the server's policy applies; [] is never sent", () => {
    expect(networkAllowPatch([])).toEqual({ networkAllow: null });
  });
});

describe("a reached destination, in words", () => {
  it("names the host and the port", () => {
    expect(destinationText({ host: "api.example.test", port: 8443 })).toBe("api.example.test:8443");
  });
  it("brackets an IPv6 address", () => {
    expect(destinationText({ host: "2001:db8::1", port: 443 })).toBe("[2001:db8::1]:443");
  });
  it("names who asked by their key, and someone off the list as such", () => {
    const people = [{ key: "p_AdaZyXwVuTsRqPoNmLkJiH", name: "Ada" }];
    expect(personLabel("p_AdaZyXwVuTsRqPoNmLkJiH", people)).toBe("Ada");
    expect(personLabel("p_GoneZyXwVuTsRqPoNmLkJ", people)).toBe("Someone not on the list");
    expect(personLabel(null, people)).toBeNull();
  });
  it("names the bot, and a bot this person cannot see as such", () => {
    expect(botLabel("payroll", [{ id: "payroll", name: "Payroll" }])).toBe("Payroll");
    expect(botLabel("hidden", [{ id: "payroll", name: "Payroll" }])).toBe("A bot not on your list");
  });
});

describe("the page of reached destinations", () => {
  it("asks for 50 at a time, then from the cursor", () => {
    expect(REACHED_PAGE_SIZE).toBe(50);
    expect(reachedPath()).toBe("/api/agent-network/destinations?limit=50");
    expect(reachedPath("c/2 =")).toBe("/api/agent-network/destinations?limit=50&cursor=c%2F2%20%3D");
  });

  const ready = (state: ReachedState) => (state.status === "ready" ? state : null);

  it("starts loading, then shows the first page with its cursor", () => {
    const state = reachedReducer({ status: "loading" }, { type: "loaded", page: { destinations: [reached("a.example.test")], next: "c2" } });
    expect(ready(state)).toEqual({ status: "ready", rows: [reached("a.example.test")], next: "c2", more: "idle" });
  });

  it("fails, and loads again from the start on Try again", () => {
    const failed = reachedReducer({ status: "loading" }, { type: "failed" });
    expect(failed).toEqual({ status: "failed" });
    expect(reachedReducer(failed, { type: "reload" })).toEqual({ status: "loading" });
  });

  it("adds the next page under the first and drops the cursor at the end", () => {
    let state = reachedReducer({ status: "loading" }, { type: "loaded", page: { destinations: [reached("a.example.test")], next: "c2" } });
    state = reachedReducer(state, { type: "more" });
    expect(ready(state)?.more).toBe("loading");
    state = reachedReducer(state, { type: "moreLoaded", page: { destinations: [reached("b.example.test")] } });
    expect(ready(state)?.rows.map((row) => row.host)).toEqual(["a.example.test", "b.example.test"]);
    expect(ready(state)?.next).toBeUndefined();
    expect(ready(state)?.more).toBe("idle");
  });

  it("keeps a row once when a later page repeats it", () => {
    let state = reachedReducer({ status: "loading" }, { type: "loaded", page: { destinations: [reached("a.example.test")], next: "c2" } });
    state = reachedReducer(state, { type: "moreLoaded", page: { destinations: [reached("a.example.test"), reached("b.example.test")] } });
    expect(ready(state)?.rows.map((row) => row.host)).toEqual(["a.example.test", "b.example.test"]);
  });

  it("keeps the rows it has when the next page fails, with the cursor to try again", () => {
    let state = reachedReducer({ status: "loading" }, { type: "loaded", page: { destinations: [reached("a.example.test")], next: "c2" } });
    state = reachedReducer(state, { type: "moreFailed" });
    expect(ready(state)).toEqual({ status: "ready", rows: [reached("a.example.test")], next: "c2", more: "failed" });
  });
});
