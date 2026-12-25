import { z } from "zod";

import type { ApprovalMode } from "../../shared/approval-mode.ts";
import { credentialIsConfigured, CREDENTIAL_TARGETS, PROVIDER_CREDENTIAL_TARGETS, type CredentialConfig, type CredentialTargetId } from "../../shared/credential-request.ts";
import { COMPOSER_BUTTONS, WINDOW_PREFS, type WindowPrefId } from "../../shared/app-settings.ts";
import { botBox } from "../bot-box/box.ts";
import { adminActorScope, appendAdminAction, botAuditSnapshot, botChangeRows, namedBotFields, scopedPerson } from "../admin-activity.ts";
import { defaultBotThreads, MAX_CONCURRENT_BOT_THREADS } from "../bot-thread-limits.ts";
import { isClaudeBedrock } from "../claude-bedrock.ts";
import { isClaudeEndpoint } from "../claude-endpoints.ts";
import { isCodexEndpoint } from "../codex-endpoints.ts";
import { DATA_DIR, MAX_MCP_CALL_TIMEOUT_MINUTES, MAX_ROOM_TURN_TIMEOUT_MINUTES, mcpCallTimeoutMinutes, MIN_MCP_CALL_TIMEOUT_MINUTES, MIN_ROOM_TURN_TIMEOUT_MINUTES, persistableInstanceConfigs, roomTurnTimeoutMinutes, type AppConfig } from "../config.ts";
import type { InstanceConfig } from "../contracts.ts";
import { createProviderCredentialStore } from "../provider-credential-store.ts";
import { departmentGrants, type DepartmentGrant } from "../department-grants.ts";
import { BUILT_IN_DRIVERS } from "../drivers/builtIn.ts";
import type { ProviderRegistry } from "../harness/registry.ts";
import { endpointDisplayUrl, isAddedEndpoint, localServerAlreadyAdded } from "../openai-compat-endpoints.ts";
import type { RequestAuth } from "../request-auth.ts";
import { PERMISSIONS } from "../../shared/identity/permissions.ts";
import type { CapabilityId } from "../../shared/capabilities.ts";
import { asPerson, type OwnProfile, type PersonOrder } from "./owner-scope.ts";
import { callRoute, type RouteReply } from "../routes/call-route.ts";
import type { RouteHandler } from "../routes/table.ts";
import type { AgentNetworkSettings } from "../host/agent-network.ts";
import type { BotRecord, Store } from "../store.ts";
import type { SettingsPlaceId } from "../../shared/settings-places.ts";
import { placePath } from "./places.ts";
import { botEntries } from "./registry-bots.ts";
import { configEntries } from "./registry-config.ts";
import { declarationActions, declareChange, DECLARE_ALLOWED, type DeclarationDeps, type DeclarationKeep } from "./registry-declarations.ts";
import { externalAgentEntries, type ExternalAgentSettingsDeps } from "./registry-external-agents.ts";
import { networkEntries, type NetworkSettingsDeps } from "./registry-network.ts";
import { orgEntries } from "./registry-org.ts";
import { folderEntries, type FolderSettingDeps } from "./registry-folders.ts";
import { pictureEntries } from "./registry-pictures.ts";
import { windowEntries } from "./registry-window.ts";

/** Where the person changes it by hand: a real place in the app, which the bot names as placePath gives it. */
export type Where = SettingsPlaceId;

interface Base {
  id: string;
  label: string;
  help: string;
  where: Where;
  synonyms: string[];
  /** What a person or bot sees. Never a secret: a key reads as set or not set. */
  read(): string;
  /** What `get` says when the value has to be read from a file. */
  readLater?(): Promise<string>;
}
export interface BatchWriteResult {
  refusal?: string;
  change: string;
  before: unknown;
  skipped?: Array<{ botId: string; name: string; reason: string }>;
}

/** `value` checks what the bot sends at the boundary. `current`, read just before the write, is what Undo writes back to
 * put things as they were (typed as `write` takes it); undefined when the earlier state can't be set back. `describe` is
 * for a change that does not read as before → after: the one line its applied card shows, or why a bot may not make it. */
interface Writable {
  tier: "safe";
  value: z.ZodType;
  allowed: string;
  /** The value's `path` names a picture file: `describe` sees the path, then the host stores the file and `current` and
   * `write` get the stored picture's `avatarUrl` in its place. An empty path stays, for taking the picture off. */
  fromFile?: true;
  current(value: unknown): unknown;
  write(value: unknown): Promise<string | null>;
  writeBatch?(value: unknown): Promise<BatchWriteResult>;
  describe?(value: unknown): { change: string } | { refusal: string };
  /** Optional snapshot key of targeted live fields for Undo staleness checks when `read()` returns constant text. */
  undoTag?(before: unknown): string;
  /** Whether this value lets the agents reach further: refused in a conversation that read outside content. */
  /** A string is the sentence it is refused with. */
  widens?(value: unknown): boolean | string;
}
interface Secret {
  tier: "secret";
  credentialId: CredentialTargetId;
}
interface OwnerOnly {
  tier: "owner-only";
}
export type SettingEntry = Base & (Writable | Secret | OwnerOnly);
export type WritableEntry = Base & Writable;

