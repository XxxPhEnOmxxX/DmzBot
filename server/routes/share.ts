// Templates over HTTP (the group Share modal, the chat card, Import) and behind the bots' `share` tool.
import { unitStructure, unitName } from "../unit-access.ts";
import { botEditor, editorOf } from "../host/automation-authority.ts";
import type { ServerResponse } from "node:http";
import { realpathSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";

import { PackageFormatError, type PackageDocument } from "../../shared/package-format.ts";
import type { TemplateCard } from "../../shared/share-card.ts";
import { readShareFolder, SHARE_FOLDER_MAX_BYTES, type ShareFolder, type ShareFolderFiles } from "../../shared/share-folder.ts";
import type { WireBot, WireGroup } from "../../shared/wire.ts";
import type { json as sendJson } from "../harness/http.ts";
import { PackageImportError, importPackageDocument, importTeamManifest, type PackageImportDeps, type PackageImportResult } from "../package-import.ts";
import type { RequestAuth } from "../request-auth.ts";
import type { Routine } from "../routines.ts";
import { fetchGithubTemplate, GithubTemplateError } from "../share-github.ts";
import { publishToRepo, readRepoFolder, repoFolder, repoFolderOf, repoName, type GithubConnection } from "../share-github-repo.ts";
import { cardText, creditName, readFolderFromDisk, ShareError, type ShareHost } from "../share.ts";
import { zipFolder } from "../share-zip.ts";
import type { BotRecord, GroupRecord } from "../store.ts";
import { parseTeamManifest } from "../team-manifest.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface ShareRouteDeps {
  host: ShareHost;
  /** The bots and routines this request's person may see. */
  bots(auth: RequestAuth): readonly BotRecord[];
  routines(auth: RequestAuth): readonly Routine[];
  /** Those the person only sees in summary: counted, not shared. */
  leftOut?(auth: RequestAuth): readonly Routine[];
  /** True on a desktop's own server: folders on this computer may be read and written. */
  localFolders: boolean;
  importDeps(auth: RequestAuth | null): Promise<PackageImportDeps>;
  /** Makes the group a team template imported by this person lands in; null where it stays a group. */
  templateGroup?(person: string): ((name: string) => TemplateGroup) | null;
  publicBot(bot: BotRecord): WireBot;
  publicGroup(group: GroupRecord): WireGroup;
  broadcast(payload: Record<string, unknown>): void;
  fetchTemplate?: typeof fetchGithubTemplate;
  /** Who a request is, as a published template names whoever published it. */
  who?(auth: RequestAuth): string | undefined;
  /** A request's person on a Team Cloud, whose own GitHub a private link or their repository may use. */
  personOf?(auth: RequestAuth): string | null;
  /** The GitHub connection `person` (null: nobody in particular) may read and write through. */
  github?(person: string | null): Promise<GithubConnection>;
}

/** What the person read in the preview and agreed to have written (ADR 0033): the brief as shown, the leader's key. */
/** `needs`: the yes to what the package asks to have connected, bot by bot, as the preview showed it. */
export interface Confirmed { brief?: string; leader?: string; needs?: Needs }
type Needs = Record<string, readonly string[]>;

/** What each bot of the file asks to have connected: ids of our list, never text of the file's (package-format.ts). */
export const needsOf = (document: PackageDocument) => document.package.agents.flatMap((agent) => agent.needs?.length ? [{ agent: agent.key, name: agent.name, needs: agent.needs }] : []);
export const needsShown = (folder: ShareFolder) => folder.kind === "package" ? needsOf(folder.document) : [];

/** A team template's brief and leader, whole, for the person to read before importing. */
export function teamShown(folder: ShareFolder, creates: boolean) {
  if (folder.kind === "package" && folder.scope === "bot") return undefined;
  const pkg = folder.kind === "package" ? folder.document.package : null;
  const leader = pkg?.agents.find((agent) => agent.key === pkg.team?.leader);
  return { creates, ...(pkg?.team?.brief?.trim() ? { brief: pkg.team.brief } : {}), ...(leader ? { leader: { key: leader.key, name: leader.name } } : {}) };
}

