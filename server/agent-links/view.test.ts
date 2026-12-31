import { describe, expect, it } from "vitest";

import type { AgentLink } from "../../shared/agent-link.ts";
import { factsOf, linkRecord, world } from "./fixtures.ts";
import { linkViews, requestReader, outsideEntries, readsExchange, webActions, type LinkViewDeps } from "./view.ts";

const NAMES: Record<string, string> = { ana: "Ana", bruno: "Bruno", gina: "Gina", sam: "Sam", adm: "Ada" };
const BOTS: Record<string, string> = { "ana-bot": "Ana helper", "bruno-bot": "Bruno helper", billing: "Billing", stock: "Stock" };

const deps = (over: Partial<LinkViewDeps> = {}): LinkViewDeps => ({
  facts: factsOf(world()), policy: "owners", rounds: 4, now: 100,
  nameOfPerson: (id) => NAMES[id] ?? null,
  botName: (id) => BOTS[id] ?? null,
  groupName: (id) => (id === "sales" ? "Sales" : null),
  conversation: () => ({ botId: "bruno-bot", threadId: "t-link", lastAt: 90 }),
  refusals: () => ({ count: 2, lastAt: 80, tool: "Bash" }),
  ...over,
});
const ofBruno = linkRecord();
const toBilling: AgentLink = linkRecord({ id: "l2", to: { kind: "bot", id: "billing" }, grantedBy: "gina", released: {} });
const views = (viewer: string, links = [ofBruno, toBilling], over: Partial<LinkViewDeps> = {}) => linkViews(links, viewer, deps(over));

describe("who sees which links, and what of them", () => {
  it("shows each person the links they are a side of, and nothing else", () => {
    expect(views("bruno").map((view) => view.id)).toEqual(["l1"]);
    expect(views("ana").map((view) => view.id)).toEqual(["l1", "l2"]);
    expect(views("gina").map((view) => view.id)).toEqual(["l2"]);
    expect(views("sam")).toEqual([]);
  });

  it("gives who granted the way into the conversation and the refused tool, and the asker neither", () => {
    expect(views("bruno")[0]).toMatchObject({ lastUsedAt: 90, refusals: { count: 2, lastAt: 80, tool: "Bash" }, conversation: { botId: "bruno-bot", threadId: "t-link" } });
    const asker = views("ana")[0]!;
    expect(asker).toMatchObject({ lastUsedAt: 90, refusals: { count: 2, lastAt: 80 } });
    expect(asker.conversation).toBeUndefined();
    expect(JSON.stringify(asker)).not.toMatch(/t-link|Bash|bruno-bot|Bruno helper/);
  });

  it("shows who administers the whole network's structure, never a conversation or a tool of others' links", () => {
    const all = views("adm", [ofBruno]);
    expect(all).toEqual([expect.objectContaining({ id: "l1", side: "network", lastUsedAt: 90, refusals: { count: 2, lastAt: 80 } })]);
    expect(JSON.stringify(all)).not.toMatch(/t-link|Bash|helper|bot-/);
    expect(views("adm", [toBilling])[0]).toMatchObject({ side: "mine" });
  });

  it("names a person's own agent as the person, without its bot", () => {
    const [view] = views("gina", [linkRecord({ id: "l3", from: { kind: "bot", id: "ana-bot" }, to: { kind: "bot", id: "billing" } })]);
    expect(view!.from).toEqual({ kind: "person", name: "Ana", mine: false });
    expect(view!.to).toEqual({ kind: "bot", name: "Billing", botId: "billing", mine: true });
  });

  it("says the terms and how the link stands, and leaves out what was undone", () => {
    const released = linkRecord({ mode: "granted", released: { sources: ["app:gmail"] }, maxRounds: 7, expiresAt: 500 });
    expect(views("ana", [released])[0]).toMatchObject({ can: ["ask"], reads: ["gmail"], rounds: 7, expiresAt: 500, standing: { status: "active" } });
    expect(views("ana", [linkRecord()])[0]).toMatchObject({ reads: [], rounds: 4, expiresAt: null });
    expect(views("ana", [linkRecord({ mode: "granted", released: { sources: ["app:gmail", "memory"] } })])[0]!.reads).toEqual(["gmail", "memory"]);
    expect(views("ana", [linkRecord({ grantedBy: null, state: "pending" })])[0]!.standing).toEqual({ status: "pending", reason: "awaiting-grant" });
    expect(views("ana", [linkRecord({ expiresAt: 50 })])[0]!.standing).toEqual({ status: "expired" });
    expect(views("ana", [linkRecord({ state: "ended" })])).toEqual([]);
  });

  it("says what a link may write and to whom to who granted it, and to nobody else", () => {
    const writing = (sources: ("app:gmail" | "app:googlecalendar")[], classes: ("write" | "send-pay")[], recipients?: string[]) =>
      linkRecord({ mode: "granted", released: { sources, classes, ...(recipients ? { recipients } : {}) } });
    const both = writing(["app:gmail", "app:googlecalendar"], ["write", "send-pay"], ["rui@acme.test"]);
    expect(views("bruno", [both])[0]!.writes).toEqual({ actions: ["draft", "send", "event", "invite"], recipients: ["rui@acme.test"] });
    // An event alone writes to nobody, and sending without writing does nothing on a calendar.
    expect(views("bruno", [writing(["app:googlecalendar"], ["write"])])[0]!.writes).toEqual({ actions: ["event"], recipients: [] });
    expect(views("bruno", [writing(["app:googlecalendar"], ["send-pay"], ["rui@acme.test"])])[0]).not.toHaveProperty("writes");
    expect(views("bruno", [linkRecord({ mode: "granted", released: { sources: ["app:gmail"] } })])[0]).not.toHaveProperty("writes");
    for (const viewer of ["ana", "adm"]) {
      const seen = views(viewer, [both]);
      expect(seen[0], viewer).not.toHaveProperty("writes");
      expect(JSON.stringify(seen), viewer).not.toContain("rui@acme.test");
    }
  });

  it("says nothing of use where there was none", () => {
    const [view] = views("bruno", [ofBruno], { conversation: () => null, refusals: () => null });
    expect(view).not.toHaveProperty("lastUsedAt");
    expect(view).not.toHaveProperty("refusals");
    expect(view).not.toHaveProperty("conversation");
  });
});

