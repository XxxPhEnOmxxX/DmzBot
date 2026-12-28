import { afterEach, describe, expect, it } from "vitest";

import en from "@/locales/en.json";
import ptBr from "@/locales/pt-br.json";
import { setLocale } from "@/lib/i18n";
import { AUDIT_EVENTS } from "../../shared/identity/audit-events";
import type { AuditEvent } from "../../shared/identity/types";
import { auditSentence } from "./audit-text";

const line = (event: string, over: Partial<AuditEvent> = {}): AuditEvent => ({
  seq: 1, at: 0, actor: "p1", actorName: "Ada Synthetic", event, target: "p2", targetName: "Bo Synthetic", ipPrefix: null, details: {}, ...over,
});

afterEach(() => setLocale("en"));

describe("audit sentences", () => {
  const events = Object.values(AUDIT_EVENTS).flat();

  it("has a sentence for every event in both languages", () => {
    for (const event of events) {
      for (const catalog of [en, ptBr] as Record<string, unknown>[]) expect(catalog[`audit.event.${event}`], event).toBeTruthy();
    }
  });

  it("reads as a sentence with no placeholder left over", () => {
    for (const locale of ["en", "pt-br"] as const) {
      setLocale(locale);
      for (const event of events) {
        const text = auditSentence(line(event));
        expect(text, event).not.toBe(event);
        expect(text, event).not.toMatch(/[{}]/);
      }
    }
  });

  it("names the bot and the destination of the agents' network lines", () => {
    setLocale("en");
    expect(auditSentence(line("agents.network-changed", { details: { scope: "server" } }))).toBe("Ada Synthetic changed the agents' internet access");
    expect(auditSentence(line("agents.network-changed", { details: { scope: "bot", bot: "Scout" } }))).toBe("Ada Synthetic changed the internet list of the bot Scout");
    expect(auditSentence(line("agents.network-denied", { details: { bot: "Scout", host: "api.example.com", count: 3 } })))
      .toBe("The bot Scout was refused api.example.com (3 times), asked by Ada Synthetic");
  });

  it("names who did it and on whom", () => {
    setLocale("en");
    expect(auditSentence(line("invite.sent"))).toBe("Ada Synthetic invited Bo Synthetic");
    expect(auditSentence(line("profile.changed", { targetName: "Finance" }))).toBe("Ada Synthetic changed the profile Finance");
    setLocale("pt-br");
    expect(auditSentence(line("invite.sent"))).toBe("Ada Synthetic convidou Bo Synthetic");
  });

  it("does without the name of a profile or a person that is not there", () => {
    setLocale("en");
    expect(auditSentence(line("profile.changed", { targetName: null }))).toBe("Ada Synthetic changed a profile");
    expect(auditSentence(line("profile.deleted", { targetName: null, details: { name: "Finance" } }))).toBe("Ada Synthetic deleted the profile Finance");
    expect(auditSentence(line("invite.sent", { targetName: "" }))).toBe("Ada Synthetic invited someone");
  });

  it("names a profile by what the line recorded, and only falls back to a generic phrase without it", () => {
    setLocale("pt-br");
    for (const [event, verb] of [["profile.created", "criou"], ["profile.changed", "mudou"], ["profile.deleted", "excluiu"]]) {
      const recorded = line(event, { actorName: "Ana Souza", targetName: null, details: { name: "Financeiro" } });
      expect(auditSentence(recorded)).toBe(`Ana Souza ${verb} o perfil Financeiro`);
      expect(auditSentence({ ...recorded, targetName: "Nome de hoje" })).toBe(`Ana Souza ${verb} o perfil Financeiro`);
      expect(auditSentence({ ...recorded, details: {} })).toBe(`Ana Souza ${verb} um perfil`);
    }
  });

  it("translates a factory profile by its id, since the line records no name for it", () => {
    setLocale("pt-br");
    const changed = (target: string) => auditSentence(line("profile.changed", { actorName: "Ana Souza", target, targetName: null, details: { name: "" } }));
    expect(changed("member")).toBe("Ana Souza mudou o perfil Membro");
    expect(changed("admin")).toBe("Ana Souza mudou o perfil Administrador");
  });

  it("names the command line and the server where no person did it", () => {
    setLocale("en");
    expect(auditSentence(line("owner.setup-link", { actor: "cli", actorName: null }))).toBe("Command line created the owner's setup link");
    expect(auditSentence(line("policy.changed", { actor: "system", actorName: null }))).toBe("Server changed the sign-in rules");
  });

  it("tells a person's own sessions apart from someone else's", () => {
    setLocale("en");
    expect(auditSentence(line("sessions.ended"))).toBe("Ada Synthetic ended Bo Synthetic's sessions");
    expect(auditSentence(line("sessions.ended", { target: "p1", targetName: "Ada Synthetic" }))).toBe("Ada Synthetic ended their other sessions");
  });

  it("shows the code of an event this version does not know", () => {
    expect(auditSentence(line("thing.from.the.future"))).toBe("thing.from.the.future");
  });
});

