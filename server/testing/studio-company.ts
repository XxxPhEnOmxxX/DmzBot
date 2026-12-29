// A company as the Studio reads it, with its memory and its skills on the disk, for the tests of the reading's size and work.
import { randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { appResource, mcpResource } from "../../shared/resource-grants.ts";
import type { OrgUnitView } from "../../shared/org.ts";
import { readBotResponsibilityWith } from "../bot-responsibility.ts";
import { VisibleSet } from "../bot-visibility.ts";
import type { AppConfig } from "../config.ts";
import { createResourceGrants } from "../identity/resource-grants.ts";
import { temporaryIdentity } from "../identity/test-fixtures.ts";
import { memoryTopics } from "../memory-store.ts";
import { personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { createResourceRelease } from "../resource-release.ts";
import { shownSkills } from "../routes/bot-skills.ts";
import { installSkill, listSkills, resolveBotSkills } from "../skills.ts";
import { installLibrarySkill, setLibrarySkillEveryBot } from "../skill-library.ts";
import type { BotRecord } from "../store.ts";
import { configureUnitAccess } from "../unit-access.ts";
import { unitLine } from "../unit-grants.ts";
import { workspaceDir } from "../workspace.ts";
import { studioView, type StudioDeps } from "../studio/view.ts";

const LIA = personKeyOf("lia");
/** What each bot has: 6 servers and 4 apps of the company, 6 skills, 2 memory files, its folder and a computer. */
export const ITEMS = 20;
const SERVERS = 6, APPS = 4, SKILLS = 6, LIBRARY = 10;
const closes: (() => void)[] = [];
export function closeCompanies(): void {
  for (const close of closes.splice(0)) close();
  readBotResponsibilityWith(() => undefined, () => false);
  configureUnitAccess(null);
}

/** A company of `bots` bots, ten to a group, read by who manages all of it, which is the longest reading there is. `whole`:
 * with the library of skills on, and to each bot a routine, a webhook and a link, besides the 20 items. */
export function studioCompany(bots: number, { whole = false }: { whole?: boolean } = {}) {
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

  if (whole) for (let at = 0; at < LIBRARY; at++) {
    const name = `skill-da-empresa-${at}`, made = installLibrarySkill({ name, source: "test", reviewState: "approved", instructions: `---\nname: ${name}\ndescription: Da empresa.\n---\n\n# Usar\n\nUse ${at}.\n` });
    if ("error" in made) throw new Error(made.error);
    if (at % 2) setLibrarySkillEveryBot(name, true);
  }
  const automation = (kind: string) => ({ id }: BotRecord) => ({ id: `${kind}-${id}`, name: "Fechamento do dia", enabled: true, botId: id, createdBy: LIA });

  const auth = { kind: "session", via: "cookie", session: { id: "s", userId: "lia", identityPerson: true }, principal: { permissions: new Set(["org.manage", "bots.manage", "bots.trust", "connectors.manage"]) } } as unknown as RequestAuth;
  const visible = new VisibleSet(list, [], { kind: "member", person: LIA, org: true, manages: true }, undefined, { of: () => undefined, person: LIA, ownerActive: () => true });
  const release = createResourceRelease({ grants, mcpServers: () => servers as never, connectedApps: async () => apps, personApps: () => [], bot: () => null, cutTakesEffect: () => "now" });
  const views = [...units].map(([id, unit]): OrgUnitView => ({ id, parentId: unit.parentId, name: unit.name, label: "", defaultLevel: "chat", manages: true }));
  const deps: StudioDeps = {
    company: () => "Empresa", org: { view: () => ({ version: 1, structure: true, units: views, reach: "open" }) },
    person: () => ({ id: "lia", name: "Lia" }), bots: () => list, people: { everyone: () => [] },
    holds: { heldBots: () => [], assemblingOf: () => null, groupPause: () => ({ paused: false, above: null }) },
    apps: release.companyApps,
    items: {
      profileOff: () => [], servers: release.servers, grants, lineOf, appReleased: (id, slug, granted) => granted(id, appResource(slug)),
      units: () => [...units].map(([id, { name }]) => ({ id, name })), memory: memoryTopics,
      skills: (bot, who, names) => shownSkills({
        cfg: { features: { skillsLibrary: whole } } as AppConfig,
        listBotSkills: (one, _thread, _person, only) => (whole ? resolveBotSkills(one, one.assignedSkills ?? [], { names: only }) : listSkills(one.id, { names: only })),
      }, bot, who, bot.threadId, names),
      computer: () => ({ id: "pc", name: "PC da oficina" }),
    },
    automations: () => ({ routines: () => (whole ? list.map(automation("r")) : []), webhooks: () => (whole ? list.map(automation("w")) : []), appTriggers: () => [], channels: () => [], hasBot: (id: string) => byId.has(id) }) as never,
    links: async () => ({ links: whole ? list.map(({ id }) => ({ id: `l-${id}`, standing: { status: "active" } })) : [], ends: (id: string) => ({ from: { kind: "bot", id: id.slice(2) }, to: { kind: "bot", id: list[0]!.id } }), personalOwner: () => null }) as never,
    layout: { ordered: (places) => [...places] },
  };
  return { ids: list.map(({ id }) => id), read: (open?: ReadonlySet<string>) => studioView({ person: LIA, auth, visible }, deps, open) };
}
