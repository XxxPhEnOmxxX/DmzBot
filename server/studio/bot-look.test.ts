import { describe, expect, it } from "vitest";

import type { StudioItem, StudioNode, StudioPlace, StudioView } from "../../shared/studio.ts";
import { candidates, lookFor, MAX_LOOKED, sharedView, sharedViewer, summary } from "./bot-look.ts";
import type { StudioViewer } from "./structure.ts";

const can = (...ops: string[]) => ops.map((op) => ({ op, allowed: true }));
const node = (id: string, name: string, more: Partial<StudioNode> = {}): StudioNode => ({ id, kind: id.split(":")[0]!, name, can: [], ...more });
const item = (holder: string, family: string, name: string, more: Partial<StudioItem> = {}): StudioItem => ({ id: `${holder}/${family}/${name}`, holder, family, name, meaning: "granted", origin: { kind: "inherited" }, can: [], ...more });
const view = (nodes: StudioNode[], places: StudioPlace[], items: StudioItem[] = [], more: Partial<StudioView> = {}): StudioView => ({ version: "v", root: "company", nodes, places, items, links: [], unavailable: [], ...more });

const COMPANY = node("company", "Empresa", { can: can("create_group", "receive_bot") });
const BUYING = node("unit:buy", "Compras", { can: can("change_group", "pause") }), SHOP = node("unit:shop", "Manutenção", { state: "paused" });
const ANA = node("bot:a", "Ana", { can: can("pause", "manage_bot", "move_bot") }), OTHER = node("bot:b", "Ana"), QUOTES = node("bot:q", "Cotação");
const PLACES: StudioPlace[] = [
  { node: "unit:buy", parent: "company" }, { node: "unit:shop", parent: "company" }, { node: "bot:a", parent: "unit:buy" }, { node: "bot:b", parent: "unit:shop" }, { node: "bot:q", parent: "company" },
];
const DRIVE = item("bot:a", "app", "googledrive", { origin: { kind: "inherited", from: "unit:buy" }, can: can("set_bot_app") });
const whole = () => view([COMPANY, BUYING, SHOP, ANA, OTHER, QUOTES], PLACES, [DRIVE]);
const ids = (all: { nodes: { id: string }[] }) => all.nodes.map(({ id }) => id);

describe("what a bot finds", () => {
  it("by id, of a node or of what it has, by name without accents and by group", () => {
    expect(ids(lookFor(whole(), "bot:q"))).toEqual(["bot:q"]);
    expect(ids(lookFor(whole(), "bot:q, bot:a/app/googledrive"))).toEqual(["bot:a", "bot:q"]);
    expect(ids(lookFor(whole(), "cotacao"))).toEqual(["bot:q"]);
    expect(ids(lookFor(whole(), "MANUTENCAO"))).toEqual(["unit:shop", "bot:b"]);
    expect(ids(lookFor(whole(), "ana compras"))).toEqual(["bot:a"]);
    expect(lookFor(whole(), "bot:nobody")).toEqual({ nodes: [], more: 0, unread: [] });
  });

  it("both of two with one name, each with its group", () => {
    const twins = [{ id: "bot:a", kind: "bot", name: "Ana", in: [{ id: "unit:buy", name: "Compras" }] }, { id: "bot:b", kind: "bot", name: "Ana", in: [{ id: "unit:shop", name: "Manutenção" }] }];
    expect(lookFor(whole(), "ana").nodes).toMatchObject(twins);
    expect(candidates(whole(), "ána")).toEqual(twins);
    expect(candidates(whole(), "cota")).toEqual([{ id: "bot:q", kind: "bot", name: "Cotação", in: [{ id: "company", name: "Empresa" }] }]);
    expect(candidates(whole(), "Finance")).toEqual([]);
  });

  it("says by which tool each thing is done, and names no action that is none", () => {
    const [ana] = lookFor(whole(), "bot:a").nodes;
    expect(ana!.can).toEqual([{ op: "pause", tool: "studio" }, { op: "move_bot", tool: "group_setup" }]);
    expect(ana!.items).toEqual([{ id: "bot:a/app/googledrive", family: "app", name: "googledrive", origin: { kind: "inherited", from: "unit:buy" }, can: [{ op: "set_bot_app", tool: "studio" }] }]);
    const channel = view([node("channel:c", "Balcão", { can: can("change_channel") })], []);
    expect(lookFor(channel, "channel:c").nodes[0]!.can).toEqual([{ op: "change_channel", where: "channels" }]);
    const refused = view([node("bot:a", "Ana", { can: [{ op: "pause", allowed: false, reason: "server.manage" }] })], []);
    expect(lookFor(refused, "bot:a").nodes[0]!.can).toEqual([]);
  });

  it("is told that what a bot has is withheld, and which families could not be read", () => {
    const closed = view([node("bot:a", "Ana", { items: "withheld" })], [], [DRIVE], { unavailable: ["app"] });
    const looked = lookFor(closed, "ana");
    expect(looked).toMatchObject({ unread: ["app"], nodes: [{ items: "withheld" }] });
    expect(JSON.stringify(looked)).not.toContain("googledrive");
  });

  it("at most thirty of 2,000, and how many more there are", () => {
    const many = view(Array.from({ length: 2_000 }, (_, at) => node(`bot:${at}`, `Ana ${at}`)), []);
    const looked = lookFor(many, "ana");
    expect(looked.nodes).toHaveLength(MAX_LOOKED);
    expect(MAX_LOOKED).toBe(30);
    expect(looked.more).toBe(1_970);
    expect(candidates(many, "ana")).toHaveLength(MAX_LOOKED);
  });

  it("in short: each group with how many bots it has", () => {
    expect(summary(whole())).toEqual({ groups: [{ id: "unit:buy", name: "Compras", bots: 1 }, { id: "unit:shop", name: "Manutenção", bots: 1 }], outside: 1 });
  });
});

