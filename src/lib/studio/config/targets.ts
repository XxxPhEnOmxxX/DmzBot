// Where a link to a bot's settings lands in the Studio (2026-12-27-87): one of its nodes, or a row of its card.
import type { PageId } from "@/components/bot-panel/panel-link";
import type { BotSettingsSection } from "@/state/store";
import type { OpenWhat } from "./open-nodes";

export interface ConfigTarget {
  open: OpenWhat;
  /** The row of the card, or the name of the item in a node. */
  row?: string;
  /** What to open from there, for what has no room in the row. */
  modal?: string;
}

const row = (name: string): ConfigTarget => ({ open: "card", row: name });
const within = (name: string): ConfigTarget => ({ open: "card", row: name, modal: name });

const CARD: ConfigTarget = { open: "card" };
const TOOLS: ConfigTarget = { open: "tools" }, FOLDERS: ConfigTarget = { open: "folders" }, MEMORY: ConfigTarget = { open: "memory" };
const SKILLS: ConfigTarget = { open: "skills" }, ROUTINES: ConfigTarget = { open: "routines" }, LINKS: ConfigTarget = { open: "links" };

const SECTION: Readonly<Record<BotSettingsSection, ConfigTarget>> = {
  overview: CARD, identity: row("name"), soul: within("instructions"), skills: SKILLS, memory: MEMORY, library: within("library"), routines: ROUTINES,
  access: row("where"), links: LINKS, vault: within("vault"), model: row("model"), permissions: row("approval"), voice: row("voice"),
  visibility: row("people"), operators: row("operators"), history: within("history"), usage: row("usage"),
};

const PAGE: Readonly<Record<PageId, ConfigTarget>> = {
  settings: CARD, overview: CARD, setup: row("missing"), blurb: row("description"), instructions: within("instructions"), prompt: within("prompt"),
  model: row("model"), where: row("where"), connections: row("connections"), android: row("where"), browser: row("browser"), approvals: row("approval"), always: within("always"), tools: within("capabilities"),
  vault: within("vault"), voice: row("voice"), visibility: row("people"), team: row("unit"), webhooks: row("webhooks"), history: within("history"), threads: within("threads"),
  apps: TOOLS, mcp: TOOLS, folder: FOLDERS, memory: MEMORY, skills: SKILLS, routines: ROUTINES, links: LINKS,
};

const ANCHOR: ReadonlyMap<string, ConfigTarget> = new Map([["conversations", within("threads")], ["logins", within("logins")]]);

/** Where `target` lands for someone who is not shown what the bot has: their own notes for the memory, and otherwise its
 * card, on the row that says the folder there. */
export function landing(target: ConfigTarget, withheld: boolean): ConfigTarget {
  if (!withheld || target.open === "card") return target;
  if (target.open === "memory") return { open: "memory", row: "mine" };
  return target.open === "folders" ? row("folder") : CARD;
}

/** The closest place the link names: its page, then its card, then its section. */
export function configTarget(section: BotSettingsSection, { page, anchor }: { page?: PageId; anchor?: string } = {}): ConfigTarget {
  return (page && PAGE[page]) ?? (anchor === undefined ? undefined : ANCHOR.get(anchor)) ?? SECTION[section];
}