export type AppRoute = "skills";
export interface RegistryDeps {
  /** Server mode: each person's own folders of the sidebar. */
  folders?: FolderSettingDeps;
  cfg(): AppConfig;
  /** PUT /api/config as Settings does; a refusal comes back as its text. */
  saveConfig(patch: Record<string, unknown>): Promise<string | null>;
  bots(): BotRecord[];
  /** What a bot's profile turns off, its exceptions included. */
  profileOff?(bot: BotRecord): readonly CapabilityId[];
  sections(): string[];
  reorderBots(botIds: string[]): Promise<string | null>;
  /** Moves bots into a sidebar group, making it when new; an empty name ungroups them. */
  groupBots(name: string, botIds: string[]): Promise<string | null>;
  pinBot(botId: string, pinned: boolean): Promise<string | null>;
  /** PATCH /api/bots/:id as the bot's Settings panel does; a refusal comes back as its text. */
  patchBot(botId: string, body: Record<string, unknown>): Promise<string | null>;
  /** One conversation's approval level, set back by Undo after its bot's own was. */
  restoreThreadMode(botId: string, threadId: string, mode: ApprovalMode): void;
  /** Another of the Settings window's routes, called as the window calls it. */
  call(route: AppRoute, method: "POST" | "PUT" | "PATCH" | "DELETE", path: string, body?: Record<string, unknown>): Promise<string | null>;
  /** GET on one of those routes, as the window reads it; null when it answers with an error. */
  read(route: AppRoute, path: string): Promise<Record<string, unknown> | null>;
  credentials(): CredentialConfig;
  window: { read(id: WindowPrefId): unknown; write(id: WindowPrefId, value: unknown): string | null };
  /** The engines Settings → AI lists; never a key. */
  engines(): Array<{ instanceId: string; name: string; working: boolean }>;
  /** POST /api/instances/<path> and DELETE /api/instances/<id>, as Settings does; a refusal comes back as its text. */
  addEngine(path: "openai-compat" | "claude-bedrock", body: Record<string, unknown>): Promise<string | null>;
  removeEngine(instanceId: string): Promise<string | null>;
  /** The declared providers of those engines (registry-declarations.ts). */
  declarations: DeclarationDeps;
  /** The agents' internet access, server mode's. */
  network?: NetworkSettingsDeps;
  /** The agents from outside, server mode's. */
  externalAgents?: ExternalAgentSettingsDeps;
  /** Set by the person-scoped wrapper in server mode: the profile rows are the asking person's own, and the address is the account's. */
  ownProfile?: true;
}

/** A setting's value for a person or bot; empty when unset, so each edge can say "not set" in its own words. */
export const display = (value: unknown): string => (value === undefined || value === null || value === "" ? "" : typeof value === "string" ? value : JSON.stringify(value));
const url = z.string().trim().max(2048).refine((text) => text === "" || /^https?:\/\/\S+$/.test(text), "an http(s) address, or empty to clear");

const KEY_WHERE: Partial<Record<CredentialTargetId, Where>> = {
  onePasswordToken: "vault",
};

export type WritableSpec = Omit<Base, "read"> & Omit<Writable, "tier" | "current" | "write" | "describe" | "writeBatch" | "undoTag" | "widens"> & {
  read?(): string; current(value: never): unknown; write(value: never): Promise<string | null>; writeBatch?(value: never): Promise<BatchWriteResult>; describe?(value: never): { change: string } | { refusal: string }; undoTag?(before: unknown): string; widens?(value: never): boolean | string;
};
/** `line` says what the new value does on the applied card; `refusal` names a value only the person sets, in Settings. */
export type WindowPref = (id: WindowPrefId, label: string, help: string, where: Where, synonyms: string[], allowed: string,
  line?: { says(value: never): string; refusal?(value: never): string | null }) => SettingEntry;
/** One plain line for a change only the person makes, in Settings. */
export const personOnly = (what: string, where: Where) => `${what} is changed only by the person, in ${placePath(where)}. Tell them where in one line; do not try another way.`;

/** Security: a key never passes through the bot. A value naming a key, token, secret or password field is refused at
 * the boundary; `except` lets through a field that only names a saved key. */
export const withoutKeys = <T extends z.ZodType>(schema: T, except: readonly string[] = []) => z.record(z.string(), z.unknown())
  .refine((fields) => !Object.keys(fields).some((field) => !except.includes(field) && /key|token|secret|password/i.test(field)),
    "Never put a key or token in the value. Save it first with set on keys.<id> (a secure card asks the user), then name that id in keyFrom.")
  // The record check above already holds an object; the schema decides its shape.
  .pipe(schema as unknown as z.ZodType<z.output<T>, Record<string, unknown>>);

const PROVIDER_KEY_SECTION = {
  openaiApiKey: "openai", anthropicApiKey: "anthropic", openrouterApiKey: "openrouter", mistralApiKey: "mistral", minimaxApiKey: "minimax", cerebrasApiKey: "cerebras",
  groqApiKey: "groq", greenferenceApiKey: "greenference", modelgoApiKey: "modelgo", metaApiKey: "meta", deepseekApiKey: "deepseek",
} as const satisfies Record<(typeof PROVIDER_CREDENTIAL_TARGETS)[number], keyof CredentialConfig>;
type ProviderKeyId = keyof typeof PROVIDER_KEY_SECTION;
/** A local server takes no key; Settings sends the same stand-in for one. */
const LOCAL_SERVER = { ollama: { name: "Ollama", key: "ollama" }, lmstudio: { name: "LM Studio", key: "lm-studio" } } as const;