// Q793: between people's agents the web has no button, not even to undo. It pauses and undoes only a link that asks a
// shared bot, for who manages that bot.
describe("what the web may do to a link", () => {
  const facts = factsOf(world());
  const toBot = linkRecord({ to: { kind: "bot", id: "billing" }, grantedBy: "gina" });

  it("offers who manages the shared bot to pause and undo, then to resume their own pause", () => {
    expect(webActions(toBot, "gina", facts, "owners")).toEqual(["pause", "end"]);
    expect(webActions({ ...toBot, toPausedBy: "gina" }, "gina", facts, "owners")).toEqual(["resume", "end"]);
    expect(webActions({ ...toBot, fromPausedBy: "ana" }, "gina", facts, "owners")).toEqual(["pause", "end"]);
    expect(webActions({ ...toBot, state: "ended" }, "gina", facts, "owners")).toEqual([]);
  });

  it("offers nothing to who only asks, and nothing at all between people's agents", () => {
    expect(webActions(toBot, "ana", facts, "owners")).toEqual([]);
    for (const viewer of ["ana", "bruno", "adm", "gina"]) {
      expect(webActions(linkRecord(), viewer, facts, "owners")).toEqual([]);
      expect(webActions(linkRecord({ to: { kind: "bot", id: "bruno-bot" } }), viewer, facts, "owners")).toEqual([]);
    }
  });

  it("says on each row what this viewer may do", () => {
    expect(views("gina")[0]!.actions).toEqual(["pause", "end"]);
    expect(views("ana").map((view) => view.actions)).toEqual([undefined, undefined]);
  });
});

describe("the files a shared bot's link releases", () => {
  const released = linkRecord({ ...toBilling, mode: "granted", released: { files: [{ name: "terms.txt", path: "/billing/terms.txt" }] } });

  it("are named to who manages the bot, never with a path, and to nobody else", () => {
    expect(views("gina", [released])[0]!.files).toEqual(["terms.txt"]);
    expect(views("ana", [released])[0]).not.toHaveProperty("files");
    expect(JSON.stringify(views("gina", [released]))).not.toContain("/billing/");
  });
});