describe("what every reader of a conversation sees", () => {
  const lessOne = (id: string): StudioView => { const all = whole(); return { ...all, nodes: all.nodes.filter((one) => one.id !== id), places: all.places.filter((one) => one.node !== id && one.parent !== id), items: all.items.filter((one) => one.holder !== id) }; };

  it("is the person's own reading, whole, when nobody else reads", () => {
    expect(sharedView([whole()])).toEqual(whole());
  });

  it("leaves out a group one of them does not see, in counts and in candidates too", () => {
    const shared = sharedView([whole(), lessOne("unit:shop")]);
    expect(JSON.stringify([shared, lookFor(shared, "ana"), candidates(shared, "ana")])).not.toMatch(/Manuten|unit:shop/);
    expect(summary(shared).groups.map(({ id }) => id)).toEqual(["unit:buy"]);
    expect(candidates(shared, "manutenção")).toEqual([]);
  });

  it("leaves out a bot one of them does not see, with all it has", () => {
    const shared = sharedView([whole(), lessOne("bot:a")]);
    expect(ids(shared)).not.toContain("bot:a");
    expect(shared.items).toEqual([]);
    expect(summary(shared).groups[0]).toMatchObject({ bots: 0 });
  });

  it("keeps what the person may do, and drops what only they know of a node", () => {
    const less = whole();
    less.nodes = less.nodes.map((one) => (one.id === "unit:shop" ? node(one.id, one.name) : one.id === "bot:a" ? { ...one, can: [], items: "withheld" } : one));
    less.items = [];
    const shared = sharedView([whole(), less]);
    expect(shared.nodes.find(({ id }) => id === "bot:a")).toEqual({ ...ANA, items: "withheld" });
    expect(shared.nodes.find(({ id }) => id === "unit:shop")).not.toHaveProperty("state");
    const vague = whole();
    vague.items = [{ ...DRIVE, origin: { kind: "inherited" }, can: [] }];
    expect(sharedView([whole(), vague]).items).toEqual([{ ...DRIVE, origin: { kind: "inherited" } }]);
  });

  it("counts a family one of them could not read as not read", () => {
    expect(sharedView([whole(), { ...whole(), items: [], unavailable: ["app"] }]).unavailable).toEqual(["app"]);
  });

  it("never says more for one more reader, whoever they are: counting someone gives them nothing and only cuts", () => {
    const strings = (one: StudioView) => new Set([...one.nodes, ...one.items].map(({ id, name }) => `${id} ${name}`));
    const extra = view([COMPANY, node("unit:secret", "Folha"), ANA], [{ node: "bot:a", parent: "company" }], [item("bot:a", "app", "payroll")]);
    for (const more of [whole(), lessOne("bot:a"), lessOne("unit:shop"), extra]) {
      const before = strings(whole()), after = strings(sharedView([whole(), more]));
      expect([...after].filter((one) => !before.has(one))).toEqual([]);
    }
    expect(JSON.stringify(sharedView([whole(), extra]))).not.toMatch(/Folha|payroll/);
  });

  it("nothing at all when there is no reading", () => {
    expect(() => sharedView([])).toThrow();
  });
});

it("a change is judged by what all the readers see, with the authority of who asks alone", () => {
  class Sees { private readonly all: string[]; constructor(...all: string[]) { this.all = all; } bot(id: string) { return this.all.includes(id); } level(id: string) { return this.bot(id) ? "edit" : "none"; } }
  const viewer = (person: string, ...bots: string[]) => ({ person, auth: { of: person }, visible: new Sees(...bots) }) as unknown as StudioViewer;
  const shared = sharedViewer(viewer("ana", "a", "b"), [viewer("ana", "a", "b"), viewer("rui", "b", "c")]);
  expect([shared.person, shared.auth]).toEqual(["ana", { of: "ana" }]);
  expect(["a", "b", "c"].map((id) => [shared.visible.bot(id), shared.visible.level(id)])).toEqual([[false, "none"], [true, "edit"], [false, "none"]]);
});
