// Rows for what neither the settings file nor a bot's fields show: the Vault, a bot's setup files, the server's skill
// library and the team's memory. Security invariant: a row holds an item's id and name and the names of what changed,
// never a value, a password, a token or a file's text.
import type { AdminActionRow } from "./admin-activity.ts";
import type { VaultReader, VaultStore } from "./vault-store.ts";

type VaultKind = "secret" | "login" | "password-manager";
type VaultVerb = "create" | "update" | "delete" | "connect" | "disconnect";
type BotAction = "memory.update" | "memory.delete" | "instructions.update" | "skill.create" | "skill.update" | "skill.delete" | "skill.restore";

export type ItemChange =
  | { on: "vault"; kind: VaultKind; verb: VaultVerb; id?: string }
  | { on: "bot"; botId: string; action: BotAction; skill?: string; room?: string }
  | { on: "shared"; kind: "library-skill" | "team-memory"; verb: "create" | "update" | "delete"; id?: string };

const MANAGERS: Record<string, string> = { "1password": "1Password", bitwarden: "Bitwarden", "bitwarden-secrets": "Bitwarden Secrets Manager" };
const VERBS: Record<string, VaultVerb> = { POST: "create", PATCH: "update", DELETE: "delete" };

const vault = (kind: VaultKind, verb: VaultVerb, id?: string): ItemChange => ({ on: "vault", kind, verb, ...(id ? { id } : {}) });

function vaultChange(method: string, path: string): ItemChange | null {
  const manager = /^\/api\/logins\/(1password|bitwarden-secrets|bitwarden)(?:\/(.+))?$/.exec(path);
  if (manager) {
    const [, id, rest] = manager;
    if (!rest) return method === "POST" ? vault("password-manager", "connect", id) : method === "DELETE" ? vault("password-manager", "disconnect", id) : null;
    const grants = (method === "PATCH" && /^(?:vaults|items\/[\w-]+)\/[\w-]+$/.test(rest)) || (method === "PUT" && rest === "items");
    return grants ? vault("password-manager", "update", id) : null;
  }
  for (const [kind, root] of [["secret", "/api/vault/secrets"], ["login", "/api/logins"]] as const) {
    if (path === root) return method === "POST" ? vault(kind, "create") : null;
    const id = path.startsWith(`${root}/`) ? path.slice(root.length + 1) : "";
    if (/^[\w-]+$/.test(id)) return method === "PATCH" || method === "DELETE" ? vault(kind, VERBS[method]!, id) : null;
  }
  return null;
}

const BOT_ROUTES: ReadonlyArray<readonly [methods: string, rest: RegExp, action: BotAction]> = [
  ["PUT", /^memory$/, "memory.update"],
  ["PUT", /^memory\/file$/, "memory.update"],
  ["DELETE", /^memory\/file$/, "memory.delete"],
  ["POST", /^memory\/journal\/[\w-]+\/revert$/, "memory.update"],
  ["POST", /^memory\/tidy$/, "memory.update"],
  ["POST", /^(?:soul\/(?:apply|discard)-file|history\/rollback)$/, "instructions.update"],
  ["POST", /^(?:skills|skill-template)$/, "skill.create"],
  ["PATCH", /^skills\/([a-z0-9-]+)$/, "skill.update"],
  ["POST", /^skills\/([a-z0-9-]+)\/restore$/, "skill.restore"],
  ["POST", /^skills\/([a-z0-9-]+)\/all-bots$/, "skill.update"],
  ["DELETE", /^(?:skills|skills-library)\/([a-z0-9-]+)(?:\/all-bots)?$/, "skill.delete"],
  ["PUT", /^skills-library$/, "skill.update"],
];

function sharedChange(method: string, path: string): ItemChange | null {
  const found = /^\/api\/(skills-library|team-memory)(?:\/([\w-]+))?$/.exec(path);
  if (!found) return null;
  const [, root, id] = found;
  const verb = method === "POST" && !id ? "create" : method === "PATCH" && id ? "update" : method === "DELETE" && id && root === "team-memory" ? "delete" : null;
  return verb && { on: "shared", kind: root === "team-memory" ? "team-memory" : "library-skill", verb, ...(id ? { id } : {}) };
}

export function itemChangeOf(method: string, path: string): ItemChange | null {
  const room = /^\/api\/groups\/([\w-]+)\/memory\/([\w-]+)\/(?:tidy|journal\/[\w-]+\/revert)$/.exec(path);
  if (room) return method === "POST" ? { on: "bot", botId: room[2]!, action: "memory.update", room: room[1]! } : null;
  const shared = sharedChange(method, path);
  if (shared) return shared;
  const bot = /^\/api\/bots\/([\w-]+)\/(.+)$/.exec(path);
  if (!bot) return vaultChange(method, path);
  for (const [methods, rest, action] of BOT_ROUTES) {
    const match = methods === method ? rest.exec(bot[2]!) : null;
    if (match) return { on: "bot", botId: bot[1]!, action, ...(match[1] ? { skill: match[1] } : {}) };
  }
  return null;
}

export interface VaultAuditItem {
  id: string;
  name: string;
  /** A person's own: what they do with it is not an administrator's act. */
  own?: true;
}