describe("a link from a group's people", () => {
  const grouped = linkRecord({ id: "g1", from: { kind: "group", id: "sales", scope: "people" }, to: { kind: "bot", id: "billing" }, requestedBy: "gina", grantedBy: "gina" });

  it("shows the group by name to who manages the bot, with what happened on it", () => {
    const [view] = views("gina", [grouped]);
    expect(view!.from).toEqual({ kind: "group", name: "Sales", mine: false, groupId: "sales", scope: "people" });
    expect(view).toMatchObject({ lastUsedAt: 90, refusals: { count: 2 }, actions: ["pause", "end"] });
  });

  it("shows a member its structure and nothing of the other members' requests", () => {
    const [view] = views("ana", [grouped]);
    expect(view).toMatchObject({ side: "mine", from: { kind: "group", name: "Sales", member: true }, standing: { status: "active" } });
    expect(view).not.toHaveProperty("lastUsedAt");
    expect(view).not.toHaveProperty("refusals");
    expect(view).not.toHaveProperty("conversation");
    expect(view).not.toHaveProperty("actions");
    expect(views("bruno", [grouped])).toEqual([]);
  });
});

// Q866: what enters from outside is only shown, to who manages the bot it enters by. It is not a link.
describe("what enters from outside", () => {
  const entries = (viewer: string, api = ["billing", "ana-bot"], agents = [
    { botId: "billing", name: "Help desk", responsible: { key: "p_secret", name: "Sam" }, stopped: true, threadId: "t-secret", tokenHash: "hash-secret" },
    { botId: "stock", name: "Scanner", responsible: null },
  ]) => outsideEntries(viewer, { facts: factsOf(world()), botName: (id) => BOTS[id] ?? null, nameOfPerson: (id) => NAMES[id] ?? null, apiOn: (id) => api.includes(id), botIds: Object.keys(BOTS), agents });

  it("shows who manages a bot its API and its agents from outside, with who answers and whether one is stopped, never why", () => {
    expect(entries("gina")).toEqual([
      { kind: "api", botId: "billing", bot: "Billing" },
      { kind: "agent", botId: "billing", bot: "Billing", name: "Help desk", responsible: "Sam", stopped: true },
      { kind: "agent", botId: "stock", bot: "Stock", name: "Scanner", responsible: null },
    ]);
    expect(JSON.stringify(entries("gina"))).not.toMatch(/secret/);
  });

  it("shows a person their own agent's, and nobody else who does not manage the bot", () => {
    expect(entries("ana")).toEqual([{ kind: "api", botId: "ana-bot", bot: "Ana" }]);
    for (const viewer of ["bruno", "sam"]) expect(entries(viewer), viewer).toEqual([]);
  });

  it("drops an API turned off and an agent revoked", () => {
    expect(entries("gina", [], [])).toEqual([]);
  });
});

