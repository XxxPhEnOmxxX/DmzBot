// Who puts a bot in a group (2026-12-13-11 F4): whoever manages the bot and both ends of the move.
import { beforeEach, describe, expect, it } from "vitest";

import { readBotResponsibilityWith } from "../bot-responsibility.ts";
import { personKey } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createBotUnitRoutes } from "./bot-unit.ts";
import { PASS } from "./pass.ts";

const person = (userId: string, permissions: string[] = []) => ({ kind: "session", via: "cookie", session: { id: userId, userId, identityPerson: true }, principal: { permissions: new Set(permissions) } }) as unknown as RequestAuth;
const key = (userId: string) => personKey({ id: "", userId, identityPerson: true });
const admin = person("adm", ["bots.manage"]), gina = person("gina"), mia = person("mia");

type Bot = { id: string; name: string; unitId?: string; unitSubgroups?: boolean; defaultBot?: unknown };
let bots: Record<string, Bot>, released: string[], changes: number, rows: unknown[];
/** Gina answers for "south" and "south-desk", not for "north". */
const hers = (unit: string) => unit.startsWith("south");

beforeEach(() => {
  bots = { free: { id: "free", name: "Livre" }, desk: { id: "desk", name: "Balcão", unitId: "south" }, mine: { id: "mine", name: "DmzBot", defaultBot: { person: "p" } } };
  released = []; changes = 0; rows = [];
  readBotResponsibilityWith((id) => bots[id], (who, unit) => who === key("gina") && hers(unit));
});

async function put(auth: RequestAuth, botId: string, body: unknown) {
  let answer: { status: number; body: Record<string, unknown> } | undefined;
  const route = createBotUnitRoutes({
    bot: (id) => bots[id],
    move: (_who, { id }, { unitId, subgroups }) => {
      if ((bots[id]!.unitId ?? null) !== unitId) released.push(id);
      Object.assign(bots[id]!, { unitId: unitId ?? undefined, unitSubgroups: subgroups || undefined });
    },
    living: (id) => ["south", "south-desk", "north", "empty"].includes(id),
    answered: (id) => id !== "empty",
    managesUnit: (who, unit) => who === key("gina") && hers(unit),
    record: (_auth, row) => rows.push(row),
    changed: () => changes++,
    gains: () => [],
    gainsUnder: () => ({ gains: [], hidden: false }),
  });
  const result = await route({ req: {} as never, res: {} as never, method: "PUT", path: `/api/bots/${botId}/unit`, auth, readBody: async () => body, json: (_res: unknown, status: number, sent: Record<string, unknown>) => { answer = { status, body: sent }; } } as never);
  return result === PASS ? undefined : answer;
}

async function preview(auth: RequestAuth, unit: string, bot?: string) {
  let answer: { status: number; body: Record<string, unknown> } | undefined;
  const route = createBotUnitRoutes({
    bot: (id) => bots[id], living: (id) => ["south", "north"].includes(id), answered: () => true,
    managesUnit: (who, id) => who === key("gina") && hers(id), move: () => {}, record: () => {}, changed: () => {},
    gains: (botId, from, to) => [`${botId}:${from}>${to}`], gainsUnder: (who, moved, parent) => ({ gains: [`${moved} under ${parent}`], hidden: who !== auth }),
  });
  const url = new URL(`http://x/api/org/units/${unit}/gains${bot?.startsWith("?") ? bot : bot ? `?bot=${bot}` : ""}`);
  await route({ req: {} as never, res: {} as never, method: "GET", path: url.pathname, url, auth, readBody: async () => null, json: (_res: unknown, status: number, sent: Record<string, unknown>) => { answer = { status, body: sent }; } } as never);
  return answer;
}

