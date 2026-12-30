import { beforeEach, expect, it } from "vitest";

import type { BotRecord } from "../store.ts";
import "../server-line-packs.ts";
import { audienceLine, createConnectionNotice } from "./connection-notice.ts";
import { serverLine } from "../server-lines.ts";

let may: string[], homes: string[], open: Map<string, string>, lines: { to: string; delivery: Record<string, unknown> }[];
const bot = { id: "till", name: "Till", createdBy: "p_owner" } as BotRecord;
const notice = () => createConnectionNotice({
  bot: (id) => (id === "till" ? bot : null), ownerOf: () => "p_owner", responsiblesOf: () => ["p_lead", "p_above"], holdersOf: (item) => (item.startsWith("mcp:") ? ["p_links"] : ["p_boss"]),
  may: (person) => may.includes(person), language: () => "en",
  inbox: () => ({
    tellOnce: ((to: string, about: string, delivery: Record<string, unknown>) => {
      if (!homes.includes(to) || open.has(`${to} ${about}`)) return null;
      open.set(`${to} ${about}`, about); lines.push({ to, delivery });
      return { id: "line" };
    }) as never,
    over: (about: string) => { for (const [key, one] of open) if (one === about) open.delete(key); },
  }),
});
beforeEach(() => { may = ["p_owner", "p_lead", "p_boss"]; homes = ["p_owner", "p_lead", "p_above", "p_boss", "p_links"]; open = new Map(); lines = []; });

it("tells the owner who may connect it, with the bot and the item and nothing of the conversation", () => {
  notice().tell("till", "images");
  expect(lines).toEqual([{ to: "p_owner", delivery: {
    kind: "notice", from: { name: "Till", botId: "till" }, notify: "incident", title: "Till is missing something",
    text: "Till asked to have this connected, and you can do it: Images and video.", connectionAsk: { botId: "till", item: "images" },
  } }]);
});

it.each<[string, () => void, string[]]>([
  ["the owner may not: who answers for the group", () => { may = ["p_lead", "p_boss"]; }, ["p_lead"]],
  ["the nearest who answers may not: the one above", () => { may = ["p_above", "p_boss"]; }, ["p_above"]],
  ["nobody of the bot may: who holds it", () => { may = ["p_boss"]; }, ["p_boss"]],
  ["the owner has no inbox: the next one", () => { homes = ["p_lead"]; }, ["p_lead"]],
  ["nobody is left", () => { homes = []; }, []],
])("%s", (_name, change, to) => {
  change();
  notice().tell("till", "browser");
  expect(lines.map((line) => line.to)).toEqual(to);
});

it("asks for a server of the company who keeps the connections", () => {
  may = ["p_links"];
  notice().tell("till", "mcp:Ledger");
  expect(lines.map((line) => line.to)).toEqual(["p_links"]);
});

it("ends with the request, for that item alone", () => {
  const told = notice();
  told.tell("till", "images"); told.tell("till", "browser");
  told.over("till", ["images"]);
  expect([...open.values()]).toEqual(["connection:till:browser"]);
});

it("says who talks to the bot", () => {
  const say = (more: Partial<Parameters<typeof audienceLine>[0]>) => audienceLine({ everyone: false, group: null, inGroup: [], people: [], nameOf: () => "Lia", ...more }, (key, params) => serverLine("en", key, params));
  expect(say({ everyone: true })).toBe("Everyone on this server talks to this bot.");
  expect(say({ people: ["a"] })).toBe("Only Lia talks to this bot.");
  expect(say({ people: ["a", "b", "b"] })).toBe("2 people talk to this bot.");
  expect(say({})).toBe("Only whoever manages bots talks to this one.");
  expect(say({ group: "Buying", inGroup: ["a", "b"], people: ["a", "b"] })).toBe("The people of Buying talk to this bot.");
  expect(say({ group: "Buying", inGroup: ["a"], people: ["a", "b"] })).toBe("The people of Buying and 1 other person talk to this bot.");
  expect(say({ group: "Buying", inGroup: ["a"], people: ["a", "b", "c"] })).toBe("The people of Buying and 2 other people talk to this bot.");
});
