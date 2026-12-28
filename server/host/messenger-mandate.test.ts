// A link that answers whoever is unknown is work of whoever opened it: it stops once they may not have it (ADR 0021).
import { DatabaseSync } from "node:sqlite";
import { beforeEach, expect, it } from "vitest";

import type { Permission } from "../../shared/identity/permissions.ts";
import type { Mandate } from "../../shared/mandate.ts";
import { personKeyOf } from "../person-key.ts";
import { createAutomationAuthority } from "./automation-authority.ts";
import type { AutomationEvent } from "./automation-notices.ts";
import { createMessengerMandate } from "./messenger-mandate.ts";

const ANA = personKeyOf("ana"), DIEGO = personKeyOf("diego");
const MANDATE: Mandate = { classes: ["write"], native: "refused", outside: "refuse" };
const open = { id: "open", channel: "office", to: { bot: "bot" }, permissions: ["reply-direct" as const], strangers: true, mandate: MANDATE as Mandate | null, mandateBy: "ana" as string | null, start: null, default: true, idleHours: null };

let links: Array<typeof open>, may: Map<string, Set<Permission>>, told: AutomationEvent[], db: DatabaseSync;
const make = () => {
  const authority = createAutomationAuthority({ people: { permissionsOf: (key) => may.get(key) ?? null }, level: () => "chat", report: (event) => { told.push(event); } });
  return { authority, mandate: createMessengerMandate({ messengers: { channels: () => [{ id: "office", name: "Office" }] as never, linksOf: () => links }, authority, db }) };
};
beforeEach(() => {
  links = [{ ...open }, { ...open, id: "shut", to: { bot: "other" }, strangers: false }];
  may = new Map([[ANA, new Set<Permission>(["connectors.manage"])], [DIEGO, new Set<Permission>(["connectors.manage"])]]);
  told = [];
  db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE pauses (link TEXT PRIMARY KEY, why TEXT NOT NULL, at INTEGER NOT NULL) STRICT");
});

it("is one automation for each open link, with its own mandate, of whoever gave it", () => {
  const { authority, mandate } = make();
  expect(authority.items()).toEqual([{ kind: "messenger", item: { id: "open", name: "Office", botId: "bot", createdBy: ANA, enabled: true } }]);
  expect(mandate.standing("open")).toEqual({ mandate: MANDATE, by: ANA });
  expect([mandate.standing("shut"), mandate.standing("else")]).toEqual([undefined, undefined]);
  expect([mandate.responsible("open"), mandate.responsible("shut")]).toEqual([ANA, null]);
  expect([mandate.takes("open"), mandate.takes("shut")]).toEqual([true, false]);
});

it("stops when its responsible may no longer open it, says so once, a restart included, and goes on when they may again", () => {
  const { mandate } = make();
  may.get(ANA)!.clear();
  expect(mandate.responsible("open"), "from that very moment").toBeNull();
  expect([mandate.takes("open"), mandate.takes("open"), make().mandate.takes("open")]).toEqual([false, false, false]);
  expect(told).toEqual([{ type: "paused", items: [{ kind: "messenger", id: "open", name: "Office", botId: "bot", author: ANA, reason: "author-lacks-permission" }] }]);
  may.get(ANA)!.add("connectors.manage");
  expect(mandate.takes("open")).toBe(true);
  expect(told.map(({ type }) => type)).toEqual(["paused", "resumed"]);
});

it("goes on in the name of whoever opens it again", () => {
  const { mandate } = make();
  may.delete(ANA);
  expect(mandate.takes("open")).toBe(false);
  links[0]!.mandateBy = "diego";
  expect([mandate.takes("open"), mandate.responsible("open")]).toEqual([true, DIEGO]);
});