describe("what entering a group brings", () => {
  it("is named to whoever may make that move, and to nobody else", async () => {
    expect(await preview(admin, "south", "free")).toEqual({ status: 200, body: { gains: ["free:null>south"] } });
    expect(await preview(admin, "south")).toEqual({ status: 200, body: { gains: [":null>south"] } });
    expect(await preview(gina, "south", "desk")).toEqual({ status: 200, body: { gains: ["desk:south>south"] } });
    for (const refused of [await preview(mia, "south", "desk"), await preview(gina, "south", "free"), await preview(gina, "south"), await preview(gina, "north", "desk")]) {
      expect(refused).toMatchObject({ status: 403 });
    }
    expect(await preview(admin, "nowhere", "free")).toMatchObject({ status: 404 });
    expect(await preview(admin, "south", "nobody")).toMatchObject({ status: 404 });
  });
});

describe("what moving a whole group brings", () => {
  it("is named to whoever may change the structure, and to nobody else", async () => {
    expect(await preview(person("boss", ["org.manage"]), "south", "?parent=north")).toEqual({ status: 200, body: { gains: ["south under north"], hidden: false } });
    for (const auth of [admin, gina]) expect(await preview(auth, "south", "?parent=north")).toMatchObject({ status: 403 });
    expect(await preview(person("boss", ["org.manage"]), "south", "?parent=nowhere")).toMatchObject({ status: 404 });
  });
});

describe("putting a bot in a group", () => {
  it("is bots.manage's for a bot in no group, and records it", async () => {
    expect(await put(gina, "free", { unitId: "south" })).toMatchObject({ status: 403 });
    expect(await put(admin, "free", { unitId: "south", subgroups: true })).toMatchObject({ status: 200, body: { unitId: "south", subgroups: true } });
    expect([bots.free!.unitId, bots.free!.unitSubgroups, changes]).toEqual(["south", true, 1]);
    expect(rows).toHaveLength(1);
  });

  it("is the responsible's between groups they answer for, and nowhere else", async () => {
    expect(await put(mia, "desk", { unitId: "south-desk" })).toMatchObject({ status: 403 });
    expect(await put(gina, "desk", { unitId: "north" })).toMatchObject({ status: 403 });
    expect(await put(gina, "desk", { unitId: null })).toMatchObject({ status: 403 });
    expect(await put(gina, "desk", { unitId: "south-desk" })).toMatchObject({ status: 200 });
    expect(released).toEqual(["desk"]);
  });

  it("takes the bot out of its group for bots.manage, with its subgroup mark", async () => {
    bots.desk!.unitSubgroups = true;
    expect(await put(admin, "desk", { unitId: null })).toMatchObject({ status: 200 });
    expect([bots.desk!.unitId, bots.desk!.unitSubgroups, released]).toEqual([undefined, undefined, ["desk"]]);
  });

  it("changes only the subgroup mark without releasing the coordinator, and nothing when nothing changes", async () => {
    expect(await put(gina, "desk", { unitId: "south", subgroups: true })).toMatchObject({ status: 200 });
    expect(await put(gina, "desk", { unitId: "south", subgroups: true })).toMatchObject({ status: 200 });
    expect([released, changes, rows.length]).toEqual([[], 1, 1]);
  });

  it("refuses a group nobody answers for (Q769)", async () => {
    expect(await put(admin, "free", { unitId: "empty" })).toMatchObject({ status: 409 });
    expect(changes).toBe(0);
  });

  it("refuses a person's own DmzBot, an unknown bot or group and a bad body", async () => {
    expect(await put(admin, "mine", { unitId: "south" })).toMatchObject({ status: 409 });
    expect(await put(admin, "nobody", { unitId: "south" })).toMatchObject({ status: 404 });
    expect(await put(admin, "free", { unitId: "nowhere" })).toMatchObject({ status: 404 });
    for (const body of [{}, { unitId: 3 }, { unitId: "south", other: 1 }, null]) expect(await put(admin, "free", body)).toMatchObject({ status: 400 });
    expect(changes).toBe(0);
  });
});
