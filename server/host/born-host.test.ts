import { describe, expect, it } from "vitest";

import type { Permission } from "../../shared/identity/permissions.ts";
import { botModel } from "../bot-models.ts";
import type { BotRecord } from "../store.ts";
import { createBornHost, type BornHostDeps } from "./born-host.ts";

const ADA = "p_ada", CAIO = "p_caio";
const lead = { id: "lead", createdBy: ADA, connections: ["pages", "browser"] } as BotRecord;
const draft = { id: "new", createdBy: ADA } as BotRecord;
const host = (more: Partial<BornHostDeps> = {}) => createBornHost({
  bot: (id) => (id === "lead" ? lead : null), requester: () => ADA, automation: () => null,
  holds: () => false, responds: () => false, profileOff: () => [], model: (id) => botModel({}, id),
  company: { granted: () => false, personApps: () => [], ownAppsServe: () => false }, ...more,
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

  it("asks for what the model needs too, and only tells its apps and servers as missing", () => {
    const answer = host()("lead", "t1", ["pages"], draft, "inbox");
    expect(answer.connected).toEqual(["pages"]);
    expect(reasons(answer)).toEqual(["automations:creator", "email:creator", "app:gmail:resource"]);
  });

  it("asks for no app of the creator's without a bot model, which alone names apps", () => {
    const company = { granted: () => false, personApps: () => ["gmail"], ownAppsServe: () => false };
    const answer = host({ company })("lead", "t1", ["pages"], draft);
    expect(answer).toEqual({ connected: ["pages"], missing: [] });
  });

  it("counts an app of the person's own only when it serves the new bot, and never one unwatched without access", () => {
    const company = { granted: () => false, personApps: () => ["gmail"], ownAppsServe: () => true };
    const lacks = (more: Partial<BornHostDeps>) => host({ company, ...more })("lead", "t1", [], draft, "inbox").missing.map((one) => one.item);
    expect(lacks({})).not.toContain("app:gmail");
    expect(lacks({ requester: () => null, automation: () => ({ responsible: ADA, givesAccess: false }) })).toContain("app:gmail");
  });

  it("keeps what the administrator's default closed from all but who manages bots", () => {
    const closed = { defaults: () => ({ browser: false }) };
    expect(reasons(born(closed))).toEqual(["browser:manager-limit"]);
    expect(born({ ...closed, holds: (_person, permission: Permission) => permission === "bots.manage" }).connected).toEqual(["pages", "browser"]);
  });
});
