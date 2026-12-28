// How big and how slow the Studio's reading gets (2026-12-27-85, F13), with the memory and the skills read from disk as
// the server reads them. The size is what the test holds; the time swings with the machine, so it is only printed, and
// only when asked for: DMZ_STUDIO_TIMES=1.
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";

import { appResource, mcpResource } from "../../shared/resource-grants.ts";
import type { OrgUnitView } from "../../shared/org.ts";
import { readBotResponsibilityWith } from "../bot-responsibility.ts";
import { VisibleSet } from "../bot-visibility.ts";
import type { AppConfig } from "../config.ts";
import { createResourceGrants } from "../identity/resource-grants.ts";
import { temporaryIdentity } from "../identity/test-fixtures.ts";
import { memoryOverview } from "../memory-store.ts";
import { personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createResourceRelease } from "../resource-release.ts";
import { shownSkills } from "../routes/bot-skills.ts";
import { installSkill, listSkills } from "../skills.ts";
import type { BotRecord } from "../store.ts";
import { configureUnitAccess } from "../unit-access.ts";
import { unitLine } from "../unit-grants.ts";
import { workspaceDir } from "../workspace.ts";
import { studioView, type StudioDeps } from "./view.ts";

const LIA = personKeyOf("lia"), MB = 1_000_000;
/** What each bot has: 6 servers and 4 apps of the company, 6 skills, 2 memory files, its folder and a computer. */
const ITEMS = 20, SERVERS = 6, APPS = 4, SKILLS = 6;
const closes: (() => void)[] = [];
afterEach(() => {
  for (const close of closes.splice(0)) close();
  readBotResponsibilityWith(() => undefined, () => false);
  configureUnitAccess(null);
});

/** A company of `bots` bots, ten to a group, read by who manages all of it, which is the longest reading there is. */
function company(bots: number) {
  const units = new Map(Array.from({ length: Math.ceil(bots / 10) }, (_, at) => [`g${at}`, { parentId: at % 5 ? `g${at - (at % 5)}` : null, name: `Setor de atendimento ${at}`, archived: false, defaultLevel: "chat" as const }]));
  const list = Array.from({ length: bots }, (_, at) => {
    const id: string = randomUUID(), topics = join(workspaceDir(id), "memory");
    mkdirSync(topics, { recursive: true });
    writeFileSync(join(topics, "clientes.md"), "# Clientes\n\nPreferem falar de manhã.\n");
    for (let one = 0; one < SKILLS; one++) {
      const name = `conferencia-de-pedidos-${one}`;
      const made = installSkill(id, "test", [{ path: "SKILL.md", content: `---\nname: ${name}\ndescription: Confere pedidos.\n---\n\n# Conferir\n\nConfira o pedido ${one}.\n` }] as never);
      if ("error" in made) throw new Error(made.error);
    }
    return { id, name: `Assistente comercial ${at}`, threadId: `t-${id}`, visibility: "everyone", createdBy: LIA, unitId: `g${Math.floor(at / 10)}`, cwd: `/srv/empresa/projetos/atendimento-${at}` } as BotRecord;
  });
  const { db, close } = temporaryIdentity();
  closes.push(close);
  const grants = createResourceGrants(db), byId = new Map(list.map((bot) => [bot.id, bot]));
  const lineOf = (id: string) => unitLine(units, byId.get(id)?.unitId);
  grants.readGroupsWith({ botIds: () => [...byId.keys()], lineOf, nameOf: (id) => id });
  const servers = Object.fromEntries(Array.from({ length: SERVERS }, (_, at) => [`servidor-interno-${at}`, { type: "http", url: `https://interno-${at}.example/mcp`, enabled: true }]));
  const apps = ["gmail", "googlecalendar", "slack", "notion"].slice(0, APPS);
  for (const name of Object.keys(servers)) grants.grant(mcpResource(name), "all", "cli");
  for (const app of apps) grants.grant(appResource(app), "all", "cli");
  configureUnitAccess({ read: () => ({ units, people: new Map(), coordinators: new Map() }), active: () => new Set(["lia"]) });

  const auth = { kind: "session", via: "cookie", session: { id: "s", userId: "lia", identityPerson: true }, principal: { permissions: new Set(["org.manage", "bots.manage", "bots.trust", "connectors.manage"]) } } as unknown as RequestAuth;
  const visible = new VisibleSet(list, [], { kind: "member", person: LIA, org: true, manages: true }, undefined, { of: () => undefined, person: LIA, ownerActive: () => true });
  const release = createResourceRelease({ grants, mcpServers: () => servers as never, connectedApps: async () => apps, personApps: () => [], bot: () => null, cutTakesEffect: () => "now" });
  const views = [...units].map(([id, unit]): OrgUnitView => ({ id, parentId: unit.parentId, name: unit.name, label: "", defaultLevel: "chat", manages: true }));
  const deps: StudioDeps = {
    company: () => "Empresa", org: { view: () => ({ version: 1, structure: true, units: views, reach: "open" }) },
    person: () => ({ id: "lia", name: "Lia" }), bots: () => list,
    holds: { heldBots: () => [], groupPause: () => ({ paused: false, above: null }) },
    apps: release.companyApps,
    items: {
      servers: release.servers, grants, lineOf, appReleased: (id, slug) => grants.granted(id, appResource(slug)),
      units: () => [...units].map(([id, { name }]) => ({ id, name })), memory: memoryOverview,
      skills: (bot, who) => shownSkills({ cfg: { features: {} } as AppConfig, listBotSkills: (one) => listSkills(one.id) }, bot, who, bot.threadId),
      computer: () => ({ id: "pc", name: "PC da oficina" }),
    },
    automations: () => ({ routines: () => [], webhooks: () => [], appTriggers: () => [], channels: () => [], hasBot: (id: string) => byId.has(id) }) as never,
    links: async () => ({ links: [], ends: () => [], personalOwner: () => null }) as never,
    layout: { ordered: (places) => [...places] },
  };
  return (open?: ReadonlySet<string>) => studioView({ person: LIA, auth, visible }, deps, open);
}

