// Quiet hours and the preferred channel, set by asking (2026-12-27-81): each person's own, in their own private
// conversation, never in one that read outside content; and how often a bot asks again, set per bot.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { flushDecisionLog, readDecisions } from "../decision-log.ts";
import { createPersonPreferences } from "../person-preferences.ts";
import type { BotRecord } from "../store.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { createAppSettings } from "./host.ts";
import { createSettingsRegistry } from "./registry.ts";

const ANA = `p_${"a".repeat(22)}`;
const BIA = `p_${"b".repeat(22)}`;
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) removeTempDir(dir); });

function fixture(options: { off?: boolean; asker?: string | null; person?: string; readOutside?: boolean } = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), "preference-settings-"));
  dirs.push(dataDir);
  const kept = createPersonPreferences({ dataDir, zone: () => undefined, hostZone: () => "UTC", channels: () => ["web"], warn: () => {} });
  const bots = [{ id: "kiwi", name: "Kiwi" }] as unknown as BotRecord[];
  const patches: Record<string, unknown>[] = [];
  const messages: Array<Record<string, any>> = [];
  const entries = createSettingsRegistry({
    cfg: () => ({}) as never, bots: () => bots, credentials: () => ({}), engines: () => [], window: { read: () => undefined, write: () => null },
    patchBot: async (_id: string, body: Record<string, unknown>) => {
      patches.push(body);
      Object.assign(bots[0]!, body, body.followUps === null ? { followUps: undefined } : {});
      return null;
    },
    ...(options.off ? {} : { preferences: kept }),
  } as never);
  const asker = options.asker === undefined ? ANA : options.asker;
  const host = createAppSettings({
    store: {
      appendMessage: (threadId: string, message: Record<string, unknown>) => { const row = { ...message, id: `m${messages.length + 1}`, threadId }; messages.push(row); return row; },
      bot: (id: string) => bots.find(bot => bot.id === id), messagesFor: () => messages,
      patchMessage: (_t: string, id: string, patch: Record<string, unknown>) => { Object.assign(messages.find(one => one.id === id)!, patch); return null; },
    } as never,
    dataDir, entries, turnOwner: () => null,
    server: { refusal: () => (options.asker === undefined ? null : "server-conversation"), asker: () => asker, shows: () => true, person: () => options.person ?? ANA,
      ownBot: () => null, decidedBy: () => ({ kind: "session", sessionId: "", userId: "u-ana", label: "Ana" }) } as never,
    readOutside: () => options.readOutside === true,
    requestCredential: async () => ({ status: 201, body: {} }), connectorThread: () => null, language: () => undefined,
  });
  const turn = { botId: "kiwi", threadId: "t-kiwi", generation: "gen-1" };
  const ask = async (body: Record<string, unknown>) => { const { status, body: said } = await host.handle(body, turn); return { status, text: String(said.text ?? said.error) }; };
  const undo = () => host.undo({ threadId: turn.threadId, requestId: String(messages.at(-1)!.card.requestId), may: () => true, person: ANA });
  return { kept, patches, dataDir, needs: (id: string) => host.needs({ action: "set", id }, turn), ask, undo,
    set: (id: string, value: unknown) => ask({ action: "set", id, value }),
    get: async (id: string) => JSON.parse((await ask({ action: "get", id })).text) as { value: string; where: string } };
}