describe("audit sentences about groups", () => {
  it("names the group the line recorded", () => {
    setLocale("pt-br");
    const group = { details: { name: "Financeiro" } };
    expect(auditSentence(line("org.unit-created", { actorName: "Ana Souza", targetName: null, ...group }))).toBe("Ana Souza criou o grupo Financeiro");
    expect(auditSentence(line("org.person-removed", { actorName: "Ana Souza", targetName: "Beto Lima", ...group }))).toBe("Ana Souza tirou Beto Lima do grupo Financeiro");
  });
});

describe("the operators of a bot", () => {
  it("names the person or the bot, and the bot they operate, in both languages", () => {
    const person = { details: { bot: "Orders", botId: "b1", scope: "person" } }, helper = { targetName: null, details: { bot: "Orders", botId: "b1", scope: "bot", name: "Helper" } };
    expect(auditSentence(line("agents.operator-granted", person))).toBe("Ada Synthetic made Bo Synthetic an operator of the bot Orders");
    expect(auditSentence(line("agents.operator-granted", helper))).toBe("Ada Synthetic made the bot Helper an operator of the bot Orders");
    setLocale("pt-br");
    expect(auditSentence(line("agents.operator-revoked", person))).toBe("Ada Synthetic tirou Bo Synthetic dos operadores do bot Orders");
    expect(auditSentence(line("agents.operator-revoked", helper))).toBe("Ada Synthetic tirou o bot Helper dos operadores do bot Orders");
  });
});

describe("a line of work an operator read", () => {
  it("says who read it, of which bot, and whose it was when it was a person's, in both languages", () => {
    const item = { targetName: null, details: { bot: "Orders", scope: "person", origin: "item" } }, person = { details: { bot: "Orders", scope: "person", origin: "person" } };
    const bot = (of: object) => ({ ...of, actor: "system", actorName: null, details: { ...(of as typeof item).details, scope: "bot", name: "Helper" } });
    expect(auditSentence(line("agents.line-read", item))).toBe("Ada Synthetic read a line of work of the bot Orders");
    expect(auditSentence(line("agents.line-read", person))).toBe("Ada Synthetic read what Bo Synthetic and the bot Orders said to each other");
    expect(auditSentence(line("agents.line-read", bot(item)))).toBe("The bot Helper read a line of work of the bot Orders");
    setLocale("pt-br");
    expect(auditSentence(line("agents.line-read", person))).toBe("Ada Synthetic leu a conversa de Bo Synthetic com o bot Orders");
    expect(auditSentence(line("agents.line-read", bot(person)))).toBe("O bot Helper leu a conversa de Bo Synthetic com o bot Orders");
  });
});

