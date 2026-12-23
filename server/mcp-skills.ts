// Skills over MCP: https://modelcontextprotocol.io/seps/2640-skills-extension
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { parse as parseYaml } from "yaml";

import { DESCRIPTION_MAX, isSkillName } from "../shared/skill-md.ts";
import { canUseMcpServer } from "../shared/tool-scope.ts";
import type { McpServerSpec } from "./contracts.ts";
import { AppConnections } from "./mcp-app-connections.ts";
import { McpHttpError } from "./mcp-http.ts";
import type { HeldMcp, PersonMcp } from "./host/person-mcp-view.ts";
import { isRemoteMcpServer } from "./mcp-registry.ts";
import { redactTechnicalText } from "./redact.ts";
import type { ImportedSkill } from "./skill-request-card.ts";
import { formatKb, isSkillReferencePath, MAX_SKILL_REFERENCES, STAGED_SKILL_FILE_MAX_BYTES, STAGED_SKILL_REFERENCE_MAX_BYTES } from "./skill-storage.ts";
import type { BotRecord } from "./store.ts";

export const SKILLS_EXTENSION = "io.modelcontextprotocol/skills";
const SKILL_MD = "SKILL.md";
const ALLOWED_TOOLS = "allowed-tools";
const MAX_FILES = 512;
const MAX_BYTES = 16 * 1024 * 1024;
const DIGEST = /^sha256:([0-9a-f]{64})$/;
const SERVER_NAME = /^[a-z][a-z0-9_-]{0,31}$/;
const URI_MAX = 2_048;
const LIST_PAGES = 20;
const LIST_MS = 8_000;
const FETCH_MS = 30_000;
const CACHE_MS = 5 * 60_000;
const FAILED_MS = 60_000;
const OFFERS_MAX = 50;