export function confirmedOf(body: unknown): Confirmed {
  const { brief, leader, needs } = (body ?? {}) as Record<string, unknown>;
  if ((brief !== undefined && typeof brief !== "string") || (leader !== undefined && typeof leader !== "string")) throw new ShareError("brief and leader are the texts the preview showed.");
  const lists = needs === undefined || (needs && typeof needs === "object" && Object.values(needs).every((one) => Array.isArray(one) && one.every((id) => typeof id === "string")));
  if (!lists) throw new ShareError("needs is the list the preview showed.");
  return { ...(brief !== undefined ? { brief } : {}), ...(leader !== undefined ? { leader } : {}), ...(needs !== undefined ? { needs: needs as Needs } : {}) };
}

export interface TemplateGroup {
  name: string;
  /** Makes the group with these bots in it, or leaves nothing. */
  take(botIds: readonly string[], agreed: { context?: string; coordinator?: string }): void;
}

export type ImportSource = { url: string } | { path: string } | { files: ShareFolderFiles };

/** Where an import may read from, beyond the source itself. */
export interface ImportReaders {
  /** True on a desktop's own server: folders on this computer may be read. */
  localFolders: boolean;
  fetchTemplate?: typeof fetchGithubTemplate;
  /** The GitHub connection a link that isn't public is read through. */
  github?: () => Promise<GithubConnection>;
}

/** Words for an untrusted folder's refusal: the format's own sentence, else a plain one. */
function refusal(error: unknown): { status: number; error: string } | null {
  if (error instanceof ShareError || error instanceof GithubTemplateError) return { status: error.status, error: error.message };
  if (error instanceof PackageFormatError) return { status: error.code === "too_large" ? 413 : 400, error: error.message };
  if (error instanceof PackageImportError) return { status: error.status, error: error.message };
  return null;
}

/** `{url}`, `{path}` or `{files}`: exactly one, each checked for shape before anything is read. */
export function importSource(body: unknown): ImportSource | string {
  const value = (body && typeof body === "object" && !Array.isArray(body) ? body : {}) as Record<string, unknown>;
  const given = ["url", "path", "files"].filter((key) => value[key] !== undefined);
  if (given.length !== 1) return "Paste a GitHub link or choose a folder.";
  if (typeof value.url === "string") return value.url.trim() ? { url: value.url.trim().slice(0, 2_000) } : "Paste a GitHub link or choose a folder.";
  if (typeof value.path === "string") return isAbsolute(value.path) ? { path: value.path } : "Choose a folder on this computer.";
  const files = value.files;
  if (!files || typeof files !== "object" || Array.isArray(files)) return "Paste a GitHub link or choose a folder.";
  const out: ShareFolderFiles = {};
  let total = 0;
  for (const [path, text] of Object.entries(files as Record<string, unknown>)) {
    if (typeof text !== "string") return "This folder couldn't be read.";
    total += text.length;
    if (total > SHARE_FOLDER_MAX_BYTES * 1.4) return "This folder is larger than 4 MB.";
    out[path] = text;
  }
  return { files: out };
}

/** A public link through raw.githubusercontent.com; one GitHub says isn't there, through the GitHub connection. */
async function readLink(url: string, readers: ImportReaders): Promise<ShareFolder> {
  try {
    return await (readers.fetchTemplate ?? fetchGithubTemplate)(url);
  } catch (error) {
    const at = error instanceof GithubTemplateError && error.status === 404 ? repoFolderOf(url) : null;
    if (!at || !readers.github) throw error;
    const connection = await readers.github();
    if (!connection.ok) {
      throw new GithubTemplateError(`${(error as GithubTemplateError).message} ${connection.reason === "not_connected" ? "If the repository is private, connect GitHub in Apps first." : connection.message}`, 404);
    }
    return readRepoFolder(connection, at);
  }
}

