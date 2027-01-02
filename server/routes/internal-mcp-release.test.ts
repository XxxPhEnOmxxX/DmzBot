// The mcp_server actions that say which bots may use a resource of the company (ADR 0025) and open an internal address to
// MCP servers (ADR 0012): giving waits on a person, taking back is at once.
import { afterEach, describe, expect, it } from "vitest";

import { appResource, botTarget, groupTarget, mcpResource } from "../../shared/resource-grants.ts";
import type { MandateAnswer } from "../../shared/mandate.ts";
import { createResourceGrants } from "../identity/resource-grants.ts";
import { StudioRefusal, type StudioOperations } from "../studio/apply.ts";
import { activePerson, temporaryIdentity } from "../identity/test-fixtures.ts";
import { personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createStudioOperations } from "../studio/apply.ts";
import { createChanges } from "../studio/changes.ts";
import { resourceFamily } from "../studio/resource-operations.ts";
import type { StudioViewer } from "../studio/structure.ts";
import { createResourceRelease } from "../resource-release.ts";
import { createAddressList } from "./internal-addresses.ts";
import type { InternalAddress } from "../internal-addresses.ts";
import { createMcpShare, type McpShareDeps, type ShareProposal } from "./internal-mcp-release.ts";

const closes: (() => void)[] = [];
afterEach(() => { for (const close of closes.splice(0)) close(); });

const BOTS = [{ id: "b-kiwi", name: "Kiwi" }, { id: "b-fig", name: "Fig" }, { id: "b-twin1", name: "Twin" }, { id: "b-twin2", name: "Twin" }];
const http = (url: string, extra: object = {}) => ({ type: "http", url, headers: {}, enabled: true, ...extra });

interface Options {
  unattended?: { responsible?: string };
  mandate?: MandateAnswer;
  lacks?: string[];
  readOutside?: boolean;
  soloMachine?: boolean;
  /** The Studio's executor answers, as a person who holds these permissions. */
  studio?: string[];
  /** What each bot leaves out, by id. */
  choices?: Record<string, Partial<ReturnType<McpShareDeps["everyBot"]>[number]>>;
  /** Bots this conversation may not be told of, by id. */
  untold?: string[];
}

const GROUPS = [{ id: "g-sales", name: "Sales" }, { id: "g-desk", name: "Desk" }, { id: "g-ops1", name: "Ops" }, { id: "g-ops2", name: "Ops" }];
/** Kiwi sits in Desk, inside Sales. */
const LINES: Record<string, string[]> = { "b-kiwi": ["g-desk", "g-sales"] };

