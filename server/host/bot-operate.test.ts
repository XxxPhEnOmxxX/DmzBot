import { describe, expect, it } from "vitest";

import type { BotAccessLevel } from "../../shared/bot-access.ts";
import type { Viewer, VisibleSet } from "../bot-visibility.ts";
import { createBotOperate, type BotOperateDeps } from "./bot-operate.ts";

/** The rule by a person's key, as the network of a person driving a view asks it (the request's way is the e2e's). */
const rule = (person: { state?: "active" | "disabled"; level?: BotAccessLevel; permissions?: string[]; reads?: boolean } = {}) => createBotOperate({
  people: {
    byKey: (key) => (key === "ana" ? { key, id: "1", name: "Ana", email: "ana@acme.test", state: person.state ?? "active" } : null),
    permissionsOf: () => new Set(person.permissions ?? []),
  } as NonNullable<BotOperateDeps["people"]>,
  viewerFor: () => ({ kind: "all" }),
  visibleTo: (viewer: Viewer) => ({ level: () => (viewer.kind === "member" && viewer.manages ? "edit" : person.level ?? "none"), reads: () => person.reads ?? true }) as unknown as VisibleSet,
});

describe("who operates a bot's browser, by their key", () => {
  it("is an active person who may chat with the bot or edit it", () => {
    for (const level of ["chat", "edit"] as const) expect(rule({ level }).byPerson("ana", "a")).toBe(true);
    for (const level of ["none", "view"] as const) expect(rule({ level }).byPerson("ana", "a")).toBe(false);
    expect(rule({ level: "edit", state: "disabled" }).byPerson("ana", "a")).toBe(false);
    expect(rule({ level: "edit" }).byPerson("nobody", "a")).toBe(false);
  });

  it("counts whoever manages bots as the request's way does: they operate it when they also read its conversations", () => {
    expect(rule({ level: "view", permissions: ["bots.manage"] }).byPerson("ana", "a")).toBe(true);
    expect(rule({ level: "view", permissions: ["bots.manage"], reads: false }).byPerson("ana", "a")).toBe(false);
  });
});
