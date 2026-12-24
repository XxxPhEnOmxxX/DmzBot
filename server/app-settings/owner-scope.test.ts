// What an owner may change by asking is checked at the write, because the registry writes as the computer itself
// (2026-12-17-32): a bot that changed hands, a bot of someone else's, a field that takes a permission.
import { describe, expect, it, vi } from "vitest";

import { readBotResponsibilityWith } from "../bot-responsibility.ts";
import type { BotRecord } from "../store.ts";
import { asPerson, NOT_THEIR_BOT, settingsAs } from "./owner-scope.ts";
import type { RegistryDeps } from "./registry.ts";

const ANA = "p_aaaaaaaaaaaaaaaaaaaaaa", BRUNO = "p_bbbbbbbbbbbbbbbbbbbbbb";

function fixture() {
  const records = [{ id: "hers", createdBy: ANA }, { id: "his", createdBy: BRUNO }] as BotRecord[];
  const ok = () => Promise.resolve(null);
  const raw = { bots: () => records, patchBot: vi.fn(ok), pinBot: vi.fn(ok), call: vi.fn(ok), saveConfig: vi.fn(ok), groupBots: vi.fn(ok), addEngine: vi.fn(ok), removeEngine: vi.fn(ok), reorderBots: vi.fn(ok) };
  return { records, raw, deps: asPerson(raw as unknown as RegistryDeps, () => records, null) };
}
const owning = <T>(run: () => T) => settingsAs.run({ person: ANA, ownOnly: true }, run);

describe("what an owner changes by asking their bot", () => {
  it("reaches their own bots and lists no other", async () => {
    const { deps, raw } = fixture();
    expect(owning(() => deps.bots().map((bot) => bot.id))).toEqual(["hers"]);
    expect(await owning(() => deps.patchBot("hers", { voiceNotes: false }))).toBeNull();
    expect(await owning(() => deps.patchBot("his", { voiceNotes: false }))).toBe(NOT_THEIR_BOT);
    expect(raw.patchBot).toHaveBeenCalledTimes(1);
  });

  it("is refused once the bot is someone else's, however long ago it was asked", async () => {
    const { deps, records, raw } = fixture();
    records[0]!.reportsTo = BRUNO;
    expect(await owning(() => deps.patchBot("hers", { voiceNotes: true }))).toBe(NOT_THEIR_BOT);
    expect(await owning(() => deps.pinBot("hers", true))).toBe(NOT_THEIR_BOT);
    expect(await owning(() => deps.call("skills", "PUT", "/api/bots/hers/skills-library", {}))).toBe(NOT_THEIR_BOT);
    expect(raw.patchBot.mock.calls.length + raw.pinBot.mock.calls.length + raw.call.mock.calls.length).toBe(0);
  });

  it("refuses the whole write when one field takes a permission", async () => {
    const { deps, raw } = fixture();
    for (const body of [{ voiceNotes: false, xResearch: true }, { approvalMode: "full" }, { computer: "local" }, { cwd: "/tmp" }, { autoStartVps: true }, { chiefOfStaff: false }]) {
      expect([body, await owning(() => deps.patchBot("hers", body))]).toEqual([body, expect.stringContaining("Nothing changed")]);
    }
    expect(raw.patchBot).not.toHaveBeenCalled();
  });

  it("never writes the server's settings, groups or engines, nor another route", async () => {
    const { deps, raw } = fixture();
    for (const write of [() => deps.saveConfig({}), () => deps.groupBots("Ops", ["hers"]), () => deps.addEngine("x" as never, {}), () => deps.removeEngine("x"),
      () => deps.call("skills", "DELETE", "/api/bots/hers/skills-library"), () => deps.call("skills", "PUT", "/api/skills-library/x", {})]) {
      expect(await owning(write)).toBe(NOT_THEIR_BOT);
    }
    expect(raw.saveConfig.mock.calls.length + raw.groupBots.mock.calls.length + raw.call.mock.calls.length).toBe(0);
  });

  it("changes nothing for whoever got there by permission, or outside server mode", async () => {
    const { deps, raw } = fixture();
    await settingsAs.run({ person: ANA, ownOnly: false }, () => deps.patchBot("his", { approvalMode: "full" }));
    await deps.patchBot("his", { approvalMode: "full" });
    expect(raw.patchBot).toHaveBeenCalledTimes(2);
    expect(deps.bots().map((bot) => bot.id)).toEqual(["hers", "his"]);
  });
});

describe("what the responsible of a bot's group changes by asking", () => {
  it("is what an owner changes, of the bots of their group only", async () => {
    const { deps, records, raw } = fixture();
    Object.assign(records[1]!, { unitId: "u1" });
    readBotResponsibilityWith((id) => records.find((bot) => bot.id === id), (person, unit) => person === ANA && unit === "u1");
    expect(owning(() => deps.bots().map((bot) => bot.id))).toEqual(["hers", "his"]);
    expect(await owning(() => deps.patchBot("his", { voiceNotes: false }))).toBeNull();
    for (const body of [{ visibility: [] }, { section: "Ops" }, { approvalMode: "full" }]) expect(await owning(() => deps.patchBot("his", body))).toEqual(expect.stringContaining("Nothing changed"));
    expect(raw.patchBot).toHaveBeenCalledTimes(1);
    readBotResponsibilityWith(() => undefined, () => false);
    expect(await owning(() => deps.patchBot("his", { voiceNotes: false }))).toBe(NOT_THEIR_BOT);
  });
});