function fixture(options: Options = {}, through: (operations: StudioOperations) => StudioOperations = (operations) => operations) {
  const { db, close } = temporaryIdentity();
  closes.push(close);
  const grants = createResourceGrants(db);
  grants.readGroupsWith({ botIds: () => BOTS.map((bot) => bot.id), lineOf: (id) => LINES[id] ?? [], nameOf: (id) => GROUPS.find((one) => one.id === id)?.name });
  const servers: Record<string, unknown> = { erp: http("https://erp.example/mcp"), gmail: http("https://mail.example/mcp"), mine: http("https://mine.example/mcp", { bot: "b-kiwi" }) };
  let entries: InternalAddress[] = [];
  const dns: Record<string, string[]> = { "erp.lan": ["10.0.0.5"], "meta.lan": ["169.254.169.254"] };
  const audit: string[] = [];
  const asked: string[] = [];
  const cards: ShareProposal[] = [];
  const addresses = createAddressList({
    entries: () => entries,
    save: (next) => { entries = next; },
    record: (actor, event, details) => audit.push(`${actor} ${event} ${details.list} ${details.address}`),
    changed: () => {},
    ownPort: () => false,
    resolve: async (host) => (dns[host] ?? []).map((address) => ({ address })),
  });
  const release = createResourceRelease({
    grants,
    mcpServers: () => servers,
    connectedApps: async () => ["gmail", "notion"],
    personApps: () => ["notion"],
    bot: (id) => BOTS.find((bot) => bot.id === id) ?? null,
    cutTakesEffect: () => "next-turn",
  });
  const boss = activePerson(db, "ada@x.test", "admin").id;
  const unseen = new Set<string>(), answered: (string | null)[] = [];
  const viewer: StudioViewer = {
    person: personKeyOf(boss),
    auth: { kind: "session", via: "cookie", session: { id: "s", userId: boss }, principal: { permissions: new Set(options.studio ?? []) } } as unknown as RequestAuth,
    visible: { bot: (id: string) => !unseen.has(id), level: () => "edit" } as unknown as StudioViewer["visible"],
  };
  const units = new Map(GROUPS.map((one) => [one.id, { name: one.name, parentId: one.id === "g-desk" ? "g-sales" : null, archived: false }]));
  const operations = createStudioOperations({
    families: [resourceFamily({
      release, bots: () => BOTS, units: () => units, cutTakesEffect: () => "next-turn", opens: () => true, saveServers: () => {},
      pauses: { paused: () => false, manages: () => true, set: async () => {} },
    })],
    asNow: (who) => who, changes: createChanges(db), version: () => 1, personId: () => boss, nodeName: () => null,
  });
  const history = () => (db.prepare("SELECT via, bot_id, operations FROM org_changes ORDER BY at, rowid").all() as { via: string; bot_id: string; operations: string }[])
    .map((row) => ({ via: row.via, bot: row.bot_id, ...(JSON.parse(row.operations) as { op: string; node: string }[])[0]! }));
  const deps: McpShareDeps = {
    release,
    studio: (person) => {
      answered.push(person);
      return options.studio ? { operations: through(operations), viewer, botId: "b-kiwi" } : null;
    },
    bots: () => BOTS.filter((bot) => !options.untold?.includes(bot.id)),
    everyBot: () => BOTS.map((bot) => ({ ...bot, ...options.choices?.[bot.id] })),
    groups: () => GROUPS,
    stands: (node) => [...BOTS.map((bot) => `bot:${bot.id}`), ...GROUPS.map((group) => `unit:${group.id}`), "company"].includes(node),
    lineOf: (botId) => LINES[botId] ?? [],
    unattended: () => options.unattended ?? null,
    askMandate: (target) => { asked.push(target); return options.mandate ?? { kind: "not-unattended" }; },
    may: (_person, permission) => !options.lacks?.includes(permission),
    readOutside: () => options.readOutside ?? false,
    addresses: () => (options.soloMachine ? null : addresses),
    actor: () => "person-ada",
    propose: (proposal) => { cards.push(proposal); return { text: "A card is now visible to the person." }; },
    language: () => undefined,
  };
  const share = createMcpShare(deps);
  const lastChange = () => (db.prepare("SELECT id FROM org_changes ORDER BY at DESC, rowid DESC").get() as { id: string }).id;
  return { share, grants, servers, cards, audit, asked, dns, entries: () => entries, operations, viewer, history, lastChange, unseen, answered };
}

describe("release", () => {
  it("shows a card and grants nothing until the person says yes", async () => {
    const t = fixture();
    const out = await t.share.act("release", { name: "erp", bots: ["kiwi"] });
    expect(out).toMatchObject({ status: 202 });
    expect(t.grants.list()).toEqual([]);
    expect(t.cards).toEqual([expect.objectContaining({ action: "release", name: "erp", bots: ["b-kiwi"] })]);
    expect(t.cards[0]!.subtitle).toContain("Kiwi");
    expect(t.cards[0]!.subtitle).toContain("MCP server at https://erp.example/mcp");

    await expect(t.share.apply(t.cards[0]!, "person-bo")).resolves.toMatchObject({ state: "applied" });
    expect(t.grants.list().map((row) => [row.resource, row.target, row.grantedBy])).toEqual([["mcp:erp", "bot:b-kiwi", "person-bo"]]);
  });

  it("adds to who already has it, and asks nothing when nothing changes", async () => {
    const t = fixture();
    t.grants.grant(mcpResource("erp"), botTarget("b-fig"), "cli");
    await t.share.act("release", { name: "erp", bots: ["Kiwi"] });
    await t.share.apply(t.cards[0]!, "person-bo");
    expect(t.grants.list().map((row) => row.target)).toEqual(["bot:b-fig", "bot:b-kiwi"]);

    await expect(t.share.act("release", { name: "erp", bots: ["fig"] })).resolves.toMatchObject({ status: 200 });
    expect(t.cards).toHaveLength(1);
  });

  it("releases a connected app of the company as app:<slug>, apart from a server of the same name", async () => {
    const t = fixture();
    await t.share.act("release", { name: "app:gmail", bots: ["all"] });
    expect(t.cards[0]!.subtitle).toContain("Connected app of the company: gmail");
    await t.share.apply(t.cards[0]!, "person-bo");
    expect(t.grants.list().map((row) => [row.resource, row.target])).toEqual([["app:gmail", "all"]]);
    expect(t.grants.granted("b-kiwi", mcpResource("gmail"))).toBe(false);
  });

  it("refuses what is not the company's and bots it cannot tell apart", async () => {
    const t = fixture();
    for (const name of ["mine", "app:notion", "nothing"]) {
      await expect(t.share.act("release", { name, bots: ["all"] })).resolves.toMatchObject({ status: 404 });
    }
    await expect(t.share.act("release", { name: "erp", bots: ["Nobody"] })).resolves.toMatchObject({ status: 404 });
    await expect(t.share.act("release", { name: "erp", bots: ["Twin"] })).resolves.toMatchObject({ status: 409 });
    await expect(t.share.act("release", { name: "erp" })).resolves.toMatchObject({ status: 400 });
    expect(t.cards).toEqual([]);
  });

  it("does not apply a card whose server now reaches somewhere else", async () => {
    const t = fixture();
    await t.share.act("release", { name: "erp", bots: ["Kiwi"] });
    t.servers.erp = http("https://elsewhere.example/mcp");
    await expect(t.share.apply(t.cards[0]!, "person-bo")).resolves.toMatchObject({ state: "failed" });
    expect(t.grants.list()).toEqual([]);
  });

  it("is refused in a conversation that read outside content, pointing to the screen", async () => {
    const t = fixture({ readOutside: true });
    const out = await t.share.act("release", { name: "erp", bots: ["all"] });
    expect(out).toMatchObject({ status: 403, error: expect.stringContaining("themselves in Apps") });
    expect(t.cards).toEqual([]);
  });
});