/** The secret or login a request names, as its caller sees it, read before the change. */
export function vaultAuditItem(change: ItemChange, store: Pick<VaultStore, "list" | "listSecrets">, reader: VaultReader): VaultAuditItem | undefined {
  if (change.on !== "vault" || !change.id) return undefined;
  if (change.kind === "secret") {
    const found = store.listSecrets(reader).find((secret) => secret.id === change.id);
    return found && { id: found.id, name: found.name, ...(found.own ? { own: true as const } : {}) };
  }
  const found = change.kind === "login" ? store.list(reader).find((login) => login.id === change.id) : undefined;
  return found && { id: found.id, name: found.site, ...(found.own ? { own: true as const } : {}) };
}

/** The ids of the Vault before a create, which the store answers by replacing an item of the same name or account. */
export function vaultIds(change: ItemChange, store: Pick<VaultStore, "list" | "listSecrets">, reader: VaultReader): ReadonlySet<string> | undefined {
  if (change.on !== "vault" || change.verb !== "create") return undefined;
  return new Set((change.kind === "secret" ? store.listSecrets(reader) : store.list(reader)).map((item) => item.id));
}

export interface CardVaultItem {
  kind: "secret" | "login";
  verb: "create" | "update";
  id: string;
  name: string;
  changed?: string[];
}

/** A secret or login saved or lent from a card in a conversation. */
export function cardVaultRow(item: CardVaultItem): Omit<AdminActionRow, "at" | "actor"> {
  return {
    category: "config", action: `${item.kind}.${item.verb}`, target: { kind: item.kind, id: item.id, name: item.name },
    ...(item.changed ? { changed: item.changed } : {}),
  };
}

const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" ? value as Record<string, unknown> : {});
const text = (value: unknown): string | undefined => (typeof value === "string" && value ? value : undefined);

const EDITABLE: Record<string, readonly string[]> = {
  secret: ["name", "value", "bots"],
  login: ["site", "username", "password", "totp", "bots", "exactHost"],
};

export interface ItemFacts {
  before?: VaultAuditItem;
  existing?: ReadonlySet<string>;
  botName?: string;
  roomName?: string;
  /** The group of a team memory; absent for General. */
  unitName?: string;
  url: string;
  body?: unknown;
  answered?: unknown;
}

function changedOf(change: Extract<ItemChange, { on: "bot" }>, facts: ItemFacts): string[] {
  if (change.skill) return [change.skill];
  const reply = record(facts.answered), body = record(facts.body);
  if (change.action.startsWith("skill.")) {
    const installed = [reply.installed].flat().map((one) => text(record(one).name));
    const assigned = Array.isArray(reply.assignedSkills) ? reply.assignedSkills.map(text) : [];
    return [...installed, ...assigned].filter((name): name is string => Boolean(name));
  }
  if (change.action === "instructions.update") return ["soul"];
  const path = text(new URL(facts.url, "http://localhost").searchParams.get("path")) ?? text(body.path) ?? text(reply.path);
  return [...(change.room && facts.roomName ? [facts.roomName] : []), ...(path ? [path] : [])];
}

const SHARED_FIELDS: Record<"library-skill" | "team-memory", readonly string[]> = {
  "library-skill": ["enabled", "everyBot", "groups", "rename"],
  "team-memory": ["name", "detail", "aliases", "kind", "pinned", "key", "accept"],
};

function sharedRow(change: Extract<ItemChange, { on: "shared" }>, facts: ItemFacts): Omit<AdminActionRow, "at" | "actor"> {
  const { kind, verb } = change;
  const sent = record(facts.body);
  const changed = verb === "update" ? SHARED_FIELDS[kind].filter((field) => sent[field] !== undefined) : [];
  const name = kind === "library-skill" ? text(record(record(facts.answered).skill).name) ?? change.id : facts.unitName;
  const id = change.id ?? (kind === "library-skill" ? name : undefined);
  return {
    category: "config", action: `${kind}.${verb}`, target: { kind, ...(id ? { id } : {}), ...(name ? { name } : {}) },
    ...(changed.length ? { changed } : {}),
  };
}

export function itemAuditRows(change: ItemChange, facts: ItemFacts): Array<Omit<AdminActionRow, "at" | "actor">> {
  if (change.on === "shared") return [sharedRow(change, facts)];
  if (change.on === "bot") {
    const changed = changedOf(change, facts);
    return [{
      category: "bot", action: change.action, target: { kind: "bot", id: change.botId, ...(facts.botName ? { name: facts.botName } : {}) },
      ...(changed.length ? { changed } : {}),
    }];
  }
  if (facts.before?.own) return [];
  const { kind } = change;
  const saved = record(record(facts.answered)[kind]);
  if (saved.own === true) return [];
  const id = kind === "password-manager" ? change.id : text(saved.id) ?? change.id;
  const name = kind === "password-manager" ? MANAGERS[change.id!] : text(kind === "login" ? saved.site : saved.name) ?? facts.before?.name;
  const verb = change.verb === "create" && id && facts.existing?.has(id) ? "update" : change.verb;
  const sent = record(facts.body);
  const changed = verb === "update" ? (EDITABLE[kind]?.filter((field) => sent[field] !== undefined) ?? ["bots"]) : [];
  return [{
    category: "config", action: `${kind}.${verb}`, target: { kind, ...(id ? { id } : {}), ...(name ? { name } : {}) },
    ...(changed.length ? { changed } : {}),
  }];
}
