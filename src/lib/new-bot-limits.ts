// "New bot with limits": what a new bot would have (GET /api/new-bot), and the settings that ask for less of it. Who may
// only make bots cannot close one afterwards and open it again, nor should it exist open for a moment: it is made closed.
import { DEFAULT_APPROVAL_MODE, levelWithin, type ApprovalMode } from "../../shared/approval-mode";
import type { ConnectorScope, ConnectorScopes } from "../../shared/connector-scopes";
import { EMAIL_SLUG } from "../../shared/email";
import { appMeta } from "../../shared/skill-burger/apps";
import type { Bot } from "@/state/store";
import { approvalModeOptions, approvalModeOptionsFor, shownApprovalMode, type ApprovalModeOption } from "./approval-mode-options";
import { botAppScope } from "./bot-app-access";
import { t } from "./i18n";

export interface NewBotStart {
  limits: Partial<Pick<Bot, "approvalMode" | "computer" | "composio" | "connectorScopes" | "connectorTools">>;
  apps: readonly { slug: string; on: boolean }[];
  mcp: readonly { name: string; on: boolean }[];
  personApps: readonly string[];
  engine?: string;
}

/** What the person takes from it. An app left out stays as it would be. */
export interface NewBotLess { level: ApprovalMode | null; noComputer: boolean; apps: Readonly<Record<string, ConnectorScope | null>>; serversOff: readonly string[] }
export const NO_LESS: NewBotLess = { level: null, noComputer: false, apps: {}, serversOff: [] };
export type LessSettings = Partial<Pick<Bot, "approvalMode" | "computer" | "connectorScopes" | "mcpServers">>;

/** Every app it would have. Each person's own and Email count before anyone connects them: a list without them takes them away. */
export function startingApps({ limits, apps, personApps }: NewBotStart): { slug: string; label: string; domain: string | null; level: ConnectorScope }[] {
  return [...new Set([...apps.map(({ slug }) => slug), ...personApps, EMAIL_SLUG])].flatMap((slug) => {
    const level = limits.connectorScopes?.accounts?.[slug]?.length === 0 ? null : botAppScope(limits, slug), { label, domain } = appMeta(slug);
    return level ? [{ slug, label: slug === EMAIL_SLUG ? t("email.title") : label, domain, level }] : [];
  }).sort((one, other) => one.label.localeCompare(other.label));
}

export const startingServers = ({ mcp }: NewBotStart): string[] => mcp.filter(({ on }) => on).map(({ name }) => name);

/** The level it would start at, and that one with those more closed that its engine has. */
export function startingLevels({ limits, engine = "" }: NewBotStart): { normal: ApprovalMode; options: ApprovalModeOption[] } {
  const normal = shownApprovalMode(engine, limits.approvalMode ?? DEFAULT_APPROVAL_MODE), had = approvalModeOptionsFor(engine, false);
  const options = approvalModeOptions().flatMap((option) => {
    const offered = had.find(({ mode }) => mode === option.mode);
    return option.mode === normal ? [offered ?? option] : offered && levelWithin(option.mode, normal) ? [offered] : [];
  });
  return { normal, options };
}

/** Only what was taken, never past what it would have: the server refuses the whole bot for one setting that asks for more. */
export function lessSettings(start: NewBotStart, less: NewBotLess): LessSettings {
  const { limits } = start, { normal } = startingLevels(start), had = startingApps(start), servers = startingServers(start);
  const kept = had.flatMap(({ slug, level }) => {
    const asked = Object.hasOwn(less.apps, slug) ? less.apps[slug]! : level;
    return asked === null ? [] : [{ slug, level: level === "read" ? level : asked, less: asked === "read" && level !== "read" }];
  });
  const left = servers.filter((name) => !less.serversOff.includes(name)), limited = limits.connectorScopes?.accounts ?? {};
  const accounts = Object.fromEntries(kept.flatMap(({ slug }) => (limited[slug] ? [[slug, limited[slug]]] : [])));
  const connectorScopes: ConnectorScopes = { apps: Object.fromEntries(kept.map(({ slug, level }) => [slug, level])), ...(Object.keys(accounts).length ? { accounts } : {}) };
  return {
    ...(less.level && less.level !== normal && levelWithin(less.level, normal) ? { approvalMode: less.level } : {}),
    ...(less.noComputer && limits.computer !== "off" ? { computer: "off" as const } : {}),
    ...(kept.length < had.length || kept.some((one) => one.less) ? { connectorScopes } : {}),
    ...(left.length < servers.length ? { mcpServers: left } : {}),
  };
}