export async function readImport(source: ImportSource, readers: ImportReaders): Promise<ShareFolder> {
  if ("url" in source) return readLink(source.url, readers);
  if ("path" in source) {
    if (!readers.localFolders) throw new ShareError("This server can't import a folder from disk.", 403);
    return readShareFolder(readFolderFromDisk(source.path));
  }
  return readShareFolder(source.files);
}

/** Everything confirmed is checked before anything is made: the person may, and it is what the file holds. */
export function checkConfirmed(confirmed: Confirmed, team: { brief?: string; leader?: string } | undefined, mayGroup: boolean): void {
  if (confirmed.brief === undefined && confirmed.leader === undefined) return;
  if (!mayGroup) throw new ShareError("Only someone who may manage groups can set a group's context or coordinator.", 403);
  if ((confirmed.brief !== undefined && confirmed.brief !== team?.brief) || (confirmed.leader !== undefined && confirmed.leader !== team?.leader)) {
    throw new ShareError("This template changed since you read it. Open it again.", 409);
  }
}

/** Security: the yes is for the list that was read, whole. */
export function checkNeeds(agreed: Needs | undefined, shown: ReturnType<typeof needsOf>): void {
  const whole = (needs: Needs) => JSON.stringify(Object.keys(needs).sort().map((key) => [key, [...needs[key]!].sort()]));
  if (agreed && whole(agreed) !== whole(Object.fromEntries(shown.map((one) => [one.agent, one.needs])))) throw new ShareError("This template changed since you read it. Open it again.", 409);
}

/** Puts a team's imported bots in its new group, with what the person confirmed. */
export function intoGroup(group: TemplateGroup, bots: readonly BotRecord[], confirmed: Confirmed): void {
  const coordinator = confirmed.leader === undefined ? undefined : bots.find((bot) => bot.installedPackage?.agentKey === confirmed.leader)?.id;
  group.take(bots.map((bot) => bot.id), { ...(confirmed.brief !== undefined ? { context: confirmed.brief } : {}), ...(coordinator ? { coordinator } : {}) });
}

/** Adds a template's bots alongside everything here, never as a group: a team lands in a new group when the
 * person may create one (`inGroup`), else its bots come in loose and the brief stays out (ADR 0033). The answer has the shape `/api/teams/import` has, plus how many apps wait to be connected. */
export function addTemplate(folder: ShareFolder, deps: PackageImportDeps, view: Pick<ShareRouteDeps, "publicBot" | "publicGroup" | "broadcast">, inGroup?: (name: string) => TemplateGroup, confirmed: Confirmed = {}) {
  let imported: PackageImportResult;
  let group: TemplateGroup | undefined;
  const team = folder.kind === "package" && folder.scope !== "bot" ? folder.document.package.team : undefined;
  checkConfirmed(confirmed, team, Boolean(inGroup));
  checkNeeds(confirmed.needs, needsShown(folder));
  /** A team import: in a new group when there is one for it, and never in a group. */
  const run = (name: string, work: (options: { mode: "add" }) => PackageImportResult): PackageImportResult => {
    group = inGroup?.(name);
    const result = work({ mode: "add" });
    if (group) intoGroup(group, result.bots, confirmed);
    return result;
  };
  let apps = 0;
  if (folder.kind === "package") {
    const add = (options: { mode: "add" }) => {
      const result = importPackageDocument(folder.document, { trust: "file", ...options, ...(confirmed.needs ? { agreed: true } : {}) }, deps);
      if (result.alreadyAdded) throw new ShareError("This template is already added.", 409);
      return result;
    };
    const pkg = folder.document.package;
    imported = folder.scope === "bot" ? add({ mode: "add" }) : run(pkg.team?.name ?? pkg.name, add);
    apps = folder.document.package.requirements.apps.length + (folder.document.package.connections?.length ?? 0);
  } else {
    let manifest;
    try {
      manifest = parseTeamManifest(folder.manifest as Parameters<typeof parseTeamManifest>[0]);
    } catch (error) {
      throw new ShareError(error instanceof Error ? error.message : "This folder has no bot.md or team.md.");
    }
    imported = run(manifest.team.name, (options) => importTeamManifest(manifest, options, deps));
  }
  const bots = imported.bots.map((bot) => view.publicBot(deps.store.bot(bot.id) ?? bot));
  const groups = imported.groups.map((group) => ({ ...view.publicGroup(deps.store.group(group.id) ?? group), messages: [] }));
  for (const bot of bots) view.broadcast({ kind: "bot", bot });
  for (const group of groups) view.broadcast({ kind: "group", group });
  return {
    name: imported.name, ...(group ? { group: group.name } : {}), bots, groups, routines: imported.routines, offeredSkills: imported.offeredSkills,
    connections: imported.connections, skipped: imported.skipped, ...(imported.networkClosed ? { networkClosed: imported.networkClosed } : {}), brief: confirmed.brief !== undefined, appsToConnect: apps,
    ...(!group && !(folder.kind === "package" && folder.scope === "bot") ? { loose: true as const } : {}),
    ...(team?.brief?.trim() && confirmed.brief === undefined ? { briefLeftOut: true as const } : {}),
  };
}