describe("a resource released to bots", () => {
  it("names the resource and whom it is for, in both languages", () => {
    const one = { details: { resource: "erp", scope: "bot", bot: "Billing" } }, all = { details: { resource: "erp", scope: "all" } };
    expect(auditSentence(line("agents.resource-granted", one))).toBe("Ada Synthetic released erp to the bot Billing");
    expect(auditSentence(line("agents.resource-granted", all))).toBe("Ada Synthetic released erp to all bots");
    expect(auditSentence(line("agents.resource-granted", { details: { resource: "erp", scope: "group", group: "Sales" } }))).toBe("Ada Synthetic released erp to the group Sales");
    expect(auditSentence(line("org.bot-moved", { details: { bot: "Billing", resources: "erp, gmail" } }))).toBe("Ada Synthetic moved the bot Billing between groups, and it now gets: erp, gmail");
    expect(auditSentence(line("agents.resource-revoked", one))).toBe("Ada Synthetic withdrew the release of erp to the bot Billing");
    setLocale("pt-br");
    expect(auditSentence(line("agents.resource-revoked", all))).toBe("Ada Synthetic retirou a liberação de erp para todos os bots");
  });
});

describe("a refused action", () => {
  it("says who the bot worked for, in both languages", () => {
    expect(auditSentence(line("agents.denied"))).toBe("A bot working for Ada Synthetic was refused an action for lack of permission");
    setLocale("pt-br");
    expect(auditSentence(line("agents.denied"))).toBe("Um bot que trabalhava para Ada Synthetic teve uma ação recusada por falta de permissão");
  });
});

describe("the messenger channels", () => {
  const sales = { channel: "Sales", bot: "Orders", botId: "b1" };

  it("say which channel and bot, and tell the own bot of whoever writes apart", () => {
    setLocale("en");
    expect(auditSentence(line("agents.messenger-added", { target: null, details: { channel: "Sales" } }))).toBe("Ada Synthetic added the channel Sales");
    expect(auditSentence(line("agents.messenger-linked", { target: null, details: { ...sales, scope: "bot" } }))).toBe("Ada Synthetic linked the bot Orders to the channel Sales");
    expect(auditSentence(line("agents.messenger-linked", { target: null, details: { channel: "Sales", scope: "own" } }))).toBe("Ada Synthetic linked each person's own bot to the channel Sales");
    setLocale("pt-br");
    expect(auditSentence(line("agents.messenger-unlinked", { target: null, details: { ...sales, scope: "bot" } }))).toBe("Ada Synthetic desligou o bot Orders do canal Sales");
    expect(auditSentence(line("agents.messenger-link-changed", { target: null, details: { channel: "Sales", scope: "own" } }))).toBe("Ada Synthetic mudou o que o bot pessoal de cada pessoa pode fazer no canal Sales");
  });

  it("say that a contact was blocked or deleted, and never who", () => {
    setLocale("en");
    expect(auditSentence(line("agents.messenger-contact-blocked", { target: null, details: { channel: "Sales" } }))).toBe("Ada Synthetic blocked a contact on the channel Sales");
    setLocale("pt-br");
    expect(auditSentence(line("agents.messenger-contact-forgotten", { target: null, details: { channel: "Sales" } }))).toBe("Ada Synthetic apagou um contato do canal Sales, com as conversas dele");
  });

  it("say whose messenger account was linked, and who was invited", () => {
    setLocale("en");
    expect(auditSentence(line("agents.messenger-person-linked", { targetName: "Bo Synthetic", details: { channel: "Sales" } }))).toBe("Ada Synthetic linked a messenger account to Bo Synthetic");
    setLocale("pt-br");
    expect(auditSentence(line("agents.messenger-person-unlinked", { targetName: "Bo Synthetic" }))).toBe("Ada Synthetic desfez o vínculo de um mensageiro com Bo Synthetic");
    expect(auditSentence(line("agents.messenger-invited", { targetName: "Bo Synthetic", details: { channel: "Sales" } }))).toBe("Ada Synthetic convidou Bo Synthetic para conversar pelo canal Sales");
  });
});