// Between two groups' bots (L10): the responsibles read what was asked and answered, and the web configures.
describe("a link between two groups' bots, on the web", () => {
  const between = (over: Partial<AgentLink> = {}): AgentLink => linkRecord({
    id: "g1", from: { kind: "group", id: "sales", scope: "bots-coordinator" }, to: { kind: "group", id: "finance", scope: "bots-coordinator" },
    requestedBy: "sam", grantedBy: "gina", released: {}, ...over,
  });
  // Rita answers for the company, above both groups; Sam leads Sales and Gina leads Finance.
  const at = () => {
    const made = world();
    made.parents.set("sales", "company");
    made.parents.set("finance", "company");
    made.leads.set("company", "rita");
    return made;
  };
  const of = (viewer: string, link = between(), over: Partial<LinkViewDeps> = {}) => linkViews([link], viewer, deps({ facts: factsOf(at()), ...over }))[0];
  const leading = (): LinkViewDeps["facts"] => {
    const facts = factsOf(at());
    // As the server: who answers above leads too, and the permission over bots leads every group.
    return { ...facts, leadsGroup: (person, group) => facts.answersFor(person, group) || facts.isAdmin(person) };
  };

  it("lets the responsibles of both groups and of those above read what was asked and answered", () => {
    for (const viewer of ["sam", "gina", "rita"]) expect(of(viewer, between(), { facts: leading() })).toMatchObject({ exchange: true });
  });

  it("never gives that reading by permission", () => {
    const seen = of("adm", between(), { facts: leading() });
    expect(seen).toBeDefined();
    expect(seen!.exchange).toBeUndefined();
    expect(readsExchange(between(), "adm", leading())).toBe(false);
    expect(readsExchange(between(), "ana", leading())).toBe(false);
  });

  it("gives no reading of a link between anything else, nor of an undone one", () => {
    const facts = leading();
    expect(readsExchange(linkRecord(), "bruno", facts)).toBe(false);
    expect(readsExchange(toBilling, "gina", facts)).toBe(false);
    expect(readsExchange(linkRecord({ from: { kind: "group", id: "sales", scope: "people" }, to: { kind: "bot", id: "billing" } }), "sam", facts)).toBe(false);
    expect(readsExchange(between({ state: "ended" }), "sam", facts)).toBe(false);
  });

  it("names each end's group and which of it enters", () => {
    expect(of("sam")!.from).toEqual({ kind: "group", name: "Sales", mine: true, groupId: "sales", scope: "bots-coordinator" });
  });

  it("offers who leads an end what the operations would let them do", () => {
    const facts = leading();
    expect(webActions(between(), "sam", facts, "owners")).toEqual(["limit", "pause", "end"]);
    expect(webActions(between({ grantedBy: null, state: "pending" }), "gina", facts, "owners")).toEqual(["accept", "limit", "pause", "end"]);
    expect(webActions(between({ grantedBy: null, state: "pending" }), "sam", facts, "owners")).toEqual(["limit", "pause", "end"]);
    expect(webActions(between({ toPausedBy: "gina" }), "gina", facts, "owners")).toEqual(["limit", "resume", "end"]);
    // Each side takes back only its own pause.
    expect(webActions(between({ toPausedBy: "gina" }), "sam", facts, "owners")).toEqual(["limit", "pause", "end"]);
    expect(webActions(between({ state: "pending" }), "adm", facts, "admin")).toContain("approve");
    expect(webActions(between(), "sam", facts, "admin")).not.toContain("approve");
    expect(webActions(between(), "ana", facts, "owners")).toEqual([]);
  });

  it("offers nothing new on any link that is not group to group", () => {
    const facts = leading();
    for (const link of [linkRecord({ grantedBy: null, state: "pending" }), linkRecord({ from: { kind: "group", id: "sales", scope: "people" }, to: { kind: "bot", id: "billing" } })]) {
      for (const viewer of ["ana", "bruno", "sam", "gina", "adm"]) {
        const actions = webActions(link, viewer, facts, "admin");
        expect(actions.filter((one) => one === "accept" || one === "approve" || one === "limit")).toEqual([]);
      }
    }
  });
});

describe("who may follow each request over a link", () => {
  const facts = () => deps().facts;
  const may = (viewer: string, link: AgentLink, asker: string) => requestReader(link, viewer, facts())?.(asker) ?? null;

  it("gives who asks only their own agent's, and who grants or manages the asked bot all of them", () => {
    expect(may("ana", ofBruno, "ana-bot")).toBe(true);
    expect(may("ana", ofBruno, "stock")).toBe(false);
    expect(may("bruno", ofBruno, "ana-bot")).toBe(true);
    expect(may("gina", toBilling, "ana-bot")).toBe(true);
  });

  it("gives a link of the administration to the reader it names, and to nobody for having made or approved it", () => {
    const made = { ...ofBruno, origin: "administration" as const, madeBy: "adm", grantedBy: "adm", adminBy: "adm" };
    expect([may("bruno", { ...made, readerId: "bruno" }, "ana-bot"), may("adm", { ...made, readerId: "bruno" }, "ana-bot"), may("adm", { ...made, readerId: null }, "ana-bot")]).toEqual([true, null, null]);
  });

  it("gives a member of an asking group their own and never a colleague's", () => {
    const fromSales = linkRecord({ id: "g", from: { kind: "group", id: "sales", scope: "people" }, to: { kind: "bot", id: "billing" }, grantedBy: "gina", released: {} });
    expect(may("ana", fromSales, "ana-bot")).toBe(true);
    expect(may("ana", fromSales, "bruno-bot")).toBe(false);
    // Leading the asking group gives nothing of what its people asked.
    expect(may("sam", fromSales, "ana-bot")).toBe(false);
  });

  it("gives who is no side of it nothing, whatever their permission, and nothing of an undone link", () => {
    for (const viewer of ["adm", "gina", "sam"]) expect(may(viewer, ofBruno, "ana-bot")).toBeNull();
    expect(may("bruno", { ...ofBruno, state: "ended" }, "ana-bot")).toBeNull();
  });

  it("marks the row for who may follow it", () => {
    const row = (viewer: string) => views(viewer, [ofBruno])[0];
    expect(row("ana")).toMatchObject({ history: true });
    expect(row("adm")).not.toHaveProperty("history");
  });

  it("says how many are under way and since when, to a side and to who administers", () => {
    const running = () => ({ count: 2, since: 5 });
    expect(views("adm", [ofBruno], { running })[0]).toMatchObject({ running: { count: 2, since: 5 } });
    expect(views("ana", [ofBruno], { running })[0]).toMatchObject({ running: { count: 2, since: 5 } });
  });
});

