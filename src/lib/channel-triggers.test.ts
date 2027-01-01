import { afterEach, describe, expect, it } from "vitest";

import { setLocale, t } from "@/lib/i18n";
import { automationSentence, automationStatus, statusLine } from "@/lib/automations";
import type { RoutineRun } from "@/lib/routines";
import type { MessengerTriggerView, MessengerView } from "../../shared/messengers";
import { channelAutomations } from "./channel-triggers";

const view = (more: Partial<MessengerTriggerView> = {}): MessengerTriggerView => ({
  id: "mt_1", kind: "word", name: "Leaks", perPerson: 3, perGroup: 20, groups: [{ id: "g1", name: "Site" }], words: ["leak", "water"], instructions: "Open a ticket.",
  state: "on", responsible: "Ana", day: 0, dropped: 0, revision: 2, can: { change: true, stop: true }, ...more,
});
/** As the server says it to who does not manage the channel. */
const unmanaged = (more: Partial<MessengerTriggerView> = {}) => {
  const { words: _words, instructions: _instructions, ...rest } = view(more);
  return { ...rest, groups: [{ id: "g1", name: null }], can: { change: false, stop: false } };
};
const channels = (...triggers: MessengerTriggerView[]): MessengerView[] => [{ id: "c1", name: "Front desk", links: [{ id: "l1", to: { bot: "desk", name: "Desk" }, triggers }] } as unknown as MessengerView];
const one = (trigger: MessengerTriggerView, runs: RoutineRun[] = []) => channelAutomations(channels(trigger), runs)[0]!;
const said = (trigger: MessengerTriggerView) => automationSentence(one(trigger), "Desk");

afterEach(() => setLocale("en"));

describe("a trigger of a channel among the automations", () => {
  it("is of the bot of its link, with who answers for it and its own runs, newest first", () => {
    const run = (id: string, routineId: string, at: number) => ({ id, routineId, createdAt: at, startedAt: at, status: "completed" }) as unknown as RoutineRun;
    expect(one(view(), [run("a", "mt_1", 1), run("x", "other", 9), run("b", "mt_1", 5)])).toMatchObject({
      kind: "channel", id: "mt_1", botId: "desk", name: "Leaks", instructions: "Open a ticket.", enabled: true, authorName: "Ana", nextRunAt: null,
      runs: [{ id: "b" }, { id: "a" }],
    });
  });

  it("says when and where in one sentence, with the words only when the server sends them", () => {
    expect(said(view())).toBe("When someone writes “leak” or “water” in Site, Desk: Open a ticket.");
    expect(said(unmanaged())).toBe("When someone writes one of the chosen words in a group you do not see, Desk does what it's asked");
    expect(said(view({ kind: "newcomer", words: undefined }))).toBe("When someone joins Site, Desk: Open a ticket.");
    expect(said(unmanaged({ kind: "newcomer" }))).toBe("When someone joins a group you do not see, Desk does what it's asked");
    expect(said(view({ kind: "down", groups: [], words: undefined }))).toBe("When the channel Front desk goes down, Desk: Open a ticket.");
  });

  it("keeps the instruction as written after the bot's name", () => {
    setLocale("pt-br");
    expect(said(view({ kind: "down", groups: [], words: undefined }))).toMatch(/, Desk: Open a ticket\.$/);
  });

  it("is asked about in words that fit a trigger as much as an automation", () => {
    setLocale("pt-br");
    expect([t("automations.mandate.title", { name: "Leaks" }), t("automations.mandate.intro"), t("automations.mandate.nativeEffect"), t("automations.mandate.notSet")]).toEqual([
      "O que “Leaks” pode fazer por conta própria?",
      "Sem ninguém olhando, só lê e responde, a menos que você permita mais.",
      "Com comandos, arquivos e navegador recusados, não abre página nem roda skill que clica.",
      "Nada escolhido ainda: por conta própria, só lê e responde.",
    ]);
  });

  it("is said in the masculine in Portuguese, as a trigger is", () => {
    setLocale("pt-br");
    expect(statusLine(one(view()))).toMatch(/^Ligado\b/);
    expect(statusLine(one(view({ state: "off" })))).toMatch(/^Desligado\b/);
    expect(statusLine(one(view({ state: "paused", why: "author-lacks-access" })))).toMatch(/^Pausado\b/);
  });

  it("is on, off, paused for want of authority, or waiting for what it says", () => {
    expect([one(view()).enabled, automationStatus(one(view())).state]).toEqual([true, "working"]);
    expect([one(view({ state: "off" })).enabled, automationStatus(one(view({ state: "off" }))).state]).toEqual([false, "paused"]);
    const paused = one(view({ state: "paused", why: "author-lacks-access" }));
    expect([paused.enabled, paused.pausedReason]).toEqual([false, "author-lacks-access"]);
    expect(statusLine(paused)).toContain("Paused");
    for (const why of ["group", "mode", "permission", "channel", "expiry", "engine"]) {
      const waits = one(view({ state: "waiting", why }));
      expect([waits.enabled, automationStatus(waits).state], why).toEqual([true, "needs-you"]);
      expect(automationStatus(waits).reason, why).toMatch(/^[A-Z].+\.$/);
      expect(automationStatus(waits).fix).toBeUndefined();
    }
  });
});