const engineName = z.string().trim().min(1).max(80);
const engineUrl = z.string().trim().min(1).max(512);
/** Security: a key never passes through the bot. An engine that needs one names a key the person saved through the
 * secure card (`keyFrom`), and the server reads it at the moment the owner taps Change. */
const engineChange = withoutKeys(z.discriminatedUnion("kind", [
    z.object({ kind: z.enum(["ollama", "lmstudio"]), name: engineName.optional(), url: engineUrl }).strict(),
    z.object({ kind: z.literal("openai-compat"), name: engineName, url: engineUrl, keyFrom: z.enum(PROVIDER_CREDENTIAL_TARGETS), models: z.array(z.string().trim().min(1).max(200)).max(64).optional() }).strict(),
    z.object({ kind: z.literal("bedrock"), name: engineName, awsProfile: z.string().trim().min(1).max(128), awsRegion: z.string().trim().min(1).max(40), model: z.string().trim().min(1).max(160) }).strict(),
    z.object({ kind: z.literal("remove"), instanceId: z.string().regex(/^[\w.-]{1,120}$/) }).strict(),
    declareChange,
  ]), ["keyFrom", "keyEnv"]);
type EngineChange = z.infer<typeof engineChange>;
/** What Undo of an added engine writes: remove any engine a bot may remove that is not in this list. */
type EngineKeep = { kind: "keep"; instanceIds: string[] };
/** The engines a bot may remove: added without a sign-in. Accounts and the built-in engines stay with the owner. */
const removableKind = (instanceId: string, entry: InstanceConfig | undefined) => isAddedEndpoint(instanceId, entry) ? "OpenAI-compatible server"
  : isClaudeBedrock(entry) ? "Claude on Amazon Bedrock" : isClaudeEndpoint(entry) ? "Claude endpoint" : isCodexEndpoint(entry) ? "Codex endpoint" : null;

