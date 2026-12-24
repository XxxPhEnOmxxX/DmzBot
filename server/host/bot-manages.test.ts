import { afterEach, describe, expect, it } from "vitest";

import { personKey } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { readBotResponsibilityWith, respondsForBot } from "../bot-responsibility.ts";
import { mayManageBot } from "./bot-manages.ts";

const session = { identityPerson: "gina-id", email: "gina@example.test" };
const gina = personKey(session as never);
const auth = (permissions: string[] = []) => ({ kind: "session", session, principal: { permissions: new Set(permissions) } }) as unknown as RequestAuth;
const bots: Record<string, { unitId?: string; defaultBot?: object }> = { branch: { unitId: "u1" }, loose: {}, personal: { unitId: "u1", defaultBot: { person: "p_x" } } };
afterEach(() => readBotResponsibilityWith(() => undefined, () => false));
const wire = () => readBotResponsibilityWith((id) => bots[id], (person, unitId) => person === gina && unitId === "u1");

describe("who manages a bot", () => {
  it("is the responsible of the bot's group, for that bot only", () => {
    wire();
    expect(respondsForBot(gina, "branch")).toBe(true);
    expect(mayManageBot(auth(), "branch")).toBe(true);
    for (const id of ["loose", "personal", "gone"]) expect(mayManageBot(auth(), id)).toBe(false);
    expect(respondsForBot("p_other", "branch")).toBe(false);
    expect(respondsForBot(undefined, "branch")).toBe(false);
  });

  it("stays whoever manages bots, for every bot", () => {
    wire();
    expect(mayManageBot(auth(["bots.manage"]), "loose")).toBe(true);
  });

  it("asks the structure nothing for a bot in no group, which is every bot until one is put in one", () => {
    let asked = 0;
    readBotResponsibilityWith((id) => bots[id], () => (asked++, true));
    respondsForBot(gina, "loose");
    respondsForBot(gina, "personal");
    expect(asked).toBe(0);
  });
});