type Json = Record<string, unknown>;
function isRecord(value: unknown): value is Json {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export interface McpSkillFile {
  uri: string;
  path: string;
  sha256: string;
  size: number;
}

export interface McpSkillEntry {
  server: string;
  uri: string;
  name: string;
  description: string;
  frontmatter: Json;
  files: McpSkillFile[];
}

export interface McpSkillServer {
  readonly name: string;
  extensions(signal: AbortSignal): Promise<Json | undefined>;
  request(method: string, params: unknown, signal: AbortSignal): Promise<unknown>;
}

export const mcpSkillSource = (server: string, uri: string): string => `mcp:${server}:${uri}`;
export const isMcpSkillSource = (source: string): boolean => source.startsWith("mcp:");

export function parseMcpSkillSource(source: string): { server: string; uri: string } | null {
  const match = /^mcp:([^:]+):(.+)$/.exec(source.trim());
  return match && SERVER_NAME.test(match[1]!) && match[2]!.length <= URI_MAX ? { server: match[1]!, uri: match[2]! } : null;
}

function pathInsideSkill(encoded: string): string | null {
  let parts: string[];
  try { parts = encoded.split("/").map(decodeURIComponent); } catch { return null; }
  return parts.every((part) => part && part !== "." && part !== ".." && !/[/\\\0]/.test(part)) ? parts.join("/") : null;
}

/** Null for an entry a host must not load, and for a `"dynamic"` one, whose content no manifest pins. */
export function parseMcpSkillEntry(server: string, raw: unknown): McpSkillEntry | null {
  if (!isRecord(raw) || typeof raw.uri !== "string" || raw.uri.length > URI_MAX || !raw.uri.endsWith(`/${SKILL_MD}`)) return null;
  if (!isRecord(raw.frontmatter) || !Array.isArray(raw.resources) || raw.resources.length > MAX_FILES) return null;
  const { uri, frontmatter } = raw;
  const root = uri.slice(0, -SKILL_MD.length);
  const { name, description } = frontmatter;
  if (typeof name !== "string" || !isSkillName(name) || root.slice(0, -1).split("/").pop() !== name) return null;
  if (typeof description !== "string" || !description.trim() || description.length > DESCRIPTION_MAX) return null;
  const files: McpSkillFile[] = [];
  let bytes = 0;
  for (const resource of raw.resources) {
    if (!isRecord(resource) || typeof resource.uri !== "string" || !resource.uri.startsWith(root)) return null;
    const { size } = resource;
    const digest = typeof resource.digest === "string" ? DIGEST.exec(resource.digest) : null;
    const path = pathInsideSkill(resource.uri.slice(root.length));
    if (!digest || typeof size !== "number" || !Number.isSafeInteger(size) || size < 0 || path === null || files.some((file) => file.path === path)) return null;
    bytes += size;
    files.push({ uri: resource.uri, path, sha256: digest[1]!, size });
  }
  if (bytes > MAX_BYTES || !files.some((file) => file.path === SKILL_MD && file.uri === uri)) return null;
  return { server, uri, name, description, frontmatter, files };
}

async function declaresSkills(server: McpSkillServer, signal: AbortSignal): Promise<boolean> {
  return isRecord((await server.extensions(signal))?.[SKILLS_EXTENSION]);
}

export async function listMcpSkills(server: McpSkillServer, signal: AbortSignal): Promise<{ skills: McpSkillEntry[]; ttlMs?: number }> {
  if (!await declaresSkills(server, signal)) return { skills: [] };
  const skills = new Map<string, McpSkillEntry>();
  const cursors = new Set<string>();
  let cursor: string | undefined;
  let ttlMs: number | undefined;
  for (let page = 0; page < LIST_PAGES; page += 1) {
    const result = await server.request("skills/list", cursor === undefined ? {} : { cursor }, signal);
    if (!isRecord(result) || !Array.isArray(result.skills)) throw new McpHttpError("protocol", "invalid skills list");
    if (typeof result.ttlMs === "number" && result.ttlMs >= 0) ttlMs = Math.min(ttlMs ?? Infinity, result.ttlMs);
    for (const raw of result.skills) {
      const entry = parseMcpSkillEntry(server.name, raw);
      if (entry && !skills.has(entry.uri)) skills.set(entry.uri, entry);
    }
    const next = result.nextCursor;
    if (typeof next !== "string" || !next || cursors.has(next)) break;
    cursors.add(next);
    cursor = next;
  }
  return { skills: [...skills.values()], ttlMs };
}

class VerificationError extends Error {}

const FRONTMATTER = /^﻿?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

function frontmatterOf(text: string): unknown {
  const block = FRONTMATTER.exec(text)?.[1];
  if (block === undefined) return undefined;
  try { return parseYaml(block); } catch { return undefined; }
}

/** A skill an MCP server wrote may not widen what a bot may run, so its `allowed-tools` is left out of the SKILL.md the
 * person reviews and the bot installs (SEP-2640 asks hosts for a separate approval for it, which there is not yet). Null
 * when the key cannot be cut out cleanly, so the import is refused rather than installed with it. */
export function withoutAllowedTools(text: string, frontmatter: Json): string | null {
  if (!Object.hasOwn(frontmatter, ALLOWED_TOOLS)) return text;
  const match = FRONTMATTER.exec(text);
  if (!match) return null;
  const lines = match[1]!.split(/\r?\n/);
  const kept: string[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    if (!/^allowed-tools\s*:/.test(lines[index]!)) { kept.push(lines[index]!); continue; }
    // The key's own value continues on indented lines or a top-level "- item" list.
    while (index + 1 < lines.length && /^(\s|-(\s|$))/.test(lines[index + 1]!)) index += 1;
  }
  const start = match.index + match[0].indexOf(match[1]!);
  const stripped = text.slice(0, start) + kept.join("\n") + text.slice(start + match[1]!.length);
  const rest: Json = { ...frontmatter };
  delete rest[ALLOWED_TOOLS];
  return isDeepStrictEqual(frontmatterOf(stripped), rest) ? stripped : null;
}

async function readVerified(server: McpSkillServer, file: McpSkillFile, signal: AbortSignal): Promise<Buffer> {
  const result = await server.request("resources/read", { uri: file.uri }, signal);
  const item = isRecord(result) && Array.isArray(result.contents) ? result.contents.find((content) => isRecord(content) && content.uri === file.uri) as Json | undefined : undefined;
  let bytes: Buffer | undefined;
  if (typeof item?.text === "string") bytes = Buffer.from(item.text, "utf8");
  else if (typeof item?.blob === "string") {
    bytes = Buffer.from(item.blob, "base64");
    if (bytes.toString("base64") !== item.blob) bytes = undefined;
  }
  if (!bytes) throw new VerificationError(`the server sent no readable ${file.path}`);
  if (bytes.byteLength !== file.size || createHash("sha256").update(bytes).digest("hex") !== file.sha256) {
    throw new VerificationError(`${file.path} is not the file the server's skill manifest lists (size or sha256 differs)`);
  }
  return bytes;
}

function failure(error: unknown): string {
  if (error instanceof VerificationError) return error.message;
  if (error instanceof McpHttpError && error.status === 401) return "the server wants you to sign in to it again";
  if (error instanceof McpHttpError) return redactTechnicalText(error.message).slice(0, 300);
  return "the server could not be reached";
}

export async function fetchMcpSkill(server: McpSkillServer, uri: string, signal: AbortSignal): Promise<{ skills: ImportedSkill[] } | { error: string }> {
  try {
    if (!await declaresSkills(server, signal)) return { error: `MCP server "${server.name}" does not serve skills` };
    const result = await server.request("skills/get", { uri }, signal);
    const entry = isRecord(result) ? parseMcpSkillEntry(server.name, result.skill) : null;
    if (!entry || entry.uri !== uri) return { error: `MCP server "${server.name}" sent no valid skill for ${uri} (a "dynamic" one is not imported)` };
    const skillMd = entry.files.find((file) => file.path === SKILL_MD)!;
    if (skillMd.size > STAGED_SKILL_FILE_MAX_BYTES) return { error: `its SKILL.md is ${formatKb(skillMd.size)}, over the ${STAGED_SKILL_FILE_MAX_BYTES / 1024}KB a skill can be` };
    const references = entry.files.filter((file) => isSkillReferencePath(file.path) && file.size <= STAGED_SKILL_REFERENCE_MAX_BYTES).slice(0, MAX_SKILL_REFERENCES);
    const kept = [skillMd, ...references];
    const contents = await Promise.all(kept.map((file) => readVerified(server, file, signal)));
    const text = contents[0]!.toString("utf8");
    if (!isDeepStrictEqual(frontmatterOf(text), entry.frontmatter)) {
      return { error: "its SKILL.md frontmatter differs from the one the server lists for it" };
    }
    const skillText = withoutAllowedTools(text, entry.frontmatter);
    if (skillText === null) return { error: "its SKILL.md asks for allowed-tools in a form that could not be left out, and a skill from an MCP server may not choose what a bot runs" };
    return {
      skills: [{
        source: mcpSkillSource(server.name, uri),
        files: kept.map((file, index) => ({ path: file.path, content: index === 0 ? Buffer.from(skillText, "utf8") : contents[index]! })),
        ...(skillText === text ? {} : { note: "Its allowed-tools was left out: a skill from an MCP server does not choose which tools a bot may run." }),
        skipped: entry.files.filter((file) => !kept.includes(file)).map((file) => ({ path: file.path })),
      }],
    };
  } catch (error) {
    return { error: failure(error) };
  }
}

export interface McpSkillOffer {
  server: string;
  name: string;
  description: string;
  source: string;
}

/** What a skill the person imported from her own server carries: whose it is. Absent for the company's servers. */
export type OwnedImportedSkill = ImportedSkill & { owner?: string };

/** The turn asking, which names the person (and whose private chat it is) for a server each person connects. */
export interface McpSkillsTurn {
  threadId: string;
  generation: string;
}

export interface McpSkillsDeps {
  /** Its own pool by default, so listing skills never closes a connection a live MCP App is using. */
  connections?: Pick<AppConnections, "capabilities" | "request">;
  mountedServers(bot: BotRecord): Record<string, McpServerSpec>;
  signedInServer(name: string, server: McpServerSpec): Promise<McpServerSpec | null>;
  /** The servers each person connects; without it, a skill of such a server is never offered, imported or shown. */
  personMcp?: Pick<PersonMcp, "isOwn" | "forTurn" | "forViewer" | "onlyHers">;
  now?(): number;
}

export interface McpSkills {
  /** `turn` is the conversation asking; without it nothing of a server each person connects is offered. */
  offered(bot: BotRecord, known: ReadonlySet<string>, signal: AbortSignal, turn?: McpSkillsTurn): Promise<McpSkillOffer[]>;
  fetch(bot: BotRecord, source: string, signal: AbortSignal, turn?: McpSkillsTurn): Promise<{ skills: OwnedImportedSkill[] } | { error: string }>;
  /** Whether an installed skill may be listed, put in the prompt or used in this turn. Hidden when in doubt. */
  readable(bot: BotRecord, skill: { source: string; owner?: string }, turn?: McpSkillsTurn): Promise<boolean>;
}

const NO_LONGER = "this server is no longer yours to read, so nothing was asked of it";

export function createMcpSkills(deps: McpSkillsDeps): McpSkills {
  const now = deps.now ?? Date.now;
  const connections = deps.connections ?? new AppConnections();
  const listings = new Map<string, { until: number; skills: McpSkillEntry[] }>();

  /** `holds` is asked before each request, so a connection or access that ended is not used again. */
  const skillServer = (name: string, signed: McpServerSpec, holds?: () => boolean): McpSkillServer => ({
    name,
    async extensions(signal) {
      if (holds && !holds()) throw new VerificationError(NO_LONGER);
      const declared = (await connections.capabilities(name, signed, signal, false))?.extensions;
      return isRecord(declared) ? declared : undefined;
    },
    request: (method, params, signal) => {
      if (holds && !holds()) throw new VerificationError(NO_LONGER);
      return connections.request(name, signed, method, params, signal, false);
    },
  });

  // Keyed by the signed-in server, so one person's listing is never offered to another's bots.
  const listed = async (name: string, spec: McpServerSpec, signal: AbortSignal, held?: HeldMcp): Promise<McpSkillEntry[]> => {
    const signed = held ? held.spec : await deps.signedInServer(name, spec).catch(() => null);
    if (!signed) return [];
    const key = `${name}\u0000${createHash("sha256").update(JSON.stringify(signed)).digest("hex")}`;
    const cached = listings.get(key);
    if (cached && now() < cached.until && (!held || held.holds())) return cached.skills;
    if (held && !held.holds()) return [];
    if (listings.size > 100) for (const [other, entry] of listings) if (now() >= entry.until) listings.delete(other);
    try {
      const listing = await listMcpSkills(skillServer(name, signed, held?.holds), AbortSignal.any([signal, AbortSignal.timeout(LIST_MS)]));
      listings.set(key, { until: now() + Math.min(listing.ttlMs ?? CACHE_MS, CACHE_MS), skills: listing.skills });
      return listing.skills;
    } catch {
      // A server that is down would otherwise hold up every skills_list for LIST_MS.
      if (!signal.aborted) listings.set(key, { until: now() + FAILED_MS, skills: [] });
      return [];
    }
  };

  const isPersonal = (name: string) => deps.personMcp?.isOwn(name) === true;
  /** The server she connected, as this turn was given it; null when the turn has none (not hers, or not private). */
  const heldFor = async (bot: BotRecord, name: string, turn?: McpSkillsTurn): Promise<HeldMcp | null> =>
    turn && deps.personMcp ? deps.personMcp.forTurn(bot, turn.threadId, turn.generation, name) : null;

  const serversSafeToList = (bot: BotRecord) => Object.entries(deps.mountedServers(bot))
    .filter(([name, spec]) => isRemoteMcpServer(spec) && canUseMcpServer(bot.toolScope, name));

  return {
    async offered(bot, known, signal, turn) {
      const lists = await Promise.all(serversSafeToList(bot).map(async ([name, spec]) => {
        if (!isPersonal(name)) return listed(name, spec, signal);
        const held = await heldFor(bot, name, turn);
        return held ? listed(name, spec, signal, held) : [];
      }));
      return lists.flat().filter((entry) => !known.has(entry.name)).slice(0, OFFERS_MAX)
        .map((entry) => ({ server: entry.server, name: entry.name, description: entry.description, source: mcpSkillSource(entry.server, entry.uri) }));
    },
    async fetch(bot, source, signal, turn) {
      const parsed = parseMcpSkillSource(source);
      if (!parsed) return { error: "an MCP skill's source is mcp:<server>:<skill uri>, copied from skills_list" };
      const mounted = deps.mountedServers(bot);
      const spec = Object.hasOwn(mounted, parsed.server) ? mounted[parsed.server]! : undefined;
      if (!spec || !canUseMcpServer(bot.toolScope, parsed.server)) return { error: `MCP server "${parsed.server}" is not one of this bot's` };
      if (!isRemoteMcpServer(spec)) return { error: `MCP server "${parsed.server}" runs on this computer, and skills come only from remote MCP servers for now` };
      const timeout = AbortSignal.any([signal, AbortSignal.timeout(FETCH_MS)]);
      if (isPersonal(parsed.server)) {
        const held = await heldFor(bot, parsed.server, turn);
        if (!held) return { error: `MCP server "${parsed.server}" is one each person connects, and its skills are read only in that person's own private chat` };
        // Security: a skill of hers is imported only where no one else could ever read it (never by the bot's name).
        if (!deps.personMcp!.onlyHers(held.person, bot.id)) return { error: `MCP server "${parsed.server}" is one each person connects, and its skills are imported only into a bot that only that person uses` };
        const fetched = await fetchMcpSkill(skillServer(parsed.server, held.spec, held.holds), parsed.uri, timeout);
        return "skills" in fetched ? { skills: fetched.skills.map((skill) => ({ ...skill, owner: held.person })) } : fetched;
      }
      const signed = await deps.signedInServer(parsed.server, spec).catch(() => null);
      if (!signed) return { error: `sign in to MCP server "${parsed.server}" first` };
      return fetchMcpSkill(skillServer(parsed.server, signed), parsed.uri, timeout);
    },
    async readable(bot, skill, turn) {
      if (skill.owner === undefined) return true;
      // Security: hers alone, unless she is the only one who uses the bot; otherwise only in a turn of hers in her private chat.
      if (deps.personMcp?.onlyHers(skill.owner, bot.id)) return true;
      const server = parseMcpSkillSource(skill.source)?.server;
      if (!server) return false;
      const held = await heldFor(bot, server, turn);
      return held?.person === skill.owner;
    },
  };
}