it("offers no accept of an invite whose asker is no longer active", () => {
  const groups = linkRecord({
    from: { kind: "group", id: "sales", scope: "bots-all" }, to: { kind: "group", id: "finance", scope: "bots-all" },
    state: "pending", requestedBy: "sam", grantedBy: null,
  });
  const at = world();
  expect(webActions(groups, "gina", factsOf(at), "owners")).toContain("accept");
  at.inactive.add("sam");
  expect(webActions(groups, "gina", factsOf(at), "owners")).not.toContain("accept");
});

describe("a link of the administration on the web", () => {
  const made = (over: Partial<AgentLink> = {}) => linkRecord({ origin: "administration", readerId: "bruno", grantedBy: "adm", ...over });

  it("says it is the administration's on every row of it, and of no other", () => {
    expect(views("adm", [made()])[0]).toMatchObject({ administration: true });
    expect(views("bruno", [made()])[0]).toMatchObject({ administration: true });
    expect(views("bruno", [ofBruno])[0]).not.toHaveProperty("administration");
  });

  it("offers to take it over only to who administers, and only when who made it lost the permission", () => {
    const facts = factsOf(world());
    expect(webActions(made(), "adm", facts, "owners")).toEqual(["limit", "pause", "end"]);
    expect(webActions(made({ grantedBy: "gina" }), "adm", facts, "owners")).toEqual(["accept", "limit", "pause", "end"]);
    for (const viewer of ["ana", "bruno", "gina", "sam"]) expect(webActions(made({ grantedBy: "gina" }), viewer, facts, "owners")).toEqual([]);
  });
});

// Delegation of 2026-12-31: the reader who no longer answers stops it too, and the yes is told who reads from then on.
describe("a link of the administration whose reader left the group", () => {
  const made = linkRecord({ from: { kind: "group", id: "finance", scope: "bots-coordinator" }, to: { kind: "group", id: "sales", scope: "bots-coordinator" }, origin: "administration", madeBy: "adm", grantedBy: "adm", readerId: "gina" });
  const offer = (over: Partial<LinkViewDeps> = {}) => views("adm", [made], over)[0]!;

  it("is offered to be taken over, naming who reads from then on only to who sees them", () => {
    expect(offer({ sees: () => true })).toMatchObject({ actions: ["accept", "limit", "pause", "end"], nextReader: { name: "Sam" } });
    expect(offer({ sees: () => false }).nextReader).toEqual({});
    expect(offer({}).nextReader).toEqual({});
  });

  it("says no new reader where the reader stays", () => {
    expect(views("adm", [{ ...made, readerId: "sam", grantedBy: "gina" }], { sees: () => true })[0]).not.toHaveProperty("nextReader");
  });

  it("says of one nobody is left to read that it is so, to who administers and of a group alone", () => {
    const deserted = { ...made, to: { kind: "group" as const, id: "nobody", scope: "bots-coordinator" as const } };
    expect(views("adm", [deserted])[0]).toMatchObject({ noReader: true });
    expect(offer()).not.toHaveProperty("noReader");
    expect(views("adm", [made, ofBruno]).some((view) => view.noReader)).toBe(false);
  });

  it("is not offered where nobody is left to read it", () => {
    const facts = factsOf(world());
    expect(webActions({ ...made, to: { kind: "group", id: "nobody", scope: "bots-coordinator" } }, "adm", facts, "owners")).toEqual(["limit", "pause", "end"]);
  });
});
