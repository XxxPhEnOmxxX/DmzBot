// Finds a setting of a bot by its name, by another word for it, or by the name of an app the bot has (2026-12-27-87).
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import type { Permission } from "../../../../shared/identity/permissions";
import { farFrom, plain } from "../search";
import type { ConfigTarget } from "./targets";

/** Who looks, what they are to the bot, and the apps it has. */
export interface Asker {
  edits: boolean;
  setsUp: boolean;
  talks: boolean;
  advanced: boolean;
  can: (permission: Permission) => boolean;
  apps: readonly { slug: string; label: string }[];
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

const edits = (who: Asker) => who.edits, setsUp = (who: Asker) => who.setsUp;
const card = (id: string, label: LocaleKey, words: string, shown?: Setting["shown"], modal = false): Setting => ({ id, label, words, target: { open: "card", row: id, ...(modal && { modal: id }) }, ...(shown && { shown }) });

/** Among those that answer alike, the first here is the first found. */
const SETTINGS: readonly Setting[] = [
  card("name", "botSettings.identity.name", "rename identity"), card("title", "botSettings.identity.title", "role job"), card("avatar", "botPanel.avatar.edit", "avatar picture image color"),
  card("description", "studio.card.description", "blurb what it does summary status"),
  card("instructions", "studio.card.instructions", "standing instructions persona rules soul.md", edits, true),
  card("style", "botSettings.replyStyle.title", "tone"),
  card("model", "studio.card.model", "engine provider cli"), card("effort", "model.simple.reasoning", "effort thinking"), card("fallback", "model.fallback.title", "fallback backup"),
  card("image", "model.imageRoute.title", "pictures"), card("check", "botSettings.checkWork.title", "checker second opinion check before done"), card("light", "botSettings.lightPeerTurns.title", "light model teammates"),
  card("cache", "bot.keepWarm.title", "cache", (who) => who.advanced),
  card("where", "computer.worksOn", "computer vm cloud vps"), card("cloud", "botAccess.cloud.provider", "server"), card("computer", "studio.card.screen", "watch", (who) => who.talks),
  card("browser", "botAccess.browser.title", "chrome record steps"), card("logins", "settings.sites.title", "sign in sites", (who) => !who.advanced && who.can("connectors.manage"), true),
  card("approval", "permissions.approval.title", "auto mode approve auto approve approvals review routine approvals permissions"), card("sends", "permissions.outbound.title", "outbound send"),
  card("commands", "commandAllowlist.title", "allowlist terminal", (who) => who.can("bots.trust")), card("always", "botAccess.always.title", "always allow grants", edits, true),
  card("capabilities", "botAccess.capabilities.title", "tool selection tools web research won't allow exclude", edits, true), card("team-files", "botAccess.teamFiles.title", "team files"),
  card("network", "botSettings.networkAllow.title", "network hosts", (who) => who.setsUp || who.can("agents.network")),
  card("vault", "botSettings.sections.vault", "vault passwords logins secrets api key credentials cofre senhas", undefined, true),
  card("voice", "voice.title", "speak"), card("live", "voice.liveCall.title", "call"), card("service", "studio.card.service", "phone", (who) => who.advanced), card("notifications", "voice.notifications.title", "alerts"),
  card("people", "botSettings.personAccess.title", "visibility who can see it private people admins members access hide", edits),
  card("unit", "studio.card.unit", "group team"), card("operators", "botAccess.operators", "who guides supervise operadores supervisionar"),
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
  { id: "skills", label: "studio.family.skill", words: "skills learned procedures teach", target: { open: "skills" }, shown: setsUp },
  { id: "routines", label: "studio.family.routine", words: "schedule routines cron tasks", target: { open: "routines" } },
  { id: "links", label: "agentLinks.title", words: "links agents who can ask ligações pedir", target: { open: "links" }, shown: setsUp },
];

/** The settings this person is shown that answer to `text`: by name before by another word, the closest first. */
export function findSettings(text: string, who: Asker): ConfigRow[] {
  const asked = plain(text);
  if (!asked) return [];
  const found: { row: ConfigRow; far: number }[] = [];
  const add = (row: ConfigRow, words: string) => {
    const named = farFrom(plain(row.label), asked), far = named ?? farFrom(plain(words), asked);
    if (far !== null) found.push({ row, far: named === null ? far + 4 : far });
  };
  for (const { id, label, words, target, shown } of SETTINGS) if (!shown || shown(who)) add({ id, label: t(label), target }, words);
  if (who.edits) for (const { slug, label } of who.apps) add({ id: `app:${slug}`, label, target: { open: "tools", row: slug } }, slug);
  return found.sort((one, other) => one.far - other.far).map(({ row }) => row);
}
