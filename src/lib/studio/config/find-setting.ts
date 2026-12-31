// Finds a setting of a bot by its name, by another word for it, or by the name of an app the bot has (2026-12-27-87).
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import type { Permission } from "../../../../shared/identity/permissions";
import { farFrom, plain } from "../search";
import { landing, type ConfigTarget } from "./targets";

/** Who looks, what they are to the bot, and the apps it has. */
export interface Asker {
  edits: boolean;
  setsUp: boolean;
  talks: boolean;
  advanced: boolean;
  /** Not a person's own DmzBot, which has less to set. */
  shared: boolean;
  /** The bot is one that takes operators. */
  operators: boolean;
  can: (permission: Permission) => boolean;
  apps: readonly { slug: string; label: string }[];
  /** What the bot has is not shown to this person. */
  withheld?: boolean;
  /** With its memory off the node has no notes of the person to go to. */
  memoryOff?: boolean;
}
export interface ConfigRow { id: string; label: string; target: ConfigTarget }

interface Setting {
  id: string;
  label: LocaleKey;
  words: string;
  target: ConfigTarget;
  /** Left out, everyone who sees the bot is shown it. */
  shown?: (who: Asker) => boolean;
}

const edits = (who: Asker) => who.edits, setsUp = (who: Asker) => who.setsUp, shared = (who: Asker) => who.shared;
const card = (id: string, label: LocaleKey, words: string, shown?: Setting["shown"], modal = false): Setting => ({ id, label, words, target: { open: "card", row: id, ...(modal && { modal: id }) }, ...(shown && { shown }) });

/** Among those that answer alike, the first here is the first found. */
const SETTINGS: readonly Setting[] = [
  card("name", "botSettings.identity.name", "rename identity"), card("title", "botSettings.identity.title", "role job"), card("avatar", "botPanel.avatar.edit", "avatar picture image color"),
  card("description", "studio.card.description", "blurb what it does summary status"),
  card("instructions", "studio.card.instructions", "standing instructions persona rules soul.md", edits, true),
  card("style", "botSettings.replyStyle.title", "tone"),
  card("model", "studio.card.model", "engine provider cli"), card("effort", "model.simple.reasoning", "effort thinking"), card("fallback", "model.fallback.title", "fallback backup"),
  card("image", "model.imageRoute.title", "pictures", shared), card("check", "botSettings.checkWork.title", "checker second opinion check before done", shared), card("light", "botSettings.lightPeerTurns.title", "light model teammates"),
  card("cache", "bot.keepWarm.title", "cache", (who) => who.advanced),
  card("where", "computer.worksOn", "computer vm cloud vps"), card("cloud", "botAccess.cloud.provider", "server", shared), card("computer", "studio.card.screen", "watch", (who) => who.talks),
  card("browser", "botAccess.browser.title", "chrome record steps"), card("logins", "settings.sites.title", "sign in sites", (who) => !who.advanced && who.can("connectors.manage"), true),
  card("connections", "studio.card.connections.label", "connect computer browser tools", (who) => who.edits || who.setsUp),
  card("approval", "permissions.approval.title", "auto mode approve auto approve approvals review routine approvals permissions"), card("sends", "permissions.outbound.title", "outbound send"),
  card("commands", "commandAllowlist.title", "allowlist terminal", (who) => who.can("bots.trust")), card("always", "botAccess.always.title", "always allow grants", (who) => who.shared && who.edits, true),
  card("capabilities", "botAccess.capabilities.title", "tool selection tools web research won't allow exclude", edits, true), card("team-files", "botAccess.teamFiles.title", "team files", shared),
  card("network", "botSettings.networkAllow.title", "network hosts", (who) => who.setsUp || who.can("agents.network")),
  card("vault", "botSettings.sections.vault", "vault passwords logins secrets api key credentials cofre senhas", undefined, true),
  card("voice", "voice.title", "speak"), card("live", "voice.liveCall.title", "call", shared), card("service", "studio.card.service", "phone", (who) => who.shared && who.advanced), card("notifications", "voice.notifications.title", "alerts"),
  card("people", "botSettings.personAccess.title", "visibility who can see it private people admins members access hide", edits),
  card("unit", "studio.card.unit", "group team", shared), card("operators", "botAccess.operators", "who guides supervise operadores supervisionar", (who) => who.operators),
  card("bot-api", "botApi.title", "script"), card("webhooks", "botAccess.webhooks.title", "hook"),
  card("library", "studio.card.library", "library made pages apps files published", undefined, true),
  card("history", "botSettings.sections.history", "changes undo rollback log", setsUp, true), card("usage", "usage.title", "tokens cost billing", (who) => who.advanced),
  card("prompt", "studio.card.prompt", "prompt what the model sees", (who) => who.advanced && who.setsUp, true),
  card("threads", "botPanel.threads.title", "conversations chats", (who) => who.talks, true),
  { id: "tools", label: "studio.family.mcp", words: "tools", target: { open: "tools" }, shown: edits },
  { id: "apps", label: "botAccess.apps.title", words: "composio connect", target: { open: "tools" }, shown: edits },
  { id: "mcp", label: "connectors.tab.mcp", words: "mcp servers", target: { open: "tools" }, shown: edits },
  { id: "folder", label: "botAccess.folder.title", words: "workspace directory", target: { open: "folders" }, shown: edits },
  { id: "memory", label: "studio.family.memory", words: "memory notes remember topics", target: { open: "memory" }, shown: setsUp },
  { id: "my-notes", label: "studio.memory.yours", words: "memory notes about me everywhere", target: { open: "memory", row: "mine", modal: "mine" } },
  { id: "skills", label: "studio.family.skill", words: "skills learned procedures teach", target: { open: "skills" }, shown: setsUp },
  { id: "routines", label: "studio.family.routine", words: "schedule routines cron tasks", target: { open: "routines" } },
  { id: "links", label: "agentLinks.title", words: "links agents who can ask ligações pedir", target: { open: "links" }, shown: setsUp },
];

const appsOf = ({ edits, apps }: Asker): (ConfigRow & { words: string })[] => (edits ? apps.map(({ slug, label }) => ({ id: `app:${slug}`, label, words: slug, target: { open: "tools", row: slug } })) : []);

/** The settings this person is shown, and the apps of the bot. What is only in a node is left out where the nodes are not
 * shown to them; the folder is also a row of the card. */
export function settingsFor(who: Asker): (ConfigRow & { words: string })[] {
  const rows = [...SETTINGS.filter(({ id, shown }) => (!shown || shown(who)) && !(who.memoryOff && id === "my-notes")).map(({ id, label, words, target }) => ({ id, label: t(label), words, target })), ...appsOf(who)];
  if (!who.withheld) return rows;
  return rows.filter(({ id, target }) => id === "my-notes" || target.open === "card" || target.open === "folders").map((one) => ({ ...one, target: landing(one.target, true) }));
}

/** Those that answer to `text`: by name before by another word, the closest first. */
export function findSettings(text: string, who: Asker): ConfigRow[] {
  const asked = plain(text);
  if (!asked) return [];
  const found: { row: ConfigRow; far: number }[] = [];
  for (const { words, ...row } of settingsFor(who)) {
    const named = farFrom(plain(row.label), asked), far = named ?? farFrom(plain(words), asked);
    if (far !== null) found.push({ row, far: named === null ? far + 4 : far });
  }
  return found.sort((one, other) => one.far - other.far).map(({ row }) => row);
}