describe("release with nobody watching", () => {
  const unattended = { responsible: "key-ada" };

  it("is refused without Give access in the mandate", async () => {
    const t = fixture({ unattended, mandate: { kind: "refuse", reason: "outside-mandate", message: "Not authorised." } });
    await expect(t.share.act("release", { name: "erp", bots: ["all"] })).resolves.toEqual({ status: 403, error: "Not authorised." });
    expect(t.asked).toEqual(["erp"]);
    expect(t.grants.list()).toEqual([]);
    expect(t.cards).toEqual([]);
  });

  it("releases at once when the mandate allows it and the responsible manages connections", async () => {
    const t = fixture({ unattended, mandate: { kind: "allow" } });
    await expect(t.share.act("release", { name: "erp", bots: ["all"] })).resolves.toMatchObject({ status: 200 });
    expect(t.grants.list().map((row) => [row.target, row.grantedBy])).toEqual([["all", "person-ada"]]);
  });

  it("is refused when the responsible does not manage connections, and while it waits for an answer", async () => {
    for (const options of [{ unattended, mandate: { kind: "allow" }, lacks: ["connectors.manage"] }, { unattended, mandate: { kind: "wait", pendingId: "p" } }] as const) {
      const t = fixture(options as Options);
      await expect(t.share.act("release", { name: "erp", bots: ["all"] })).resolves.toMatchObject({ status: 403 });
      expect(t.grants.list()).toEqual([]);
    }
  });
});

describe("withdraw", () => {
  it("takes it from the groups too when it is taken from all, and leaves them when it is taken from one bot", async () => {
    const t = fixture();
    t.grants.setTargets(mcpResource("erp"), [botTarget("b-kiwi"), botTarget("b-fig"), groupTarget("sales")], "cli");
    await t.share.act("withdraw", { name: "erp", bots: ["Kiwi"] });
    expect(t.grants.list().map((row) => row.target)).toEqual(["bot:b-fig", "group:sales"]);
    await t.share.act("withdraw", { name: "erp", bots: ["all"] });
    expect(t.grants.list()).toEqual([]);
  });

  it("takes the release back at once, without a card, even in a conversation that read outside content", async () => {
    const t = fixture({ readOutside: true });
    t.grants.setTargets(mcpResource("erp"), [botTarget("b-kiwi"), botTarget("b-fig")], "cli");
    const out = await t.share.act("withdraw", { name: "erp", bots: ["Kiwi"] });
    expect(out).toMatchObject({ status: 200, text: expect.stringContaining("next turn") });
    expect(t.grants.list().map((row) => row.target)).toEqual(["bot:b-fig"]);
    expect(t.cards).toEqual([]);
  });

  it("says the bot keeps a resource every bot has, instead of claiming it was taken", async () => {
    const t = fixture();
    t.grants.grant(appResource("gmail"), "all", "cli");
    const out = await t.share.act("withdraw", { name: "app:gmail", bots: ["Kiwi"] });
    expect(out).toMatchObject({ status: 409, error: expect.stringContaining("every bot") });
    expect(t.grants.granted("b-kiwi", appResource("gmail"))).toBe(true);

    await expect(t.share.act("withdraw", { name: "app:gmail", bots: ["all"] })).resolves.toMatchObject({ status: 200 });
    expect(t.grants.list()).toEqual([]);
  });
});

