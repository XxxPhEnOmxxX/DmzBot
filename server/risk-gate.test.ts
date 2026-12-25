import { describe, expect, it } from "vitest";

import { appCallsToHold, createRiskGate } from "./risk-gate.ts";

const gate = (over: Partial<Parameters<typeof createRiskGate>[0]> = {}) => createRiskGate({
  readOutside: () => true,
  generationOf: () => "g1",
  unattended: () => false,
  ...over,
});

describe("createRiskGate", () => {
  it("holds an action of a marked conversation whose turn has a person", () => {
    expect(gate().holds("bot", "t")).toBe(true);
  });

  it("changes nothing in a conversation that read nothing from outside", () => {
    expect(gate({ readOutside: () => false }).holds("bot", "t")).toBe(false);
  });

  it("leaves a turn nobody watches to the mandate, which never opens a card", () => {
    const asked: unknown[] = [];
    expect(gate({ unattended: (turn) => { asked.push(turn); return true; } }).holds("bot", "t")).toBe(false);
    expect(asked).toEqual([{ botId: "bot", threadId: "t", generation: "g1" }]);
  });

  it("holds when it cannot tell whether the conversation is marked or watched", () => {
    const fail = () => { throw new Error("no"); };
    expect(gate({ readOutside: fail }).holds("bot", "t")).toBe(true);
    expect(gate({ unattended: fail }).holds("bot", "t")).toBe(true);
  });

  it("holds outside a running turn: nothing says it is unattended", () => {
    expect(gate({ generationOf: () => undefined, unattended: () => true }).holds("bot", "t")).toBe(true);
  });
});

describe("appCallsToHold", () => {
  const send = { slug: "GMAIL_SEND_EMAIL", arguments: {} }, remove = { slug: "GMAIL_DELETE_MESSAGE", arguments: {} }, read = { slug: "GMAIL_FETCH_EMAILS", arguments: {} };

  it("holds every lasting call, and keeps the bot's sending rule only when all of them are sends", () => {
    expect(appCallsToHold([send, read], "t")).toEqual({ calls: [send], held: "send" });
    expect(appCallsToHold([send, remove, read], "t")).toEqual({ calls: [send, remove], held: "change" });
    expect(appCallsToHold([read], "t")).toBeNull();
  });

  it("holds code nobody can read as a change", () => {
    const code = { slug: "COMPOSIO_PROXY_EXECUTE", arguments: {} };
    expect(appCallsToHold([code], "t")).toEqual({ calls: [code], held: "change" });
  });
});

// Money moved on a text from outside cannot be taken back, so a rule that sends without asking does not cover it.
describe("payment in a conversation that holds changes", () => {
  it("waits on the card whatever the bot's sending rule, alone or among sends", () => {
    for (const slug of ["STRIPE_CREATE_CHARGE", "STRIPE_PAY_INVOICE", "STRIPE_CREATE_TRANSFER", "STRIPE_CREATE_PAYOUT", "STRIPE_CREATE_REFUND",
      "PAYPAL_SEND_PAYMENT", "PAYPAL_CREATE_PAYMENT", "SQUARE_CHARGE_CARD", "SHOP_PURCHASE_ITEM", "BANK_SEND_MONEY"]) {
      expect(appCallsToHold([{ slug }], "t")?.held, slug).toBe("change");
      expect(appCallsToHold([{ slug: "GMAIL_SEND_EMAIL" }, { slug }], "t")?.held, slug).toBe("change");
    }
  });

  it("leaves a send that moves no money to the bot's rule, and a read alone", () => {
    for (const slug of ["GMAIL_SEND_EMAIL", "SLACK_SEND_MESSAGE", "GMAIL_REPLY_TO_THREAD", "LINKEDIN_CREATE_POST"]) {
      expect(appCallsToHold([{ slug }], "t")?.held, slug).toBe("send");
    }
    expect(appCallsToHold([{ slug: "STRIPE_LIST_PAYMENTS" }, { slug: "STRIPE_GET_TRANSFER" }], "t")).toBeNull();
  });
});

describe("an app's reads in a conversation that holds changes", () => {
  it("holds no read, wherever the app puts its verb, and still holds its writes", () => {
    const reads = ["GITHUB_GET_REPOSITORY", "HIGHLEVEL_MCP_CONTACTS_GET_CONTACTS", "NOTION_SEARCH_PAGES", "GOOGLEDRIVE_FIND_FILE"];
    expect(appCallsToHold(reads.map((slug) => ({ slug })), "t")).toBeNull();
    expect(appCallsToHold([{ slug: "HIGHLEVEL_MCP_CONTACTS_UPDATE_CONTACT" }, { slug: "GITHUB_CREATE_ISSUE" }], "t")?.calls).toHaveLength(2);
  });
});
