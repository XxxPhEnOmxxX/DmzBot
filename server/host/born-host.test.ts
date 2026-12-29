import { describe, expect, it } from "vitest";

import type { Permission } from "../../shared/identity/permissions.ts";
import type { BotRecord } from "../store.ts";
import { createBornHost, type BornHostDeps } from "./born-host.ts";

const ADA = "p_ada", CAIO = "p_caio";
const lead = { id: "lead", createdBy: ADA, connections: ["pages", "browser"] } as BotRecord;
const draft = { id: "new", createdBy: ADA } as BotRecord;
const host = (more: Partial<BornHostDeps> = {}) => createBornHost({
  bot: (id) => (id === "lead" ? lead : null), requester: () => ADA, automation: () => null,
  holds: () => false, responds: () => false, profileOff: () => [], ...more,
});
const born = (more?: Partial<BornHostDeps>) => host(more)("lead", "t1", ["pages", "browser"], draft);
const reasons = (answer: ReturnType<typeof born>) => answer.missing.map((one) => `${one.item}:${one.because}`);

describe("whose authority a bot created by a bot is born under", () => {
  it("is the turn's person's, standing toward the new bot", () => {
    expect(born().connected).toEqual(["pages", "browser"]);
    expect(reasons(born({ requester: () => CAIO }))).toEqual(["pages:edits", "browser:browser"]);
    expect(born({ requester: () => CAIO, holds: (_person, permission: Permission) => permission === "bots.manage" }).connected).toEqual(["pages", "browser"]);
  });

  it("is nobody's when the turn has no one person, as in a room where two wrote", () => {
    expect(born({ requester: () => null }).connected).toEqual([]);
  });

  it("is the responsible's in an automation, and only with access given", () => {
    const automation = (givesAccess: boolean) => ({ requester: () => null, automation: () => ({ responsible: ADA, givesAccess }) });
    expect(born(automation(true)).connected).toEqual(["pages", "browser"]);
    expect(reasons(born(automation(false)))).toEqual(["pages:automation", "browser:automation"]);
  });

  it("gives nothing when the creator is gone", () => {
    expect(born({ bot: () => null }).connected).toEqual([]);
  });
});
