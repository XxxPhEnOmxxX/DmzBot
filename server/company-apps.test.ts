// The one answer to "may this bot use this connected app?" (ADR 0025), with the grants faked.
import { describe, expect, it } from "vitest";

import { createCompanyApps } from "./company-apps.ts";

function apps(granted: Record<string, string[]> = {}, personApps: string[] = []) {
  return createCompanyApps({ granted: (botId, slug) => granted[botId]?.includes(slug) === true, personApps: () => personApps });
}

describe("a company's connected apps", () => {
  it("is no without a grant, and yes for an app each person connects", () => {
    const company = apps({ b1: ["notion"] }, ["gmail"]);
    expect(company.released("b1", "notion")).toBe(true);
    expect(company.released("b1", "NOTION")).toBe(true);
    expect(company.released("b1", "slack")).toBe(false);
    expect(company.released("b2", "notion")).toBe(false);
    expect(company.released("b2", "gmail")).toBe(true);
  });

  it("leaves a bot's tool choice as it was when nothing connected is withheld", () => {
    const company = apps({ b1: ["notion", "slack"] });
    const open: { id: string; connectorTools?: Record<string, { tools: "*" }> } = { id: "b1" };
    expect(company.narrow(open, ["notion", "slack"])).toBe(open);
  });

  it("keeps only the released apps, within the bot's own choice", () => {
    const company = apps({ b1: ["notion", "slack"] }, ["gmail"]);
    const unchosen: { id: string; connectorTools?: Record<string, { tools: "*" }> } = { id: "b1" };
    expect(company.narrow(unchosen, ["notion", "stripe", "gmail"]).connectorTools)
      .toEqual({ notion: { tools: "*" }, gmail: { tools: "*" } });
    expect(company.narrow({ id: "b1", connectorTools: { slack: { tools: ["SLACK_X"] }, stripe: { tools: "*" } } }, ["slack", "stripe"]).connectorTools)
      .toEqual({ slack: { tools: ["SLACK_X"] } });
  });

  it("withholds when the connected apps can't be read", () => {
    const company = apps({ b1: ["notion"] });
    expect(company.withholds("b1", null)).toBe(true);
    const bot: { id: string; connectorTools?: Record<string, { tools: "*" }> } = { id: "b1" };
    expect(company.narrow(bot, null).connectorTools).toEqual({});
  });

  it("names the app of a call the bot isn't released, whatever the inventory holds", () => {
    const company = apps({ b1: ["notion", "bland"] }, ["gmail"]);
    expect(company.refusedCall("b1", [{ slug: "NOTION_SEARCH" }, { slug: "GMAIL_SEND_EMAIL" }], ["notion"])).toBeNull();
    expect(company.refusedCall("b1", [{ slug: "STRIPE_CREATE_REFUND" }], [])).toEqual({ app: "stripe" });
    expect(company.refusedCall("b1", [{ slug: "BLAND_AI_CALL" }], ["bland_ai"])).toEqual({ app: "bland_ai" });
    // Without the list, BLAND_AI_CALL would read as the released "bland".
    expect(company.refusedCall("b1", [{ slug: "BLAND_AI_CALL" }], null)).toEqual({ app: null });
  });

  it("lets code that can call any app run only while every connected app is released", () => {
    const code = [{ slug: "COMPOSIO_PROXY_EXECUTE" }];
    expect(apps({ b1: ["notion"] }).refusedCall("b1", code, ["notion"])).toBeNull();
    expect(apps({ b1: ["notion"] }).refusedCall("b1", code, ["notion", "stripe"])).toEqual({ app: "stripe" });
    expect(apps({ b1: ["notion"] }).refusedCall("b1", code, null)).toEqual({ app: null });
  });

  it("shows the bot's prompt only the released apps, choice and limits alike", () => {
    const company = apps({ b1: ["notion"] });
    const unchosen = company.promptView({ id: "b1" }, ["notion", "stripe"]);
    expect(unchosen.connectorTools).toEqual({ notion: { tools: "*" } });
    const limited = company.promptView({
      id: "b1", connectorTools: { notion: { tools: "*" }, stripe: { tools: "*" } },
      connectorScopes: { apps: { notion: "read", stripe: "write" }, accounts: { stripe: ["ca_1"] } },
    }, ["notion", "stripe"]);
    expect(limited.connectorTools).toEqual({ notion: { tools: "*" } });
    expect(limited.connectorScopes).toEqual({ apps: { notion: "read" }, accounts: {} });
    expect(company.promptView({ id: "b2" }, ["notion"]).connectorTools).toEqual({});
  });

  it("names a person's own apps only where their own connections reach the turn", () => {
    const company = apps({}, ["gmail"]);
    expect(company.promptView({ id: "b1" }, ["stripe"]).connectorTools).toEqual({});
    expect(company.promptView({ id: "b1" }, ["stripe"], ["gmail"]).connectorTools).toEqual({ gmail: { tools: "*" } });
  });
});