describe("internal addresses", () => {
  const address = "http://erp.lan:8000";

  it("shows the checked IPs on a card and opens the address to MCP servers only after the yes", async () => {
    const t = fixture();
    await expect(t.share.act("release_address", { address })).resolves.toMatchObject({ status: 202 });
    expect(t.entries()).toEqual([]);
    expect(t.cards[0]).toMatchObject({ action: "release_address", name: address });
    expect(t.cards[0]!.subtitle).toContain("10.0.0.5");

    await expect(t.share.apply(t.cards[0]!, "person-bo")).resolves.toMatchObject({ state: "applied" });
    expect(t.entries()).toMatchObject([{ use: "mcp", host: "erp.lan", port: 8000, addresses: ["10.0.0.5"] }]);
    expect(t.audit).toEqual([`person-bo agents.address-added mcp ${address}`]);
  });

  it("does not open an address that now leads elsewhere", async () => {
    const t = fixture();
    await t.share.act("release_address", { address });
    t.dns["erp.lan"] = ["10.0.0.9"];
    await expect(t.share.apply(t.cards[0]!, "person-bo")).resolves.toMatchObject({ state: "failed" });
    expect(t.entries()).toEqual([]);
  });

  it("shows the map no preview of an address that now leads elsewhere", async () => {
    const t = fixture();
    await t.share.act("release_address", { address });
    await expect(t.share.seen(t.cards[0]!, "person-bo")).resolves.toMatchObject({ nodes: [], preview: { confirm: true } });
    t.dns["erp.lan"] = ["10.0.0.9"];
    await expect(t.share.seen(t.cards[0]!, "person-bo")).resolves.toBeNull();
  });

  it("never makes a card for an address that can't be released", async () => {
    const t = fixture();
    for (const bad of ["http://meta.lan:80", "http://unknown.lan:80", "not an address"]) {
      await expect(t.share.act("release_address", { address: bad })).resolves.toMatchObject({ status: 400 });
    }
    expect(t.cards).toEqual([]);
  });

  it("is never opened by an automation, whatever its mandate, nor after outside content", async () => {
    for (const options of [{ unattended: { responsible: "key-ada" }, mandate: { kind: "allow" } as const }, { readOutside: true }]) {
      const t = fixture(options);
      await expect(t.share.act("release_address", { address })).resolves.toMatchObject({ status: 403 });
      expect(t.cards).toEqual([]);
      expect(t.entries()).toEqual([]);
    }
  });

  it("closes an address at once", async () => {
    const t = fixture();
    await t.share.act("release_address", { address });
    await t.share.apply(t.cards[0]!, "person-bo");
    await expect(t.share.act("withdraw_address", { address })).resolves.toMatchObject({ status: 200 });
    expect(t.entries()).toEqual([]);
    await expect(t.share.act("withdraw_address", { address })).resolves.toMatchObject({ status: 404 });
  });

  it("does not exist on a server used on one computer", async () => {
    const t = fixture({ soloMachine: true });
    await expect(t.share.act("release_address", { address })).resolves.toMatchObject({ status: 409 });
  });
});

describe("who may use each resource", () => {
  it("says it for a server and lists the company's apps", async () => {
    const t = fixture();
    t.grants.grant(mcpResource("erp"), botTarget("b-kiwi"), "cli");
    t.grants.grant(appResource("gmail"), "all", "cli");
    expect(t.share.releaseOf("erp")).toEqual({ releasedTo: ["Kiwi"] });
    expect(t.share.releaseOf("gmail")).toEqual({ releasedTo: [] });
    await expect(t.share.apps()).resolves.toEqual([{ name: "app:gmail", releasedTo: ["all"] }]);
  });
});