const TEMPLATE_PATH = /^\/api\/share\/([a-f0-9]{16})(\/publish|\/publish-repo|\/save|\/download)?$/;

/** `{ repo: "owner/repo", folder?, direct? }`, checked; a sentence when it isn't one. */
function repoTarget(body: unknown): { owner: string; repo: string; folder: string; direct: boolean } | string {
  const value = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const target = typeof value.repo === "string" ? repoName(value.repo) : null;
  if (!target) return "Write the repository as owner/repo.";
  const folder = repoFolder(typeof value.folder === "string" ? value.folder : undefined);
  if (folder === null) return "The folder must be plain names separated by /.";
  return { ...target, folder, direct: value.direct === true };
}

async function publishRepo(host: ShareHost, id: string, connection: Extract<GithubConnection, { ok: true }>, target: { owner: string; repo: string; folder: string; direct: boolean }) {
  const { card } = host.get(id);
  const { slug, files } = host.files(id);
  return publishToRepo(connection, { ...target, slug, name: card.name, files });
}

const connectionRefusal = (connection: Extract<GithubConnection, { ok: false }>) =>
  ({ status: connection.reason === "not_connected" ? 409 : connection.reason === "refused" ? 403 : 503, body: { error: connection.message, code: `github_${connection.reason}` } });

