// One person's whole reading of the structure (2026-12-27-85): what `GET /api/studio` answers. The readers ask the
// functions the other screens ask; here they are put together, and what one of them could not read is named.
import { createHash } from "node:crypto";

import { nodeId, type StudioItem, type StudioView } from "../../shared/studio.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { BotRecord } from "../store.ts";
import { foldBranches } from "./branches.ts";
import { readAutomations, type AutomationsDeps } from "./automations.ts";
import { readChannels, type Channels, type ChannelsDeps } from "./channels.ts";
import { readEventChannels, type EventChannelParts, type EventChannelsDeps } from "./event-channels.ts";
import { readItems, type ItemsDeps } from "./items.ts";
import type { Layout } from "./layout.ts";
import { readLinks, type LinksDeps } from "./links.ts";
import { readPeople, type PeopleDeps } from "./people.ts";
import { PERSON_CHANNEL, readPersonChannels, type PersonChannels, type PersonChannelsDeps } from "./person-channels.ts";
import { readStructure, type StructureDeps, type StudioViewer } from "./structure.ts";
import { configuresBot } from "../host/bot-connections.ts";

export interface StudioDeps extends Omit<StructureDeps, "bots"> {
  bots(): readonly BotRecord[];
  people: PeopleDeps;
  /** How many connections a bot waits for. */
  asks?(botId: string): number;
  /** The apps the company connected, asked of the service that holds them. */
  apps(): Promise<readonly string[]>;
  items: Omit<ItemsDeps, "bots" | "apps" | "open">;
  automations(viewer: StudioViewer): AutomationsDeps;
  /** Absent where the server has none. */
  eventChannels?(): EventChannelsDeps;
  links(auth: RequestAuth): Promise<LinksDeps>;
  /** Absent where the server has none. */
  channels?(): ChannelsDeps;
  /** Null while the channels can not be read. */
  personChannels?(): PersonChannelsDeps | null;
  layout: Pick<Layout, "ordered">;
  /** Runs one assembly of the reading as one moment of the structure (identity/org.ts). */
  reading?<T>(work: () => T): T;
}

/** How long the reading waits for a service outside this server. */
const OUTSIDE_WAIT_MS = 3_000;

const within = async <T>(work: Promise<T>): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error(`no answer in ${OUTSIDE_WAIT_MS} ms`)), OUTSIDE_WAIT_MS); });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
};

const orNull = async <T>(name: string, read: () => Promise<T>): Promise<T | null> => {
  try {
    return await within(read());
  } catch (error) {
    console.error(`the ${name} of the Studio's reading could not be read:`, error);
    return null;
  }
};

const byText = (list: readonly unknown[]): string[] => list.map((one) => JSON.stringify(one)).sort();

/** `open`: the nodes whose items come whole, beside the reader's own; the other bots say only the names of what they
 * have, and the other people how many. Left out, all come. */
export async function studioView(viewer: StudioViewer, deps: StudioDeps, open?: ReadonlySet<string>): Promise<StudioView> {
  const [apps, links] = await Promise.all([orNull("apps", deps.apps), orNull("links", () => deps.links(viewer.auth))]);
  return studioViewNow(viewer, deps, { apps, links }, open);
}

/** Nothing in it waits, so the parts are of one moment. Without what is waited for, it has no app and no link. */
export function studioViewNow(viewer: StudioViewer, deps: StudioDeps, outside: Outside = { apps: null, links: null }, open?: ReadonlySet<string>): StudioView {
  const put = () => assembled(viewer, deps, outside, open);
  return deps.reading ? deps.reading(put) : put();
}

/** What the reading waited for, outside this server. */
type Outside = { apps: readonly string[] | null; links: Awaited<ReturnType<StudioDeps["links"]>> | null };

function assembled(viewer: StudioViewer, deps: StudioDeps, { apps, links }: Outside, open?: ReadonlySet<string>): StudioView {
  const { root, ...structure } = readStructure(viewer, deps), others = readPeople(viewer, deps.people, structure.places);
  const tree = [...structure.nodes, ...others.nodes], places = [...structure.places, ...others.places];
  const present = new Set(tree.map((node) => node.id));
  const { items, withheld, unavailable } = readItems(viewer, { ...deps.items, bots: deps.bots, apps, open });
  const automations = readAutomations(viewer, deps.automations(viewer), present);
  const missing = [...unavailable, ...automations.unavailable];
  let events: EventChannelParts = { nodes: [], places: [], items: [], links: [] };
  if (deps.eventChannels) {
    const { unavailable: unread, ...read } = readEventChannels(viewer, deps.eventChannels(), present);
    events = read;
    missing.push(...unread);
  }
  for (const node of events.nodes) present.add(node.id);
  let channels: Channels = { nodes: [], places: [], items: [], links: [], actions: new Map() };
  try {
    if (deps.channels) channels = readChannels(viewer, deps.channels(), present);
  } catch (error) {
    console.error("the channels of the Studio's reading could not be read:", error);
    missing.push("channel");
  }
  let own: PersonChannels = { items: [], actions: new Map() };
  try {
    const read = deps.personChannels?.();
    if (read) own = readPersonChannels(viewer, read, present);
    else if (read === null) missing.push(PERSON_CHANNEL);
  } catch (error) {
    console.error("the channels of the people in the Studio's reading could not be read:", error);
    missing.push(PERSON_CHANNEL);
  }
  let lines: StudioView["links"] = [];
  if (links) lines = readLinks(links, present);
  else missing.push("link");

  // Security invariant: an item goes out only on a node the reader has, and names no other node as where it came from.
  const shown = [...items, ...automations.items].filter((item) => present.has(item.holder)).map((item): StudioItem => {
    const { from, ...origin } = item.origin;
    return from === undefined || present.has(from) ? item : { ...item, origin };
  });
  // Who configures the bot, as its card: that is not the same as who is told what it holds.
  const records = new Map(deps.bots().map((bot) => [`bot:${bot.id}`, bot]));
  const asksOf = ({ id, kind }: { id: string; kind: string }) => {
    const bot = kind === "bot" ? records.get(id) : undefined, asks = bot && configuresBot(viewer, bot) ? deps.asks?.(bot.id) : 0;
    return asks ? { asks } : {};
  };
  const nodes = [
    ...tree.map((node) => ({ ...node, ...(node.kind === "bot" && withheld.has(node.id.slice("bot:".length)) ? { items: "withheld" as const } : {}), ...asksOf(node), can: [...node.can, ...channels.actions.get(node.id) ?? [], ...own.actions.get(node.id) ?? []] })),
    ...events.nodes, ...channels.nodes,
  ];
  const every = [...shown, ...events.items, ...channels.items, ...own.items], told = open ? foldBranches(nodes, every, new Set([...open, nodeId("person", viewer.person)])) : { nodes, items: every };
  const view = {
    root, nodes: told.nodes, places: deps.layout.ordered([...places, ...events.places, ...channels.places], nodes), items: told.items, links: [...lines, ...events.links, ...channels.links], unavailable: missing.sort(),
  };
  const digest = createHash("sha256").update(JSON.stringify([root, byText(view.nodes), byText(view.places), byText(view.items), byText(view.links), view.unavailable])).digest("hex");
  return { version: digest, ...view };
}