describe("who goes without what is released to them", () => {
  const without = { mcpServers: [] };

  it("names a bot that a group's release reaches, through a group inside it, and that blocks the server", () => {
    const t = fixture({ choices: { "b-kiwi": without, "b-fig": without } });
    t.grants.setTargets(mcpResource("erp"), [groupTarget("g-sales")], "cli");
    // Fig blocks it too, but is not in the group.
    expect(t.share.releaseOf("erp")).toEqual({ releasedTo: ["group:Sales"], except: ["Kiwi"] });
  });

  it("names them under a release to every bot, and under a bot's own release", () => {
    const t = fixture({ choices: { "b-fig": { mcpServers: ["gmail"] }, "b-kiwi": { mcpServers: ["erp"] } } });
    t.grants.setTargets(mcpResource("erp"), ["all"], "cli");
    expect(t.share.releaseOf("erp")).toEqual({ releasedTo: ["all"], except: ["Fig"] });
    t.grants.setTargets(mcpResource("erp"), [botTarget("b-fig")], "cli");
    expect(t.share.releaseOf("erp")).toEqual({ releasedTo: ["Fig"], except: ["Fig"] });
  });

  it("counts a bot whose tool selection leaves the server out", () => {
    const t = fixture({ choices: { "b-kiwi": { toolScope: { deny: ["mcp:erp:*"] } } } });
    t.grants.setTargets(mcpResource("erp"), ["all"], "cli");
    expect(t.share.releaseOf("erp")).toEqual({ releasedTo: ["all"], except: ["Kiwi"] });
  });

  it("counts, and does not name, who this conversation may not be told of", () => {
    const one = fixture({ untold: ["b-kiwi"], choices: { "b-kiwi": without, "b-fig": without } });
    one.grants.setTargets(mcpResource("erp"), ["all"], "cli");
    expect(one.share.releaseOf("erp").except).toEqual(["Fig", "another bot"]);
    const two = fixture({ untold: ["b-kiwi", "b-fig"], choices: { "b-kiwi": without, "b-fig": without } });
    two.grants.setTargets(mcpResource("erp"), ["all"], "cli");
    expect(two.share.releaseOf("erp").except).toEqual(["2 other bots"]);
  });

  it("says the same of a company app a bot does without", async () => {
    const t = fixture({ choices: { "b-kiwi": { composio: false }, "b-fig": { connectorTools: {} }, "b-twin1": { connectorTools: { gmail: { tools: [] } } } } });
    await expect(t.share.apps()).resolves.toEqual([{ name: "app:gmail", releasedTo: [] }]);
    t.grants.setTargets(appResource("gmail"), ["all"], "cli");
    await expect(t.share.apps()).resolves.toEqual([{ name: "app:gmail", releasedTo: ["all"], except: ["Kiwi", "Fig"] }]);
  });
});

describe("what release and withdraw answer about a bot that goes without it", () => {
  const without = { mcpServers: [] };
  const LEFT = "It is left out by Kiwi, so its tools don't reach that bot.";
  const text = async (out: Promise<object>) => (await out as { text: string }).text;

  it("does not say a bot already has what it leaves out", async () => {
    const t = fixture({ choices: { "b-kiwi": without } });
    t.grants.setTargets(mcpResource("erp"), [groupTarget("g-sales")], "cli");
    await expect(text(t.share.act("release", { name: "erp", bots: ["group:Sales"] }))).resolves.toBe(`Nothing changed: erp is already released there. ${LEFT}`);
    t.grants.setTargets(mcpResource("erp"), ["all"], "cli");
    await expect(text(t.share.act("release", { name: "erp", bots: ["Kiwi"] }))).resolves.toBe(`Nothing changed: erp is already released there. ${LEFT}`);
    // The others asked for do have it.
    await expect(text(t.share.act("release", { name: "erp", bots: ["Fig"] }))).resolves.toBe("Every bot already has it, so nothing changed.");
  });

  it("does not promise the tools to a bot that leaves them out, on a card or with the mandate", async () => {
    const asked = fixture({ choices: { "b-kiwi": without } });
    await asked.share.act("release", { name: "erp", bots: ["Kiwi", "Fig"] });
    await expect(asked.share.apply(asked.cards[0]!, "person-bo")).resolves.toEqual({ state: "applied", text: `Released erp. Its tools arrive on the next turn of each bot that uses it. ${LEFT}` });
    expect(asked.grants.list().map((row) => row.target)).toEqual(["bot:b-fig", "bot:b-kiwi"]);

    const alone = fixture({ unattended: { responsible: "key-ada" }, mandate: { kind: "allow" }, untold: ["b-kiwi"], choices: { "b-kiwi": without, "b-fig": without } });
    await expect(text(alone.share.act("release", { name: "erp", bots: ["all"] }))).resolves.toBe("Released erp. Its tools arrive on the next turn of each bot that uses it. It is left out by Fig, another bot, so its tools don't reach them.");
  });

  it("does not say a bot has it through a group when it leaves it out", async () => {
    const t = fixture({ choices: { "b-kiwi": without } });
    t.grants.setTargets(mcpResource("erp"), [groupTarget("g-sales")], "cli");
    const said = await text(t.share.act("withdraw", { name: "erp", bots: ["Kiwi"] }));
    expect(said).toBe("Nothing changed. erp stays released to Kiwi through group:Sales, though that bot leaves it out; withdraw group:Sales to take the release from every bot there.");
    expect(t.grants.list().map((row) => row.target)).toEqual(["group:g-sales"]);
  });
});