export function createShareRoutes(deps: ShareRouteDeps): RouteHandler {
  const { host } = deps;
  const answer = (res: ServerResponse, json: typeof sendJson, error: unknown) => {
    const known = refusal(error);
    if (!known) throw error;
    return json(res, known.status, { error: known.error });
  };
  const mayOpen = (auth: RequestAuth, id: string) => {
    const record = host.record(id);
    return Boolean(record) && (record!.botId === undefined || deps.bots(auth).some((bot) => bot.id === record!.botId));
  };
  const readers = (auth: RequestAuth): ImportReaders => ({
    localFolders: deps.localFolders, fetchTemplate: deps.fetchTemplate,
    ...(deps.github ? { github: () => deps.github!(deps.personOf?.(auth) ?? null) } : {}),
  });
  return async ({ req, res, url, path, method, auth, json, readBody }) => {
    if (method === "GET" && path === "/api/share/github") {
      const connection = deps.github ? await deps.github(deps.personOf?.(auth) ?? null) : null;
      return json(res, 200, connection?.ok ? { connected: true } : { connected: false, reason: connection?.reason ?? "not_connected", error: connection?.message ?? "Connect GitHub in Apps first." });
    }
    if (method === "POST" && path === "/api/share/export") {
      const body = await readBody(req) as Record<string, unknown>;
      const bots = deps.bots(auth);
      const owner = deps.personOf?.(auth) ?? undefined;
      try {
        if (typeof body?.botId === "string") {
          const bot = bots.find((each) => each.id === body.botId && !each.hidden);
          if (!bot) return json(res, 404, { error: "That bot no longer exists." });
          return json(res, 201, host.export({ scope: "bot", bot }, deps.routines(auth), undefined, owner, deps.leftOut?.(auth)).card);
        }
        if (typeof body?.group === "string") {
          const name = unitName(body.group);
          if (name === null) return json(res, 404, { error: "There is no such group." });
          return json(res, 201, host.export({ scope: "team", name, unit: body.group, bots }, deps.routines(auth), undefined, owner, deps.leftOut?.(auth)).card);
        }
        return json(res, 400, { error: "Choose a bot or a group to share." });
      } catch (error) {
        return answer(res, json, error);
      }
    }
    if (method === "POST" && path === "/api/share/import") {
      const body = await readBody(req, SHARE_FOLDER_MAX_BYTES * 2), source = importSource(body);
      if (typeof source === "string") return json(res, 400, { error: source });
      try {
        const confirmed = confirmedOf(body);
        const folder = await readImport(source, readers(auth));
        const person = deps.personOf?.(auth);
        const inGroup = person ? deps.templateGroup?.(person) ?? undefined : undefined;
        if (url.searchParams.get("preview") === "1") return json(res, 200, { details: host.preview(folder), team: teamShown(folder, Boolean(inGroup)), ...(needsShown(folder).length ? { needs: needsShown(folder) } : {}) });
        return json(res, 201, addTemplate(folder, { ...await deps.importDeps(auth), author: editorOf(auth) }, deps, inGroup, confirmed));
      } catch (error) {
        return answer(res, json, error);
      }
    }
    const m = path.match(TEMPLATE_PATH);
    if (!m) return PASS;
    const id = m[1]!;
    if (!mayOpen(auth, id)) return json(res, 404, { error: "This template was deleted." });
    try {
      if (method === "GET" && !m[2]) return json(res, 200, host.get(id));
      if (method === "DELETE" && !m[2]) {
        host.delete(id);
        return json(res, 200, { ok: true });
      }
      if (method === "POST" && m[2] === "/publish") {
        const author = creditName(((await readBody(req)) as { author?: unknown } | null)?.author);
        if (author === null) return json(res, 400, { error: "Put a name in Published by, not an email address." });
        return json(res, 200, await host.publish(id, { ...(author === undefined ? {} : { author }), names: [deps.who?.(auth)] }));
      }
      if (method === "POST" && m[2] === "/publish-repo") {
        const target = repoTarget(await readBody(req));
        if (typeof target === "string") return json(res, 400, { error: target });
        const connection = deps.github ? await deps.github(deps.personOf?.(auth) ?? null) : { ok: false as const, reason: "not_connected" as const, message: "Connect GitHub in Apps first." };
        if (!connection.ok) {
          const refused = connectionRefusal(connection);
          return json(res, refused.status, refused.body);
        }
        return json(res, 200, await publishRepo(host, id, connection, target));
      }
      if (method === "POST" && m[2] === "/save") {
        if (!deps.localFolders) return json(res, 403, { error: "Saving to a folder is not available on this server. Download the template instead." });
        const body = await readBody(req) as Record<string, unknown>;
        if (typeof body?.path !== "string") return json(res, 400, { error: "Choose a folder to save the template in." });
        return json(res, 200, { path: host.saveTo(id, body.path) });
      }
      if (method === "GET" && m[2] === "/download") {
        const { slug, files } = host.files(id);
        const zip = zipFolder(slug, files);
        res.writeHead(200, { "content-type": "application/zip", "content-length": zip.length, "content-disposition": `attachment; filename="${slug}.zip"`, "cache-control": "no-store" });
        res.end(zip);
        return;
      }
    } catch (error) {
      return answer(res, json, error);
    }
    return PASS;
  };
}