export function createSettingsRegistry(deps: RegistryDeps): SettingEntry[] {
  const cfg = deps.cfg;
  const names = (ids: readonly string[]) => ids.map((id) => deps.bots().find((bot) => bot.id === id)?.name ?? id).join(", ");
  const writable = (spec: WritableSpec): SettingEntry => ({
    ...spec, tier: "safe", read: spec.read ?? (() => display((spec.current as () => unknown)())), current: spec.current as Writable["current"],
    write: spec.write as Writable["write"], ...(spec.writeBatch ? { writeBatch: spec.writeBatch as Writable["writeBatch"] } : {}), ...(spec.describe ? { describe: spec.describe as Writable["describe"] } : {}), ...(spec.undoTag ? { undoTag: spec.undoTag } : {}),
  });
  const config = <V,>(patch: (value: V) => Record<string, unknown>) => (value: V) => deps.saveConfig(patch(value));
  const windowPref: WindowPref = (id, label, help, where, synonyms, allowed, line) => writable({
    id, label, help, where, synonyms, value: WINDOW_PREFS[id], allowed,
    current: () => deps.window.read(id), write: async (value: unknown) => deps.window.write(id, value),
    ...(line ? { describe: (value: never) => { const refusal = line.refusal?.(value); return refusal ? { refusal } : { change: line.says(value) }; } } : {}),
  });
  const enumOf = (values: readonly string[]) => values.join(", ");
  const pinned = () => deps.bots().filter((bot) => bot.pinned).map((bot) => bot.id);
  const groups = () => Object.fromEntries(deps.sections().map((section) => [section, deps.bots().filter((bot) => bot.section === section).map((bot) => bot.id)]));

  const safe: SettingEntry[] = [
    windowPref("appearance.skin", "Skin", "The window's built-in look; \"system\" follows the computer's light or dark mode. A custom look (any colours, fonts, CSS, pictures) is a theme: use action theme.", "theme", ["theme", "dark mode", "light mode", "colors", "look"], enumOf(WINDOW_PREFS["appearance.skin"].options)),
    windowPref("appearance.advanced", "Advanced mode", "Advanced shows every setting and tool; Simple keeps the everyday ones. Change it only when the person asks for Simple or Advanced mode by name, never to reach another setting: those change in either mode.", "advanced-mode", ["simple mode", "advanced mode", "interface mode"], "true or false"),
    windowPref("appearance.font", "Font", "The app's typeface.", "tool-calls", ["typeface", "typography"], enumOf(WINDOW_PREFS["appearance.font"].options)),
    windowPref("appearance.chatWidth", "Chat width", "How wide the chat column is.", "tool-calls", ["layout", "column", "wide"], enumOf(WINDOW_PREFS["appearance.chatWidth"].options)),
    windowPref("appearance.usageIndicator", "Usage beside the model", "How a plan's usage shows beside the model: bars, or one ring for the chat's AI.", "tool-calls", ["usage", "ring", "bars", "quota", "limits"], "bars or ring",
      { says: (choice: "bars" | "ring") => (choice === "ring" ? "Show usage beside the model as one ring" : "Show usage beside the model as bars") }),
    windowPref("appearance.composerOrder", "Message box buttons order", "The order of the buttons at the end of the message box. List the ones to put first; the rest keep their order. An empty list is the usual order. There is no row for it in Settings: only a bot changes it, when the person asks.", "tool-calls",
      ["composer", "message box", "buttons", "mic", "send button", "order"], `a list of ${COMPOSER_BUTTONS.map((name) => `"${name}"`).join(", ")}, each once`,
      { says: (order: string[]) => (order.length ? `Put the message box's ${order.join(", ")} button${order.length === 1 ? "" : "s"} first, in that order` : "Put the message box's buttons back in their usual order") }),
    windowPref("general.sendKey", "Send key", "Which key sends a message in the composer.", "send-key", ["enter", "typing", "keyboard", "shortcut"], enumOf(WINDOW_PREFS["general.sendKey"].options)),
    windowPref("general.notificationSounds", "Notification sounds", "Play a sound when a bot needs you or finishes.", "notifications", ["sound", "sounds", "mute", "alerts", "notifications"], "true or false"),
    writable({
      id: "general.language", label: "Language", help: "The app's language, as a tag such as en, de or pt-br; empty follows the computer.", where: "language",
      synonyms: ["locale", "translation"], value: z.string().trim().max(16).regex(/^[a-z]{2,3}(-[a-z0-9]{2,8})*$|^$/i, "a language tag such as en or pt-br"), allowed: "a language tag such as en, de, ja, pt-br, zh-tw; empty to follow the computer",
      current: () => cfg().language ?? "", write: config((language: string) => ({ language })),
    }),
    writable({
      id: "bots.order", label: "Bot order", help: "The order bots are listed in the sidebar. Send bot ids from list_bots; bots you leave out keep their places.", where: "sidebar",
      synonyms: ["reorder", "sidebar order", "sort bots", "move bot", "arrange"], value: z.array(z.string().regex(/^[\w-]+$/)).min(1).max(100), allowed: "an array of bot ids in the wanted order",
      current: () => deps.bots().map((bot) => bot.id), read: () => names(deps.bots().map((bot) => bot.id)), write: (botIds: string[]) => deps.reorderBots(botIds),
    }),
    writable({
      id: "bots.pinned", label: "Pinned bots", help: "Which bots are pinned to the top of the sidebar. Send every bot id that should be pinned, including ones already pinned; the rest are unpinned.", where: "sidebar",
      synonyms: ["pin", "pinned", "unpin", "favorite", "favourite", "top", "star"], value: z.array(z.string().regex(/^[\w-]+$/)).max(100), allowed: "an array of the bot ids to pin; an empty array unpins every bot",
      current: pinned, read: () => names(pinned()),
      write: async (botIds: string[]) => {
        const unknown = botIds.find((id) => !deps.bots().some((bot) => bot.id === id));
        if (unknown) return `No bot has the id ${unknown}. Use list_bots for the ids.`;
        for (const bot of deps.bots()) {
          if (Boolean(bot.pinned) === botIds.includes(bot.id)) continue;
          const refusal = await deps.pinBot(bot.id, botIds.includes(bot.id));
          if (refusal) return refusal;
        }
        return null;
      },
    }),
    writable({
      id: "bots.groups", label: "Sidebar groups", help: "Which bots sit in which sidebar group (department). Send an object of group name to bot ids; a bot in no listed group is ungrouped.", where: "sidebar",
      synonyms: ["group", "groups", "department", "departments", "section", "sections", "team", "folder"],
      value: z.record(z.string().trim().min(1).max(60), z.array(z.string().regex(/^[\w-]+$/)).max(100)), allowed: "an object: group name → array of bot ids",
      current: groups,
      read: () => {
        const grouped = Object.entries(groups()).map(([section, ids]) => `${section}: ${names(ids) || "(empty)"}`);
        const loose = deps.bots().filter((bot) => !bot.section).map((bot) => bot.id);
        return [...grouped, ...(loose.length ? [`ungrouped: ${names(loose)}`] : [])].join("; ");
      },
      write: async (wanted: Record<string, string[]>) => {
        const listed = new Set(Object.values(wanted).flat());
        const loosen = deps.bots().filter((bot) => bot.section && !listed.has(bot.id)).map((bot) => bot.id);
        for (const [name, botIds] of Object.entries(wanted)) {
          const refusal = await deps.groupBots(name, botIds);
          if (refusal) return refusal;
        }
        return loosen.length ? deps.groupBots("", loosen) : null;
      },
    }),
    writable({
      id: "threads.maxConcurrentPerBot", label: "Threads per bot", help: "How many conversations one bot may work on at once.", where: "parallel",
      synonyms: ["concurrent", "parallel", "limit", "limits", "thread limit"], value: z.number().int().min(1).max(MAX_CONCURRENT_BOT_THREADS), allowed: `1 to ${MAX_CONCURRENT_BOT_THREADS}`,
      current: () => cfg().threads?.maxConcurrentPerBot ?? defaultBotThreads(), write: config((maxConcurrentPerBot: number) => ({ threads: { maxConcurrentPerBot } })),
    }),
    writable({
      id: "threads.eventLogRetentionDays", label: "Thread log retention", help: "Days a closed conversation's event logs are kept; null keeps them forever.", where: "storage",
      synonyms: ["cleanup", "clean up", "retention", "logs", "delete old", "storage"], value: z.number().int().min(1).max(3650).nullable(), allowed: "1 to 3650 days, or null to keep forever",
      current: () => cfg().threads?.eventLogRetentionDays ?? null, read: () => display(cfg().threads?.eventLogRetentionDays ?? "forever"),
      write: config((eventLogRetentionDays: number | null) => ({ threads: { eventLogRetentionDays } })),
    }),
    writable({
      id: "rooms.turnTimeoutMinutes", label: "Room turn timeout", help: "Minutes a bot's turn in a room may run before it is stopped.", where: "group-turns",
      synonyms: ["room", "channel", "timeout", "turn limit"], value: z.number().int().min(MIN_ROOM_TURN_TIMEOUT_MINUTES).max(MAX_ROOM_TURN_TIMEOUT_MINUTES), allowed: `${MIN_ROOM_TURN_TIMEOUT_MINUTES} to ${MAX_ROOM_TURN_TIMEOUT_MINUTES} minutes`,
      current: () => roomTurnTimeoutMinutes(cfg()), write: config((turnTimeoutMinutes: number) => ({ rooms: { turnTimeoutMinutes } })),
    }),
    writable({
      id: "mcp.callTimeoutMinutes", label: "MCP call timeout", help: "Minutes one MCP tool call may run.", where: "limits",
      synonyms: ["mcp", "tool timeout", "call timeout"], value: z.number().int().min(MIN_MCP_CALL_TIMEOUT_MINUTES).max(MAX_MCP_CALL_TIMEOUT_MINUTES), allowed: `${MIN_MCP_CALL_TIMEOUT_MINUTES} to ${MAX_MCP_CALL_TIMEOUT_MINUTES} minutes`,
      current: () => mcpCallTimeoutMinutes(cfg()), write: config((callTimeoutMinutes: number) => ({ mcp: { callTimeoutMinutes } })),
    }),
    writable({
      id: "bots.defaultModel", label: "Default model for new bots", help: "The engine and model a newly created bot starts on; existing bots keep theirs. Ids come from list_models.", where: "new-bots",
      synonyms: ["default model", "new bots", "model", "engine"], value: z.object({ instanceId: z.string().min(1).max(80), model: z.string().min(1).max(200) }), allowed: "{ instanceId, model } from list_models",
      current: () => cfg().defaultModelSelection, read: () => { const selection = cfg().defaultModelSelection; return selection ? `${selection.instanceId} / ${selection.model}` : ""; },
      write: config((defaultModelSelection: { instanceId: string; model: string }) => ({ defaultModelSelection })),
    }),
  ];

  const provider = (id: string, label: string, synonyms: string[], current: () => string | undefined, patch: (text: string) => Record<string, unknown>, keySaved?: () => boolean): SettingEntry => writable({
    id, label, help: `${label}: the address DmzBot sends requests to. Empty uses the provider's own.`, where: "keys", synonyms: [...synonyms, "url", "base url", "endpoint", "address", "proxy"],
    value: url, allowed: "an http(s) address, or empty to clear", current: () => current() ?? "",
    write: async (text: string) => {
      // Security: this address decides where the saved key is sent, so once one is saved only the person moves it.
      if (text !== "" && text !== (current() ?? "") && keySaved?.() === true) return personOnly(`${label} (it decides where the saved key is sent)`, "keys");
      return config(patch)(text);
    },
  });
  const providers: SettingEntry[] = [
    provider("providers.anthropic.url", "Anthropic address", ["anthropic", "claude"], () => cfg().anthropic?.url, (text) => ({ anthropic: { ...cfg().anthropic, url: text } }), () => Boolean(cfg().anthropic?.key)),
    provider("providers.xai.url", "xAI address", ["xai", "grok"], () => cfg().xai?.url, (text) => ({ xai: { ...cfg().xai, url: text } }), () => Boolean(cfg().xai?.key)),
    provider("providers.groq.url", "Groq address", ["groq"], () => cfg().groq?.url, (text) => ({ groq: { ...cfg().groq, url: text } }), () => Boolean(cfg().groq?.key)),
    provider("providers.meta.url", "Meta address", ["meta", "llama"], () => cfg().meta?.url, (text) => ({ meta: { ...cfg().meta, url: text } }), () => Boolean(cfg().meta?.key)),
    provider("providers.openaiCompat.url", "OpenAI-compatible address", ["openai compatible", "custom provider", "ollama", "lm studio", "openrouter"], () => cfg().openaiCompat?.url, (text) => ({ openaiCompat: { ...cfg().openaiCompat, url: text } }), () => Boolean(cfg().openaiCompat?.key)),
    writable({
      id: "providers.openaiCompat.model", label: "OpenAI-compatible model", help: "The model name sent to the OpenAI-compatible provider.", where: "keys",
      synonyms: ["openai compatible", "custom provider", "model name"], value: z.string().trim().max(200), allowed: "a model name, or empty to clear",
      current: () => cfg().openaiCompat?.model ?? "", write: config((model: string) => ({ openaiCompat: { ...cfg().openaiCompat, model } })),
    }),
    provider("voice.baseUrl", "Voice server address", ["tts", "voice", "speech", "chatterbox"], () => cfg().tts?.baseUrl, (text) => ({ tts: { baseUrl: text } })),
  ];

  const secret: SettingEntry[] = (Object.keys(CREDENTIAL_TARGETS) as CredentialTargetId[]).map((credentialId) => {
    const target = CREDENTIAL_TARGETS[credentialId];
    return {
      id: `keys.${credentialId}`, label: target.label, help: target.description, synonyms: ["key", "api key", "token", "credential", target.label.split(" ")[0]!.toLowerCase()],
      where: KEY_WHERE[credentialId] ?? ((PROVIDER_CREDENTIAL_TARGETS as readonly string[]).includes(credentialId) ? "providers" : "keys"),
      tier: "secret", credentialId, read: () => (credentialIsConfigured(deps.credentials(), credentialId) ? "set" : ""),
    };
  });

  const instances = () => persistableInstanceConfigs(cfg());
  const savedKey = (id: ProviderKeyId) => deps.credentials()[PROVIDER_KEY_SECTION[id]]?.key;
  const keyMissing = (id: ProviderKeyId) => `Your ${CREDENTIAL_TARGETS[id].label} is not saved yet. Call set on keys.${id} with no value first (a secure card asks the user for it), then add the engine.`;
  const declarations = declarationActions(instances, deps.declarations);
  const engineNamed = (instanceId: string) => deps.engines().find((engine) => engine.instanceId === instanceId)?.name ?? instanceId;
  const listEngines = () => deps.engines().map(({ instanceId, name, working }) => {
    const entry = instances()[instanceId];
    const url = isAddedEndpoint(instanceId, entry) ? endpointDisplayUrl(entry!.config) : undefined;
    return `${instanceId}: ${name}${url ? ` at ${url}` : ""}${working ? "" : " (not working)"}${removableKind(instanceId, entry) ? "" : " (removed only in Settings)"}${declarations.line(instanceId, name)}`;
  }).join("; ");
  const engines = writable({
    id: "engines", label: "AI engines", help: "The AI engines bots run on. get lists each one's id; set adds one or declares one's provider, with Undo. Removing one deletes its setup and key, so only the person does that, in Settings.", where: "providers",
    synonyms: ["engine", "engines", "ai engine", "add engine", "remove engine", "provider", "providers", "ollama", "lm studio", "lmstudio", "bedrock", "endpoint", "local model"],
    value: engineChange,
    allowed: '{"kind":"ollama" or "lmstudio","url"} for a local server; {"kind":"openai-compat","name","url","keyFrom":"<a keys.* id, e.g. openrouterApiKey>","models"?:[...]}; '
      + `{"kind":"bedrock","name","awsProfile","awsRegion","model"}; ${DECLARE_ALLOWED}. ` + 'Sign-in accounts (Claude, ChatGPT, Antigravity) are signed in by the user: show_card ai-sign-in puts that sign-in in the chat',
    current: (change: EngineChange): EngineKeep | DeclarationKeep => change?.kind === "declare" ? declarations.current(change) : { kind: "keep", instanceIds: deps.engines().map((engine) => engine.instanceId) }, read: listEngines,
    // A declaration says where a saved key goes: nothing a conversation read from outside may move it.
    widens: (change: EngineChange) => change.kind === "declare" && `Nothing changed. This conversation read content from outside, so it cannot declare where an AI's key goes. The person can do it themselves in ${placePath("providers")}.`,
    describe: (change: EngineChange) => {
      if (change.kind === "declare") return declarations.describe(change, engineNamed(change.instanceId));
      if (change.kind === "remove") return { refusal: personOnly("Removing an AI engine", "providers") };
      if (change.kind === "ollama" || change.kind === "lmstudio") {
        const duplicate = localServerAlreadyAdded(instances(), change.url);
        if (duplicate) return { refusal: duplicate };
      }
      if (change.kind === "openai-compat") {
        if (!savedKey(change.keyFrom)) return { refusal: keyMissing(change.keyFrom) };
        return { change: `Add the engine "${change.name}" (OpenAI-compatible) at ${change.url}, sending it your saved ${CREDENTIAL_TARGETS[change.keyFrom].label}` };
      }
      if (change.kind === "bedrock") return { change: `Add the engine "${change.name}" (Claude on Amazon Bedrock), AWS profile ${change.awsProfile} in ${change.awsRegion}, model ${change.model}` };
      return { change: `Add the engine "${change.name ?? LOCAL_SERVER[change.kind].name}" (${LOCAL_SERVER[change.kind].name} on ${change.url})` };
    },
    write: async (change: EngineChange | EngineKeep | DeclarationKeep) => {
      if (change.kind === "declare" || change.kind === "declaration") return declarations.write(change);
      if (change.kind === "keep") {
        for (const { instanceId } of deps.engines()) {
          if (change.instanceIds.includes(instanceId) || !removableKind(instanceId, instances()[instanceId])) continue;
          const refusal = await deps.removeEngine(instanceId);
          if (refusal) return refusal;
        }
        return null;
      }
      if (change.kind === "remove") return personOnly("Removing an AI engine", "providers");
      if (change.kind === "bedrock") return deps.addEngine("claude-bedrock", { displayName: change.name, awsProfile: change.awsProfile, awsRegion: change.awsRegion, model: change.model });
      if (change.kind === "openai-compat") {
        const key = savedKey(change.keyFrom);
        return key ? deps.addEngine("openai-compat", { displayName: change.name, url: change.url, key, ...(change.models ? { models: change.models } : {}) }) : keyMissing(change.keyFrom);
      }
      const local = LOCAL_SERVER[change.kind];
      return deps.addEngine("openai-compat", { displayName: change.name ?? local.name, url: change.url, key: local.key, catalog: change.kind });
    },
  });

  const ownerOnly = (id: string, label: string, help: string, where: Where, synonyms: string[], read: () => string): SettingEntry => ({ id, label, help, where, synonyms, tier: "owner-only", read });
  const owner: SettingEntry[] = [
    ownerOnly("cloud.account", "DmzBot Cloud account", "The account this app is signed in with, and its plan.", "account", ["account", "sign in", "sign out", "plan", "billing", "subscription"], () => "managed in Settings"),
    ownerOnly("vault.logins", "Vault and logins", "Saved website logins and secrets bots may use.", "vault", ["vault", "password", "passwords", "login", "logins", "1password"], () => "managed in Settings"),
    ownerOnly("appearance.sidebarPicture", "Sidebar picture", "The picture at the top of the sidebar; it is a file the person picks or removes.", "sidebar-picture",
      ["wallpaper", "background", "banner", "sidebar image", "picture"], () => "managed in Settings"),
    ownerOnly("people.signIn", "Who may sign in", "On a self-hosted server, the emails or @domains that may sign in, as admins or members. A change could lock someone out, or hand every setting to someone new.",
      "members", ["people", "members", "invite", "roles", "admins", "sign in access"], () => "managed in Settings"),
    ownerOnly("remote.domain", "Custom domain", "The web address this self-hosted server answers on. Changing it can cut off the address the person is using right now.", "domain",
      ["domain", "custom domain", "dns", "public url"], () => cfg().customDomain ?? ""),
    ownerOnly("sandbox.bots", "Bots' sandbox", "Whether bots' own programs run isolated from the server's settings and keys, and why not. Only whoever runs the server switches it, with DMZ_BOT_BOX.",
      "page:overview", ["sandbox", "isolation", "bot box", "bubblewrap"], botSandboxValue),
  ];

  return [...safe, ...providers, engines, ...botEntries(deps, writable), ...pictureEntries(deps, writable), ...configEntries(deps, writable), ...windowEntries(windowPref, (id) => deps.window.read(id)), ...orgEntries(writable), ...(deps.folders ? folderEntries(deps.folders, writable) : []), ...(deps.network ? networkEntries(deps.network, writable) : []), ...(deps.externalAgents ? externalAgentEntries(deps.externalAgents, writable) : []), ...secret, ...owner];
}