describe("release to a group", () => {
  const targets = (t: ReturnType<typeof fixture>) => t.grants.list().map((row) => row.target);

  it("names the group on the card, and grants it only on the yes", async () => {
    const t = fixture();
    await expect(t.share.act("release", { name: "erp", bots: ["group:sales", "Fig"] })).resolves.toMatchObject({ status: 202 });
    expect(t.cards[0]!.subtitle).toContain("Fig, the group Sales");
    expect(targets(t)).toEqual([]);
    await expect(t.share.apply(t.cards[0]!, "person-bo")).resolves.toMatchObject({ state: "applied" });
    expect(targets(t)).toEqual(["bot:b-fig", "group:g-sales"]);
    await expect(t.share.act("release", { name: "erp", bots: ["group:Sales"] })).resolves.toMatchObject({ status: 200 });
    expect(t.cards).toHaveLength(1);
    expect(t.share.releaseOf("erp")).toEqual({ releasedTo: ["Fig", "group:Sales"] });
  });

  it("refuses a group it does not know or cannot tell apart, and a card whose group is gone", async () => {
    const t = fixture();
    await expect(t.share.act("release", { name: "erp", bots: ["group:Nobody"] })).resolves.toMatchObject({ status: 404 });
    await expect(t.share.act("release", { name: "erp", bots: ["group:Ops"] })).resolves.toMatchObject({ status: 409 });
    expect(t.cards).toEqual([]);
    await expect(t.share.apply({ ...(await cardFor(t, "group:Sales")), bots: ["group:g-removed"] }, "person-bo")).resolves.toMatchObject({ state: "failed" });
    expect(targets(t)).toEqual([]);
  });

  it("is refused with nobody watching and no Give access, and applied when the mandate allows it", async () => {
    const unattended = { responsible: "key-ada" };
    const refused = fixture({ unattended, mandate: { kind: "refuse", reason: "outside-mandate", message: "Not authorised." } });
    await expect(refused.share.act("release", { name: "erp", bots: ["group:Sales"] })).resolves.toMatchObject({ status: 403 });
    expect(targets(refused)).toEqual([]);
    const allowed = fixture({ unattended, mandate: { kind: "allow" } as MandateAnswer });
    await expect(allowed.share.act("release", { name: "erp", bots: ["group:Sales"] })).resolves.toMatchObject({ status: 200 });
    expect(targets(allowed)).toEqual(["group:g-sales"]);
  });

  it("takes it from a group, and says when a bot has it through one instead of claiming it was taken", async () => {
    const t = fixture();
    t.grants.setTargets(mcpResource("erp"), [botTarget("b-fig"), groupTarget("g-sales")], "cli");
    const out = await t.share.act("withdraw", { name: "erp", bots: ["Kiwi"] });
    expect(out).toMatchObject({ status: 200, text: expect.stringContaining("Kiwi has it through group:Sales") });
    expect((out as { text: string }).text).not.toContain("Withdrew");
    expect(targets(t)).toEqual(["bot:b-fig", "group:g-sales"]);
    t.grants.grant(mcpResource("erp"), botTarget("b-kiwi"), "cli");
    await expect(t.share.act("withdraw", { name: "erp", bots: ["Kiwi"] })).resolves.toMatchObject({ text: expect.stringMatching(/Withdrew erp.*Kiwi has it through group:Sales/) });
    expect(targets(t)).toEqual(["bot:b-fig", "group:g-sales"]);
    await expect(t.share.act("withdraw", { name: "erp", bots: ["group:Sales"] })).resolves.toMatchObject({ text: expect.stringContaining("Withdrew erp") });
    expect(targets(t)).toEqual(["bot:b-fig"]);
  });

  it("teaches the group form only where there are groups", () => {
    expect(fixture().share.groupsHint()).toContain('bots ["group:<name>"]');
    expect(fixture().share.groupsHint()).toContain("Sales, Desk");
  });
});