export interface ShareToolContext {
  /** Server mode: the key of who asked for this turn. */
  actor?: string;
  /** What this turn sets up waits for that person on the web (host/automation-authority.ts). */
  unconfirmed?: boolean;
  method: string;
  path: string;
  res: ServerResponse;
  json: typeof sendJson;
  readBody: () => Promise<unknown>;
  bot: BotRecord;
  threadId: string;
  /** The person's own message that started this turn; null when a person didn't start it. */
  personMessage: string | null;
  /** Folders the bot may read; a folder path it imports from must be inside one, unless this is a desktop. */
  roots: readonly string[];
  /** Puts a card in this conversation; its message id, or null when the conversation is gone. */
  post(text: string, card: TemplateCard): string | null;
  /** On a Team Cloud, whether the person this turn acts for is an owner or admin there; true anywhere else. */
  actsForAdmin?: boolean;
  /** The person whose own GitHub this turn may use (in their own chat), when each person on the team connects it. */
  githubPerson?: string | null;
}

function within(root: string, path: string): boolean {
  try {
    const rel = relative(realpathSync(root), realpathSync(resolve(path)));
    return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
  } catch {
    return false;
  }
}

const addedWords = (added: ReturnType<typeof addTemplate>) =>
  `Added ${added.bots.map((bot) => bot.name).join(", ")}${added.loose ? ", in no group: whoever manages groups can group them" : ""}${added.briefLeftOut ? ". The template's team brief was left out" : ""}. Routines arrived paused${added.appsToConnect ? `, and ${added.appsToConnect} apps need the person's own accounts` : ""}.`;

const PRIVATE_DETAILS = "Before this turn ends, read the files and take out anything personal: people's names, emails, phone numbers, client names, private links or facts only this person should know. Keep the instructions general. Edit the files in that folder directly: when the turn ends the app keeps your edits for Publish and removes the folder. To change it later, export again.";

/** The `share` tool. Import needs the link or path in the person's own message this turn, so text the bot read
 * elsewhere (a web page, an email) can't make it add bots. */