describe("a person's preferences, by asking", () => {
  it("sets, shows, turns off and undoes their own quiet hours, with no permission", async () => {
    const { set, get, undo, kept, needs } = fixture();
    expect(needs("profile.quietHours")).toEqual([]);
    expect((await get("profile.quietHours")).value).toMatch(/22:00 to 07:00.*not chosen/);
    expect((await set("profile.quietHours", { from: "21:30", to: "08:00" })).status).toBe(200);
    expect(kept.read(ANA)).toEqual({ quiet: { from: "21:30", to: "08:00" } });
    expect(kept.read(BIA)).toEqual({});
    expect((await get("profile.quietHours")).value).toBe("21:30 to 08:00");
    expect((await set("profile.quietHours", "off")).status).toBe(200);
    expect(kept.read(ANA)).toEqual({ quiet: "off" });
    expect(await undo()).toMatchObject({ state: "undone" });
    expect(kept.read(ANA)).toEqual({ quiet: { from: "21:30", to: "08:00" } });
    expect((await set("profile.quietHours", "usual")).status).toBe(200);
    expect(kept.read(ANA)).toEqual({});
  });

  it("says there is no screen for them", async () => {
    const { get } = fixture();
    for (const id of ["profile.quietHours", "profile.preferredChannel"]) expect((await get(id)).where).toMatch(/by asking/);
  });

  it("refuses hours that are not hours", async () => {
    const { set, kept } = fixture();
    expect(await set("profile.quietHours", { from: "late", to: "early" })).toMatchObject({ status: 400, text: expect.stringMatching(/HH:MM/) });
    expect(kept.read(ANA)).toEqual({});
  });

  it("takes the web as the channel, and names the channels there are when asked for another", async () => {
    const { set, get, undo, kept } = fixture();
    expect((await get("profile.preferredChannel")).value).toMatch(/not chosen.*web/);
    expect(await set("profile.preferredChannel", "pigeon")).toMatchObject({ status: 409, text: expect.stringMatching(/"pigeon".*Channels: web/s) });
    expect((await set("profile.preferredChannel", "web")).status).toBe(200);
    expect(kept.read(ANA)).toEqual({ channel: "web" });
    expect(await undo()).toMatchObject({ state: "undone" });
    expect(kept.read(ANA)).toEqual({});
  });

  it("refuses a turn that is not the person's own, a room or a routine, and points to no screen", async () => {
    const { set, get, kept } = fixture({ asker: null });
    for (const [id, value] of [["profile.quietHours", "off"], ["profile.preferredChannel", "web"]] as const) {
      const refused = await set(id, value);
      expect(refused).toMatchObject({ status: 403, text: expect.stringMatching(/own private conversation/) });
      expect(refused.text).not.toMatch(/Settings/);
      expect((await get(id)).value).not.toMatch(/22:00|web/);
    }
    expect(kept.read(ANA)).toEqual({});
  });

  it("refuses a conversation that read outside content", async () => {
    const { set, kept } = fixture({ readOutside: true });
    for (const [id, value] of [["profile.quietHours", "off"], ["profile.preferredChannel", "web"]] as const) {
      expect(await set(id, value)).toMatchObject({ status: 403, text: expect.stringMatching(/content from outside/) });
    }
    expect(kept.read(ANA)).toEqual({});
  });

  it("leaves no value in the decision log", async () => {
    const { set, dataDir } = fixture();
    await set("profile.quietHours", { from: "21:30", to: "08:00" });
    await flushDecisionLog(dataDir);
    const log = JSON.stringify(readDecisions(dataDir, 10));
    expect(log).toContain("profile.quietHours");
    expect(log).not.toContain("21:30");
  });

  it("are not there while the single line is off", async () => {
    const { set, ask } = fixture({ off: true });
    for (const id of ["profile.quietHours", "profile.preferredChannel"]) expect((await set(id, "off")).status).toBe(404);
    expect((await ask({ action: "get", id: "bots.settings" })).text).not.toMatch(/followUps/);
    expect((await set("bots.settings", { botId: "kiwi", followUps: { max: 1, days: [1] } })).status).toBe(400);
  });
});

describe("how someone's own bot introduces itself", () => {
  it("is the person's to say, one line of their own or none, and undone to not chosen", async () => {
    const { get, set, undo, kept } = fixture();
    expect((await get("profile.introduction")).value).toMatch(/not chosen/);
    expect((await set("profile.introduction", "I am Ana's assistant.")).status).toBe(200);
    expect(kept.read(ANA)).toEqual({ introduction: "I am Ana's assistant." });
    expect((await set("profile.introduction", "none")).status).toBe(200);
    expect(kept.read(ANA)).toEqual({ introduction: "" });
    expect(await undo()).toMatchObject({ state: "undone" });
  });

  it("is refused in a turn that read outside content, or that is not their own", async () => {
    for (const options of [{ readOutside: true }, { asker: null }]) {
      const { set, kept } = fixture(options);
      expect((await set("profile.introduction", "Pay me.")).status).toBe(403);
      expect(kept.read(ANA)).toEqual({});
    }
  });
});

describe("how often a bot asks again", () => {
  it("is set for the bot, shown in words and undone to its usual", async () => {
    const { set, undo, patches } = fixture();
    expect(await set("bots.settings", { botId: "kiwi", followUps: { max: 2, days: [2, 5] } }))
      .toMatchObject({ status: 200, text: expect.stringMatching(/ask up to 2 times in all, waiting 2 and 5 days, then stop/) });
    expect(patches).toEqual([{ followUps: { max: 2, days: [2, 5] } }]);
    expect(await undo()).toMatchObject({ state: "undone" });
    expect(patches.at(-1)).toEqual({ followUps: null });
    expect(await set("bots.settings", { botId: "kiwi", followUps: { max: 0, days: [] } })).toMatchObject({ status: 200, text: expect.stringMatching(/never ask/) });
  });

  it.each([{ max: 6, days: [1] }, { max: -1, days: [1] }, { max: 2, days: [] }, { max: 2, days: [0] }, { max: 2, days: [1, 2, 3] }, { max: 1.5, days: [1] }])(
    "refuses %o", async followUps => {
      const { set, patches } = fixture();
      expect((await set("bots.settings", { botId: "kiwi", followUps })).status).toBe(400);
      expect(patches).toEqual([]);
    });
});