async function cardFor(t: ReturnType<typeof fixture>, group: string) {
  await t.share.act("release", { name: "erp", bots: [group] });
  return t.cards.at(-1)!;
}


describe("by the Studio's executor", () => {
  const manager = { studio: ["connectors.manage"] };
  const targets = (t: ReturnType<typeof fixture>) => t.grants.list().map((row) => row.target);

  it("keeps a yes to a card in the history, a node for each, and it can be undone", async () => {
    const t = fixture(manager);
    await t.share.act("release", { name: "erp", bots: ["Fig", "group:Sales"] });
    expect(t.history()).toEqual([]);
    await expect(t.share.apply(t.cards[0]!, "person-bo")).resolves.toMatchObject({ state: "applied" });
    expect(targets(t)).toEqual(["bot:b-fig", "group:g-sales"]);
    expect(t.answered.at(-1)).toBe("person-bo");
    expect(t.history()).toEqual([
      expect.objectContaining({ via: "bot", bot: "b-kiwi", op: "release_resource", node: "bot:b-fig" }),
      expect.objectContaining({ via: "bot", bot: "b-kiwi", op: "release_resource", node: "unit:g-sales" }),
    ]);
    await t.operations.undo(t.viewer, t.lastChange());
    expect(targets(t)).toEqual(["bot:b-fig"]);
  });

  it("releases to all at the root of the company", async () => {
    const t = fixture(manager);
    await t.share.act("release", { name: "erp", bots: ["all"] });
    await t.share.apply(t.cards[0]!, "person-bo");
    expect(targets(t)).toEqual(["all"]);
    expect(t.history()).toEqual([expect.objectContaining({ node: "company" })]);
  });

  it("withdraws at once with no card, in the history, and keeps the words of today", async () => {
    const t = fixture(manager);
    t.grants.setTargets(mcpResource("erp"), [botTarget("b-kiwi"), botTarget("b-fig"), groupTarget("g-sales")], "cli");
    const out = await t.share.act("withdraw", { name: "erp", bots: ["Fig", "group:Sales"] });
    expect(out).toMatchObject({ status: 200, text: expect.stringContaining("Withdrew erp. It takes effect from each bot's next turn.") });
    expect(targets(t)).toEqual(["bot:b-kiwi"]);
    expect(t.cards).toEqual([]);
    expect(t.history().map((row) => row.node)).toEqual(["bot:b-fig", "unit:g-sales"]);
    expect(t.answered.at(-1)).toBeNull();
  });

  it("takes everything from all, a withdraw for each node released, each as the screen's", async () => {
    const t = fixture(manager);
    t.grants.setTargets(mcpResource("erp"), [botTarget("b-kiwi"), groupTarget("g-sales")], "cli");
    const out = await t.share.act("withdraw", { name: "erp", bots: ["all"] });
    expect(out).toMatchObject({ status: 200, text: "Withdrew erp from Kiwi, group:Sales. It takes effect from each bot's next turn." });
    expect(targets(t)).toEqual([]);
    expect(t.history().map((row) => [row.op, row.node])).toEqual([["withdraw_resource", "bot:b-kiwi"], ["withdraw_resource", "unit:g-sales"]]);
    await t.operations.undo(t.viewer, t.lastChange());
    expect(targets(t)).toEqual(["group:g-sales"]);
  });

  it("takes it from the company when it was released to all", async () => {
    const t = fixture(manager);
    t.grants.setTargets(mcpResource("erp"), ["all"], "cli");
    await expect(t.share.act("withdraw", { name: "erp", bots: ["all"] })).resolves.toMatchObject({ text: expect.stringContaining("Withdrew erp from every bot.") });
    expect(targets(t)).toEqual([]);
    expect(t.history().map((row) => row.node)).toEqual(["company"]);
  });

  it("leaves a node the one asking does not see, and never names it", async () => {
    const t = fixture(manager);
    t.grants.setTargets(mcpResource("erp"), [botTarget("b-kiwi"), botTarget("b-fig")], "cli");
    t.unseen.add("b-kiwi");
    const out = await t.share.act("withdraw", { name: "erp", bots: ["all"] });
    expect(out).toMatchObject({ status: 200, text: expect.stringContaining("Withdrew erp from Fig.") });
    expect((out as { text: string }).text).not.toContain("Kiwi");
    expect((out as { text: string }).text).toContain("Other bots you can't see may still have it.");
    expect(targets(t)).toEqual(["bot:b-kiwi"]);
    expect(t.history().map((row) => row.node)).toEqual(["bot:b-fig"]);
  });

  it("says nothing of what is unseen when all it was released to was taken", async () => {
    const t = fixture(manager);
    t.grants.setTargets(mcpResource("erp"), [botTarget("b-kiwi"), botTarget("b-fig")], "cli");
    const out = await t.share.act("withdraw", { name: "erp", bots: ["all"] });
    expect((out as { text: string }).text).not.toContain("you can't see");
    expect(targets(t)).toEqual([]);
  });

  it("says nothing of a release left over for a bot or a group that is gone", async () => {
    const t = fixture(manager);
    t.grants.setTargets(mcpResource("erp"), [botTarget("b-fig"), botTarget("b-gone"), groupTarget("g-gone")], "cli");
    const out = await t.share.act("withdraw", { name: "erp", bots: ["all"] });
    expect(out).toMatchObject({ status: 200, text: expect.stringContaining("Withdrew erp from Fig.") });
    expect((out as { text: string }).text).not.toContain("you can't see");
  });

  it("keeps what was written, and can undo it, when a later node fails", async () => {
    let writes = 0;
    const t = fixture(manager, (operations) => ({ ...operations, apply: (...asked: Parameters<typeof operations.apply>) => {
      if (++writes === 2) throw new StudioRefusal(409, "stale", "server.studio.since.hidden");
      return operations.apply(...asked);
    } }));
    t.grants.setTargets(mcpResource("erp"), [botTarget("b-kiwi"), botTarget("b-fig")], "cli");
    const out = await t.share.act("withdraw", { name: "erp", bots: ["all"] });
    expect(out).toMatchObject({ status: 409, error: expect.stringContaining("Only 1 of 2 were done. ") });
    expect(targets(t)).toHaveLength(1);
    expect(t.history()).toHaveLength(1);
    await t.operations.undo(t.viewer, t.lastChange());
    expect(targets(t)).toEqual(["bot:b-fig", "bot:b-kiwi"]);
  });

  it("takes nothing from all for who does not manage connections", async () => {
    const t = fixture({ studio: [] });
    t.grants.setTargets(mcpResource("erp"), [botTarget("b-fig")], "cli");
    await expect(t.share.act("withdraw", { name: "erp", bots: ["all"] })).resolves.toMatchObject({ status: 403 });
    expect(targets(t)).toEqual(["bot:b-fig"]);
  });

  it("changes nothing for who does not manage connections", async () => {
    const t = fixture({ studio: [] });
    t.grants.setTargets(mcpResource("erp"), [botTarget("b-fig")], "cli");
    await expect(t.share.act("withdraw", { name: "erp", bots: ["Fig"] })).resolves.toMatchObject({ status: 403 });
    expect(targets(t)).toEqual(["bot:b-fig"]);
    expect(t.history()).toEqual([]);
    await t.share.act("release", { name: "erp", bots: ["Kiwi"] });
    await expect(t.share.apply(t.cards[0]!, "person-bo")).resolves.toMatchObject({ state: "failed" });
    expect(targets(t)).toEqual(["bot:b-fig"]);
  });

  it("takes from none when one of them is refused", async () => {
    const t = fixture(manager);
    t.grants.setTargets(mcpResource("erp"), [botTarget("b-kiwi"), botTarget("b-fig")], "cli");
    t.unseen.add("b-kiwi");
    await expect(t.share.act("withdraw", { name: "erp", bots: ["Kiwi", "Fig"] })).resolves.toMatchObject({ status: 404 });
    expect(targets(t)).toEqual(["bot:b-fig", "bot:b-kiwi"]);
    expect(t.history()).toEqual([]);
  });

  it("is left alone by an automation", async () => {
    const t = fixture({ ...manager, unattended: { responsible: "key-ada" }, mandate: { kind: "allow" } });
    await expect(t.share.act("release", { name: "erp", bots: ["all"] })).resolves.toMatchObject({ status: 200 });
    await expect(t.share.act("withdraw", { name: "erp", bots: ["all"] })).resolves.toMatchObject({ status: 200 });
    expect(t.history()).toEqual([]);
    expect(t.answered).toEqual([]);
  });
});