function botSandboxValue(): string {
  const status = botBox.sandboxStatus();
  if (!status) return "not reported on this server";
  if (status.state === "off") return "off (DMZ_BOT_BOX=0): bots can read this server's settings and keys";
  return status.state === "on" ? "on" : `refusing (${status.reason}): bots' own programs are not run`;
}

export function findSettings(entries: readonly SettingEntry[], query: string, limit = 8): SettingEntry[] {
  const words = query.toLowerCase().split(/[^a-z0-9.-]+/).filter((word) => word.length > 1);
  if (!words.length) return [];
  const phrase = words.join(" ");
  const scored = entries.map((entry) => {
    const label = entry.label.toLowerCase(), id = entry.id.toLowerCase();
    const synonyms = entry.synonyms.map((synonym) => synonym.toLowerCase());
    const loose = [entry.help, ...synonyms].join(" ").toLowerCase();
    const whole = id === phrase || label === phrase || synonyms.includes(phrase) ? 10 : 0;
    const score = words.reduce((sum, word) => sum + (id === word || label === word ? 6 : label.includes(word) || id.includes(word) ? 3 : loose.includes(word) ? 1 : 0), whole);
    return { entry, score };
  }).filter((hit) => hit.score > 0).sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((hit) => hit.entry);
}

/** The registry over the Settings window's own routes, called as the window calls them. */
export function routeBackedRegistry(deps: {
  cfg(): AppConfig;
  store: Pick<Store, "bots" | "sections" | "patchTask">;
  profileOff: NonNullable<RegistryDeps["profileOff"]>;
  routes: { config: RouteHandler; botOrder: RouteHandler; botPatch: RouteHandler; sections: RouteHandler; instances: RouteHandler } & Record<AppRoute, RouteHandler>;
  providers: Pick<ProviderRegistry, "instances" | "lastSnapshot">;
  credentials(): CredentialConfig;
  window: RegistryDeps["window"];
  /** Server mode: the agents' internet access. */
  network?: AgentNetworkSettings;
  /** Server mode: the agents from outside. */
  externalAgents?: ExternalAgentSettingsDeps;
  /** Server mode: where each person's own order of the bots is kept. */
  order?: PersonOrder | null;
  /** Server mode: each person's own name, "about you" and photo. */
  profiles?: OwnProfile | null;
  /** Server mode: each person's own folders of the sidebar. */
  folders?: FolderSettingDeps;
}): SettingEntry[] {
  // The owner's own turn, asked to change a setting by name: the routes the Settings window calls answer it as an admin
  // session of the server itself. (Passing the asking person's own session is a later step; 4b.3 keeps who may ask.)
  const now = Date.now();
  const auth: RequestAuth = {
    kind: "session", via: "bearer",
    session: { id: "app-settings", tokenHash: "", label: "app settings", createdAt: now, lastSeenAt: now, expiresAt: now + 24 * 60 * 60 * 1000 },
    // Every permission: may() reads only the principal.
    principal: { personId: "app-settings", profile: { id: "app-settings", kind: "owner" }, permissions: new Set(PERMISSIONS), credential: "token" },
  };
  const refusal = async (reply: Promise<RouteReply>) => {
    try {
      const { status, body } = await reply;
      return status < 300 ? null : String(body.error ?? `HTTP ${status}`);
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  };
  const snapshot = (botId: string | undefined) => botAuditSnapshot(deps.store.bots.find((bot) => bot.id === botId) as unknown as Record<string, unknown> | undefined);
  /** The admin activity rows the same request leaves when it comes from the Settings window (beginAdminAudit in
   * server/index.ts): only what it named, and never a person's own DmzBot. */
  const audited = async (write: () => Promise<string | null>, botId?: string, body?: Record<string, unknown>): Promise<string | null> => {
    const scope = adminActorScope.getStore();
    const target = deps.store.bots.find((bot) => bot.id === botId);
    if (!scope || target?.defaultBot?.person) return write();
    const before = snapshot(botId), granted: DepartmentGrant[] = [];
    const refused = await departmentGrants.run(granted, write);
    if (refused !== null) return refused;
    const rows = [
      ...(botId ? botChangeRows({ id: botId, name: deps.store.bots.find((bot) => bot.id === botId)?.name }, before, snapshot(botId), namedBotFields(body)) : []),
      ...granted.flatMap((grant) => botChangeRows(grant, { managedSections: grant.before }, { managedSections: grant.after })),
    ];
    for (const row of rows) appendAdminAction(scope.dataDir, { ...row, actor: scope.actor });
    return null;
  };
  const credentialStore = createProviderCredentialStore(DATA_DIR);
  const network = deps.network;
  return createSettingsRegistry(asPerson({
    ...(deps.externalAgents ? { externalAgents: deps.externalAgents } : {}),
    ...(deps.folders ? { folders: deps.folders } : {}),
    ...(network ? { network: { ...network, bots: () => deps.store.bots,
      saveBotList: (botId: string, list: string[]) => refusal(callRoute(deps.routes.botPatch, { method: "PATCH", path: `/api/bots/${encodeURIComponent(botId)}`, body: { networkAllow: list.length ? list : null }, auth })) } } : {}),
    cfg: deps.cfg, bots: () => deps.store.bots, profileOff: deps.profileOff, sections: () => deps.store.sections, credentials: deps.credentials, window: deps.window,
    saveConfig: (patch) => refusal(callRoute(deps.routes.config, { method: "PUT", path: "/api/config", body: patch, auth })),
    reorderBots: (botIds) => refusal(callRoute(deps.routes.botOrder, { method: "PUT", path: "/api/bots/order", body: { botIds }, auth })),
    pinBot: (botId, pinned) => refusal(callRoute(deps.routes.botPatch, { method: "PATCH", path: `/api/bots/${encodeURIComponent(botId)}`, body: { pinned }, auth })),
    patchBot: (botId, body) => audited(() => refusal(callRoute(deps.routes.botPatch, { method: "PATCH", path: `/api/bots/${encodeURIComponent(botId)}`, body, auth })), botId, body),
    restoreThreadMode: (botId, threadId, mode) => { deps.store.patchTask(botId, threadId, { approvalMode: mode, autoApprove: mode === "auto" }); },
    call: (route, method, path, body) => refusal(callRoute(deps.routes[route], { method, path, ...(body ? { body } : {}), auth })),
    read: async (route, path) => {
      const reply = await callRoute(deps.routes[route], { method: "GET", path, auth }).catch(() => null);
      return reply && reply.status < 300 ? reply.body : null;
    },
    groupBots: (name, botIds) => audited(() => refusal(callRoute(deps.routes.sections, { method: "POST", path: "/api/sidebar-sections", body: { name, botIds }, auth }))),
    engines: () => deps.providers.instances().filter((instance) => instance.enabled).map((instance) => ({
      instanceId: instance.instanceId, working: deps.providers.lastSnapshot(instance.instanceId)?.state === "available",
      name: instance.displayName ?? BUILT_IN_DRIVERS.find((driver) => driver.driverKind === instance.driverKind)?.metadata.displayName ?? instance.instanceId,
    })),
    addEngine: (path, body) => refusal(callRoute(deps.routes.instances, { method: "POST", path: `/api/instances/${path}`, body, auth })),
    removeEngine: (instanceId) => refusal(callRoute(deps.routes.instances, { method: "DELETE", path: `/api/instances/${encodeURIComponent(instanceId)}`, auth })),
    declarations: {
      state: (instanceId, declaration) => credentialStore.state(instanceId, declaration),
      // The declaration route takes a signed-in person, and records who: the one the change is put down to.
      save: (instanceId, declaration) => refusal(callRoute(deps.routes.instances, { method: declaration ? "PUT" : "DELETE",
        path: `/api/instances/${encodeURIComponent(instanceId)}/declaration`, ...(declaration ? { body: declaration } : {}),
        auth: { ...auth, session: { ...auth.session, userId: scopedPerson() ?? "app-settings" } } })),
    },
  }, () => deps.store.bots, deps.order ?? null, deps.profiles ?? null));
}