/** The branches a person has open at once, more than fit on a screen. */
const OPEN = 20;
// The bots that, with a group for each ten, the company and the reader, make about 30, 300 and 1,200 nodes; and the 300 bots
// the target of the spec speaks of.
it.each([[25, 0.2 * MB], [270, MB], [300, MB], [1_090, 2 * MB]])("reads %i bots with 20 items each, 20 of them open, in at most %i bytes", async (bots, most) => {
  const read = company(bots), closed = await read(new Set());
  const all = closed.nodes.filter((node) => node.kind === "bot"), open = new Set(all.slice(0, OPEN).map(({ id }) => id)), view = await read(open);
  expect(view.unavailable).toEqual([]);
  expect(all).toHaveLength(bots);
  expect(view.items.filter((item) => item.holder.startsWith("bot:"))).toHaveLength(OPEN * ITEMS);
  expect(view.nodes.reduce((sum, { has }) => sum + Object.values(has ?? {}).flat(1).length, 0)).toBeGreaterThanOrEqual((bots - OPEN) * ITEMS);
  const size = (one: unknown) => Buffer.byteLength(JSON.stringify(one)), bytes = size(view);
  if (process.env.DMZ_STUDIO_TIMES) {
    const times: number[] = [];
    for (let turn = 0; turn < 12; turn++) { const at = performance.now(); JSON.stringify(await read(open)); times.push(performance.now() - at); }
    times.sort((a, b) => a - b);
    console.info(`studio ${view.nodes.length} nodes: ${bytes} bytes (all closed ${size(closed)}), median ${times[6]!.toFixed(0)} ms, slowest ${times.at(-1)!.toFixed(0)} ms`);
  }
  expect(bytes).toBeLessThanOrEqual(most);
}, 120_000);
