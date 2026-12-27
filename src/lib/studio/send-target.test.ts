import { describe, expect, it } from "vitest";
import type { MapComposerTeam } from "@/lib/map-composer";
import { sendTarget, type TargetBot } from "./send-target";

const bot = (id: string, name: string, more: Partial<TargetBot> = {}): TargetBot => ({ id, name, ...more });
const mine = bot("mine", "Assistente", { defaultBot: { person: "p_ana" } });
const bots = [mine, bot("ledger", "Conciliador"), bot("review", "Revisora"), bot("shop", "Oficina"), bot("seen", "Auditor", { yourAccess: "view" }), bot("set", "Folha", { settingsOnly: true }), bot("gone", "Antigo", { hidden: true })];
const teams: MapComposerTeam[] = [{ key: "u1", name: "Contas a pagar", botIds: ["ledger", "seen", "gone"] }];
const chosen = (id: string, name: string) => ({ id, name });
const [LEDGER, REVIEW, PAY, RUI] = [chosen("bot:ledger", "Conciliador"), chosen("bot:review", "Revisora"), chosen("unit:u1", "Contas a pagar"), chosen("person:rui", "Rui Teles")];
const target = (text: string, selection: { id: string; name: string }[] = [], options = {}, viewer = "p_ana", all = bots) => sendTarget(text, selection, all, viewer, { teams, ...options });

describe("sendTarget", () => {
  it("goes to whoever is tagged, over what is selected", () => {
    expect(target("@Revisora confira o contrato", [LEDGER, PAY])).toMatchObject({ botIds: ["review"], why: "tagged", about: [] });
    expect(target("@Oficina e @Revisora", [LEDGER]).botIds).toEqual(["shop", "review"]);
    expect(target("@Contas a pagar fechem maio").botIds).toEqual(["ledger"]);
  });

  it("goes to the bots selected, once each, over the person's own", () => {
    expect(target("Confira o contrato", [REVIEW, LEDGER, REVIEW])).toMatchObject({ botIds: ["review", "ledger"], why: "selected", about: [] });
    expect(target("Confira", [PAY, LEDGER])).toMatchObject({ botIds: ["ledger"], why: "selected", about: [] });
  });

  it("goes to the person's own bot with the names of what is selected, when none of it is a bot", () => {
    expect(target("O que falta aqui?", [PAY, RUI, RUI])).toMatchObject({ botIds: ["mine"], why: "main", about: ["Contas a pagar", "Rui Teles"] });
    expect(target("Bom dia")).toMatchObject({ botIds: ["mine"], why: "main", about: [] });
  });

  it("offers no bot the person does not talk to", () => {
    expect(target("@Auditor @Folha @Antigo olá")).toMatchObject({ botIds: ["mine"], why: "main", unknown: ["Auditor", "Folha", "Antigo"] });
    expect(target("Olá", [chosen("bot:seen", "Auditor"), LEDGER]).botIds).toEqual(["ledger"]);
    expect(target("O que ele faz?", [chosen("bot:seen", "Auditor")])).toMatchObject({ botIds: ["mine"], why: "main", about: ["Auditor"] });
    expect(target("@everyone aviso", [], { stop: true }).botIds).toEqual(["mine", "ledger", "review", "shop"]);
  });

  it("goes to nobody when there is no bot of the person's own, or it is not known yet whose it is", () => {
    expect(target("Olá", [PAY], {}, "p_ana", bots.slice(1))).toMatchObject({ botIds: [], why: "main", about: ["Contas a pagar"] });
    expect(sendTarget("Olá", [], bots, undefined).botIds).toEqual([]);
    expect(target("Olá", [], {}, "p_bia").botIds).toEqual([]);
    expect(target("Olá", [], {}, "p_ana", [{ ...mine, settingsOnly: true }]).botIds).toEqual([]);
  });

  it("hands @everyone to the one who passes it on, and a stop to each, as today", () => {
    expect(target("@everyone inventário na sexta", [LEDGER])).toMatchObject({ botIds: ["mine"], why: "tagged", lead: { id: "mine" } });
    const stop = target("@everyone parem", [], { stop: true });
    expect(stop).toMatchObject({ botIds: ["mine", "ledger", "review", "shop"], text: "parem" });
    expect(stop.lead).toBeUndefined();
    expect(target("@everyone parem").words).toBe("parem");
  });
});