export function createShareToolRoute(deps: Omit<ShareRouteDeps, "bots" | "routines" | "leftOut"> & { bots(): readonly BotRecord[]; routines(person: string | undefined): readonly Routine[]; leftOut?(person: string | undefined): readonly Routine[]; importDeps(auth: null): Promise<PackageImportDeps> }) {
  const { host } = deps;
  const toolReaders = (ctx: ShareToolContext): ImportReaders => ({
    localFolders: true, fetchTemplate: deps.fetchTemplate,
    ...(deps.github && ctx.actsForAdmin !== false ? { github: () => deps.github!(ctx.githubPerson ?? null) } : {}),
  });
  const shown = (ctx: ShareToolContext, card: TemplateCard) => {
    const messageId = ctx.post(cardText(card), card);
    if (messageId) host.shown(card.id, ctx.threadId, messageId);
  };
  return async (ctx: ShareToolContext): Promise<typeof PASS | void> => {
    if (ctx.method !== "POST" || ctx.path !== "/api/internal/share") return PASS;
    const body = (await ctx.readBody() ?? {}) as Record<string, unknown>;
    const reply = (status: number, text: string) => ctx.json(ctx.res, status, status < 300 ? { text } : { error: text });
    const wholeTeam = body.team === true;
    const group = ctx.bot.unitId;
    // A group's coordinator shares its group (ADR 0033); what the turn's person may export is still asked before this.
    const coordinator = group !== undefined && unitStructure()?.coordinators?.get(group) === ctx.bot.id;
    if (wholeTeam && !coordinator) return reply(403, "Only a group's coordinator can share the team. Share yourself instead, or ask the person to use Share there.");
    try {
      if (body.action === "export") {
        const team = { name: unitName(group!) ?? "", unit: group! };
        const target = wholeTeam ? { scope: "team" as const, ...team, bots: deps.bots() } : { scope: "bot" as const, bot: ctx.bot };
        const made = host.export(target, deps.routines(ctx.actor), { bot: ctx.bot, threadId: ctx.threadId }, ctx.actor, deps.leftOut?.(ctx.actor));
        shown(ctx, made.card);
        const counts = made.card.counts;
        return reply(200, [
          `Made the template folder at ${made.dir} (${counts.skills} skills, ${counts.routines} routines that will arrive paused, ${counts.apps} apps by name only). It has no chats, memory, keys or connection addresses.`,
          ...(made.card.leftOutRoutines ? [`${made.card.leftOutRoutines} routines of other people stayed out: only their authors can share what they say. Tell the person.`] : []),
          PRIVATE_DETAILS,
          "If something you learned would help anyone using this template, add it to a skill in the folder. A card with Publish and Details is in the chat; call share with action publish only when the person asks to publish.",
        ].join("\n"));
      }
      if (body.action === "publish") {
        const record = host.latest(ctx.bot.id, wholeTeam ? "team" : "bot", ctx.actor);
        if (!record) return reply(404, "There is no template to publish yet. Call share with action export first.");
        const card = await host.publish(record.id);
        if (!record.cards.some((each) => each.threadId === ctx.threadId)) shown(ctx, card);
        if (card.status === "published") return reply(200, `Published. The link anyone can import from is ${card.link} and the pull request for review is ${card.prUrl}.`);
        if (card.fallback) return reply(409, `Publishing isn't available here (${card.fallback === "sign_in" ? "this app isn't signed in to DmzBot" : "the community service isn't offered here"}). The card offers Save folder… and the community repository's upload page instead; tell the person.`);
        return reply(502, card.error ?? "Publishing failed. Try again shortly.");
      }
      if (body.action === "import") {
        const link = typeof body.url === "string" ? body.url.trim() : "";
        const path = typeof body.path === "string" ? body.path.trim() : "";
        const given = link || path;
        if (!given || (link && path)) return reply(400, "Pass the url or the path the person gave you.");
        if (!ctx.personMessage || !ctx.personMessage.includes(given)) {
          return reply(403, "Import only what the person linked in their own message just now. Ask them to paste the link or folder path in the chat.");
        }
        if (path && !deps.localFolders && !ctx.roots.some((root) => within(root, path))) return reply(403, "That folder isn't one you can read here.");
        const folder = await readImport(link ? { url: link } : { path }, toolReaders(ctx));
        return reply(201, addedWords(addTemplate(folder, { ...await deps.importDeps(null), maker: ctx.bot, author: botEditor(ctx.actor, ctx.unconfirmed) }, deps)));
      }
      if (body.action === "publish_to_repo") {
        const target = repoTarget({ repo: body.repo, folder: body.path, direct: body.direct });
        if (typeof target === "string") return reply(400, target);
        if (!ctx.personMessage || !ctx.personMessage.toLowerCase().includes(`${target.owner}/${target.repo}`.toLowerCase())) {
          return reply(403, "Publish only to a repository the person named (owner/repo) in their own message just now. Ask them which one.");
        }
        if (ctx.actsForAdmin === false) return reply(403, "Only the team's owner or an admin can publish its templates to a repository. Tell the person.");
        const record = host.latest(ctx.bot.id, wholeTeam ? "team" : "bot", ctx.actor);
        if (!record) return reply(404, "There is no template to publish yet. Call share with action export first.");
        const connection = deps.github ? await deps.github(ctx.githubPerson ?? null) : null;
        if (!connection?.ok) return reply(409, `${connection?.message ?? "Connect GitHub in Apps first."} Tell the person; the GitHub app is in Apps.`);
        const done = await publishRepo(host, record.id, connection, target);
        return reply(200, done.kind === "pull_request" ? `Opened a pull request in ${target.owner}/${target.repo}: ${done.url} (branch ${done.branch}). Import accepts ${done.link} once it is merged.`
          : `Committed the template to ${target.owner}/${target.repo} on ${done.branch}: ${done.link}`);
      }
      return reply(400, "action must be export, publish, import or publish_to_repo.");
    } catch (error) {
      const known = refusal(error);
      if (!known) throw error;
      return reply(known.status, known.error);
    }
  };
}
