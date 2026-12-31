import { mayManageBot } from "../host/bot-manages.ts";
import { z } from "zod";
import { accessFromVisibility, visibilityFromAccess } from "../../shared/bot-access.ts";
import type { AppTrigger } from "../../shared/app-triggers.ts";
import { MAX_TEAM_BACKUP_BYTES, parseTeamBackup, TEAM_BACKUP_WAYS_IN } from "../../shared/team-backup.ts";
import type { WebhookTrigger } from "../../shared/webhooks.ts";
import type { BotVisibility, WireBot, WireGroup } from "../../shared/wire.ts";
import { validateBotCwd } from "../bot-cwd.ts";
import { isBotPackage, parsePackageDocument, type PackageDocument } from "../bot-package.ts";
import { parseVisibility } from "../bot-visibility.ts";
import type { PeopleDirectory } from "../identity/people-directory.ts";
import { serverEntries } from "./bot-access.ts";
import { teamCreator } from "../new-bot-sharing.ts";
import { automationSummary } from "../automation-summary.ts";
import { editorOf } from "../host/automation-authority.ts";
import type { ModelSelection } from "../contracts.ts";
import type { OrgLibrary } from "../org-library.ts";
import {
  PackageImportError,
  importPackageDocument,
  importTeamManifest,
  type PackageImportDeps,
  type PackageImportResult,
} from "../package-import.ts";
import type { Routine, RoutineManager } from "../routines.ts";
import type { BotRecord, GroupRecord, Store } from "../store.ts";
import { createTeamBackup, importTeamBackup, previewTeamBackup } from "../team-backup.ts";
import { restoreAutomations, type WaysIn } from "../team-backup-automations.ts";
import type { Restoring } from "../team-backup-connections.ts";
import type { LimitsBeside } from "../team-backup-beside.ts";
import type { BackupStructure } from "../team-backup-structure.ts";
import { fetchGithubTeam, fetchLibraryTeam, fetchTeamCatalog } from "../team-library.ts";
import { withCatalogPictures } from "../team-library-pictures.ts";
import { parseTeamManifest } from "../team-manifest.ts";
import { requireSender, type RequestAuth } from "../request-auth.ts";
import { may } from "../request-auth.ts";
import { mayRunCommands, permissionRefusal } from "../identity/trust-fields.ts";
import { PASS, type RouteHandler } from "./table.ts";
import { checkConfirmed, checkNeeds, confirmedOf, intoGroup, type ShareRouteDeps } from "./share.ts";
import { needsOf } from "../package-needs.ts";
import { ShareError } from "../share.ts";
import { refusalBody, userError } from "../user-errors.ts";
import { asFile } from "../harness/http.ts";
import type { AdminActionRow } from "../admin-activity.ts";

export interface TeamRouteDeps {
  /** A request's person, and the group a team they add from the shelf lands in (ADR 0033). */
  personOf?(auth: RequestAuth): string | null;
  templateGroup?: ShareRouteDeps["templateGroup"];
  store: Store;
  /** A bot with what its capability profile turns off too. */
  effective?(bot: BotRecord): BotRecord;
  /** The exporting person's name, as a package's author: the server's profile's, or on a Team Cloud the person's own. */
  authorName(auth: RequestAuth): string | undefined;
  routines(): RoutineManager | null;
  /** The people of the server, whom an import names by key. */
  serverPeople: Pick<PeopleDirectory, "isActive">;
  orgLibrary(): Pick<OrgLibrary, "list" | "preview" | "add" | "offeredSkills" | "addOfferedSkill"> | null;
  broadcast(payload: Record<string, unknown>): void;
  publicBot(bot: BotRecord): WireBot;
  publicGroupState(record: GroupRecord): WireGroup;
  groupWithThread(group: GroupRecord): WireGroup;
  defaultSelection(): Promise<ModelSelection>;
  packageImportDeps(selection: ModelSelection): PackageImportDeps;
  /** On a Team Cloud: false for someone else's private chat, which a team backup never carries. */
  threadShown?(auth: RequestAuth): (threadId: string) => boolean;
  /** On a Team Cloud: false for someone else's own DmzBot, which no export carries. */
  botShown?(auth: RequestAuth): (botId: string) => boolean;
  /** Whether the person may edit the bot: a backup carries what a bot is set up with, so it holds no other. */
  botEdited(auth: RequestAuth): (botId: string) => boolean;
  /** The limits of a bot kept outside its record; false for who may not see usage caps. */
  limitsBeside(seesCaps: boolean): LimitsBeside;
  /** What whoever restores a backup may give its bots, as they stand when it is asked. */
  restoring(auth: RequestAuth): Restoring;
  /** Writes who took a backup away in the activity log. */
  record(auth: RequestAuth, row: Omit<AdminActionRow, "at" | "actor">): void;
  /** On a Team Cloud: false for a routine its asker does not see whole. */
  routineShown?(auth: RequestAuth): (routine: Routine) => boolean;
  /** Webhooks and app events, carried by the backup as routines are. */
  automations?(): WaysIn;
  /** The groups of a team backup, for who may change the structure; null for anyone else. */
  structure?(auth: RequestAuth): BackupStructure | null;
  /** Tells the authors of restored routines that theirs wait for them. */
  awaitingAuthors?(items: readonly (Routine | WebhookTrigger | AppTrigger)[], kind?: "webhook" | "app"): void;
}

export function createTeamRoutes(deps: TeamRouteDeps): RouteHandler {
  const routinesFor = (auth: RequestAuth): Routine[] => {
    const all = deps.routines()!.listRoutines();
    const shown = deps.routineShown?.(auth);
    // Who administers the server backs up every routine, a copy to restore from; a route's answer still doesn't show them.
    return shown && !may(auth, "server.manage") ? all.filter(shown) : all;
  };
  const { store, broadcast, publicBot, publicGroupState, groupWithThread, defaultSelection, packageImportDeps, serverPeople, routineShown, awaitingAuthors, automations, structure, limitsBeside, restoring } = deps;
  const waysInFor = (auth: RequestAuth) => {
    const ways = automations?.();
    if (!ways) return undefined;
    // Seen whole, or by who administers the server, as with routines (`routineShown` answers for any automation).
    const shown = may(auth, "server.manage") ? undefined : routineShown?.(auth);
    const mine = <T extends WebhookTrigger | AppTrigger>(items: T[]) => (shown ? items.filter((item) => shown(item as unknown as Routine)) : items);
    return { webhooks: mine(ways.webhooks.list()), apps: mine(ways.apps.list()) };
  };
  return async ({ req, res, url, path, method, auth, json, readBody }) => {
    let m: RegExpMatchArray | null = null;
    const routines = deps.routines();
    const orgLibrary = deps.orgLibrary();
    const inGroupFor = () => {
      const person = deps.personOf?.(auth);
      return person ? deps.templateGroup?.(person) ?? undefined : undefined;
    };
    if (method === "POST" && path === "/api/teams/export") {
      const body = await readBody(req, 8 * 1024 * 1024);
      if (body?.format !== "backup") return json(res, 400, { error: "Only backups are exported here. Share a bot or a group as a template instead." });
      const botShown = deps.botShown?.(auth), exportable = botShown ? store.bots.filter((bot) => botShown(bot.id)) : store.bots;
      const profileName = deps.authorName(auth);
      const name = typeof body.name === "string" && body.name.trim() ? body.name.trim() : profileName ? `${profileName}'s Team` : "My DmzBot Team";
      if (exportable.length === 0) return json(res, 400, { error: "Create a bot before exporting your team" });
      try {
        const file = createTeamBackup(store, routinesFor(auth), name, deps.threadShown?.(auth), deps.effective, waysInFor(auth), structure?.(auth), { sees: botShown ?? (() => true), edits: deps.botEdited(auth), beside: deps.limitsBeside(may(auth, "usage.manage")), floors: (botId) => mayManageBot(auth, botId) });
        const included = file.bots.length, leftOut = file.botsLeftOut ?? 0;
        deps.record(auth, { category: "bot", action: "bot.backup", target: { kind: "bots" }, after: { botsIncluded: included, botsLeftOut: leftOut } });
        // Beside the file too: a caller that only saves it still learns that it is not every bot.
        res.setHeader("x-dmzbot-backup-bots", included);
        res.setHeader("x-dmzbot-backup-bots-left-out", leftOut);
        return json(res, 200, asFile(file));
      } catch (error) {
        return json(res, 400, { error: error instanceof Error ? error.message : "Team could not be exported" });
      }
    }
    if (method === "GET" && path === "/api/team-library/catalog") {
      try {
        return json(res, 200, await withCatalogPictures(await fetchTeamCatalog()));
      } catch (error) {
        return json(res, 502, { error: error instanceof Error ? error.message : "The team library is unavailable" });
      }
    }
    m = path.match(/^\/api\/team-library\/teams\/([a-z0-9][a-z0-9-]*)$/);
    if (m && method === "GET") {
      try {
        return json(res, 200, await fetchLibraryTeam(m[1]));
      } catch (error) {
        const status = (error as { status?: number }).status === 404 ? 404 : 502;
        return json(res, status, { error: error instanceof Error ? error.message : "The team could not be loaded" });
      }
    }
    if (method === "POST" && path === "/api/team-library/github") {
      const body = await readBody(req);
      if (typeof body.url !== "string" || !body.url.trim()) {
        return json(res, 400, { error: "A GitHub URL is required" });
      }
      try {
        return json(res, 200, await fetchGithubTeam(body.url));
      } catch (error) {
        const status = (error as { status?: number }).status === 404 ? 404 : 400;
        return json(res, status, { error: error instanceof Error ? error.message : "The GitHub team could not be loaded" });
      }
    }
    if (method === "GET" && path === "/api/org-library") {
      return json(res, 200, orgLibrary?.list() ?? { organization: null, packages: [] });
    }
    m = path.match(/^\/api\/org-library\/packages\/([a-f0-9-]{36})$/);
    if (m && method === "GET") {
      const outcome = orgLibrary?.preview(m[1]!);
      if (!outcome) return json(res, 404, { error: "This package is not in your organization's library.", code: "not_listed" });
      return outcome.ok ? json(res, 200, { ...outcome.value, creates: Boolean(inGroupFor()), ...(needsOf(outcome.value.document).length ? { needs: needsOf(outcome.value.document) } : {}) }) : json(res, outcome.status, { error: outcome.error, code: outcome.code });
    }
    if (method === "POST" && path === "/api/org-library/add") {
      const body = await readBody(req);
      const packageId = typeof body?.packageId === "string" && /^[a-f0-9-]{36}$/.test(body.packageId) ? body.packageId : null;
      if (!packageId) return json(res, 400, { error: "Choose a package from your organization's library." });
      if (!orgLibrary) return json(res, 404, { error: "This package is not in your organization's library.", code: "not_listed" });
      const shelf = orgLibrary.preview(packageId), team = shelf.ok ? shelf.value.document.package.team : undefined;
      const inGroup = team ? inGroupFor() : undefined;
      let confirmed: ReturnType<typeof confirmedOf>;
      try {
        confirmed = confirmedOf(body);
        checkConfirmed(confirmed, team, Boolean(inGroup));
        checkNeeds(confirmed.needs, shelf.ok ? needsOf(shelf.value.document) : []);
      } catch (error) {
        if (error instanceof ShareError) return json(res, error.status, { error: error.message });
        throw error;
      }
      const outcome = orgLibrary.add(packageId, { ...packageImportDeps(await defaultSelection()), ...teamCreator(auth), author: editorOf(auth), connect: restoring(auth) }, confirmed.needs);
      if (!outcome.ok) return json(res, outcome.status, { error: outcome.error, code: outcome.code });
      if (outcome.value.alreadyAdded) return json(res, 200, outcome.value);
      const imported = outcome.value.result;
      // After the add, which may find the package already here: a group made before would be left empty.
      let group: string | undefined;
      const made = inGroup?.(team!.name);
      try {
        if (made) intoGroup(made, imported.bots, confirmed);
        group = made?.name;
      } catch (error) {
        console.error(`[org-library] the group for ${imported.name} could not be made: ${error instanceof Error ? error.message : String(error)}`);
      }
      return json(res, 201, {
        ...(group ? { group } : {}), ...(team && !group ? { loose: true } : {}),
        ...(team?.brief?.trim() && !(group && confirmed.brief !== undefined) ? { briefLeftOut: true } : {}),
        alreadyAdded: false,
        installId: imported.installId,
        name: imported.name,
        bots: imported.bots.map((bot) => publicBot(store.bot(bot.id) ?? bot)),
        groups: imported.groups.map((created) => ({ ...publicGroupState(store.group(created.id) ?? created), messages: [] })),
        routines: imported.routines,
        offeredSkills: imported.offeredSkills,
        connections: imported.connections,
        skipped: imported.skipped,
        brief: Boolean(group && confirmed.brief !== undefined),
        notes: imported.notes,
        presets: imported.presets ?? [],
      });
    }
    if (method === "GET" && path === "/api/org-library/skills") {
      const botId = url.searchParams.get("botId") ?? undefined;
      return json(res, 200, orgLibrary?.offeredSkills(botId) ?? { organization: null, skills: [] });
    }
    if (method === "POST" && path === "/api/org-library/skills") {
      const body = await readBody(req);
      const parsed = z.object({ botId: z.string().min(1).max(128), installId: z.string().regex(/^[a-f0-9]{32}$/), name: z.string().min(1).max(64) })
        .safeParse(body);
      if (!parsed.success) return json(res, 400, { error: "Choose a bot and a skill from your organization's library." });
      if (!orgLibrary) return json(res, 404, { error: "This package is not in your organization's library.", code: "not_listed" });
      const outcome = orgLibrary.addOfferedSkill(parsed.data.botId, parsed.data.installId, parsed.data.name);
      return outcome.ok ? json(res, 201, { skill: outcome.value }) : json(res, outcome.status, { error: outcome.error, code: outcome.code });
    }
    if (method === "POST" && path === "/api/teams/import") {
      // Additive-only: a manifest is untrusted, so every member becomes a NEW bot and none can name an existing bot or room.
      const importMode = url.searchParams.get("mode") ?? "add";
      if (importMode === "replace") {
        return json(res, 400, { error: "Replacing your team is no longer supported. Reopen Import in the updated app to add bots alongside your existing conversations." });
      }
      if (importMode !== "add" && importMode !== "project") {
        return json(res, 400, { error: "Team import mode must be add or project" });
      }
      // No format can point at an existing room or choose a folder: workspace access comes only from this parameter.
      let projectCwd: string | null = null;
      if (importMode === "project") {
        const requested = url.searchParams.get("cwd");
        if (requested !== null && !mayRunCommands(auth)) return json(res, 403, permissionRefusal("bots.trust"));
        if (requested !== null) {
          const validated = validateBotCwd(requested);
          if (!validated.ok) return json(res, 400, refusalBody(validated));
          projectCwd = validated.cwd;
        }
      }
      // The admin's choice, never the file's.
      const rawVisibility = url.searchParams.get("visibility");
      let importVisibility: BotVisibility | undefined;
      if (rawVisibility !== null) {
        let value: unknown = rawVisibility;
        if (rawVisibility.trim().startsWith("{")) {
          try {
            value = JSON.parse(rawVisibility);
          } catch {
          }
        }
        const parsed = parseVisibility(value, serverEntries(null, serverPeople));
        if (!parsed.ok) return json(res, 400, { error: parsed.error });
        // As in bots-create.ts: a list that leaves out whoever imports the bots would hide them from them.
        importVisibility = visibilityFromAccess(accessFromVisibility(parsed.visibility), teamCreator(auth).createdBy ?? null);
      }
      const body = await readBody(req, MAX_TEAM_BACKUP_BYTES);
      // The folder was judged before the body; asked again of who the sender is now.
      if (projectCwd !== null && !mayRunCommands(requireSender(req, auth))) return json(res, 403, permissionRefusal("bots.trust"));
      const preview = url.searchParams.has("preview");
      if (preview && body?.format !== "dmzbot.backup" && !isBotPackage(body)) return json(res, 400, userError("serverError.bot.previewNotBackup"));
      if (body?.format === "dmzbot.backup") {
        if (importMode !== "add") return json(res, 400, { error: "Import backups alongside your existing bots; project mode is only for templates" });
        try {
          if (preview) return json(res, 200, { preview: true, ...previewTeamBackup(store, body, restoring(auth), teamCreator(auth)) });
          const selection = await defaultSelection();
          // Security: what the person may connect is asked of who they are now, with nothing to wait for until it is saved.
          const imported = importTeamBackup(store, routines!, body, selection, { restoring: restoring(requireSender(req, auth)), beside: limitsBeside(true), visibility: importVisibility, ...teamCreator(auth), author: editorOf(auth), awaiting: awaitingAuthors, structure: structure?.(auth) });
          // A restore writes transcripts without store events: these frames carry the restored pages to other clients.
          const bots = imported.bots.map((bot) => publicBot(bot));
          const groups = imported.groups.map((group) => groupWithThread(group));
          for (const bot of bots) broadcast({ kind: "bot", bot });
          for (const group of groups) broadcast({ kind: "group", group });
          const shown = routineShown?.(auth);
          // Read again: `importTeamBackup` checked the file, and the records came back in its order.
          const file = parseTeamBackup(body), ways = automations?.();
          const keys = (entries: readonly { key: string }[], made: readonly { id: string }[]) => new Map(entries.map((entry, i) => [entry.key, made[i]!.id]));
          const restored = ways && (file.webhooks || file.appEvents) ? await restoreAutomations(ways, file, keys(file.bots, imported.bots), keys(file.groups, imported.groups), editorOf(auth)) : undefined;
          for (const { kind, items } of restored?.held ?? []) awaitingAuthors?.(items, kind);
          const warnings = [...imported.warnings, ...(restored ? [TEAM_BACKUP_WAYS_IN, ...(restored.refused ? [`${restored.refused} webhook(s) or app event(s) in this file could not be restored.`] : [])] : [])];
          return json(res, 201, { ...imported, bots, groups, warnings, ...(restored ? { webhooks: restored.restored } : {}), routines: imported.routines.map((routine) => (!shown || shown(routine) ? routine : automationSummary(routine))) });
        } catch (error) {
          // One that says its own status (the person may no longer do this, what is missing cannot be kept) is answered as it is.
          if (error instanceof Error && "status" in error) throw error;
          return json(res, 400, { error: error instanceof Error ? error.message : "Backup could not be imported" });
        }
      }
      // Read as a FILE: it cannot claim a publisher, its skills and routines arrive off; only the org library imports with trust "org".
      let packageDocument: PackageDocument | null = null;
      let manifest: ReturnType<typeof parseTeamManifest> | null = null;
      try {
        if (isBotPackage(body)) packageDocument = parsePackageDocument(body, { trust: "file" });
        else manifest = parseTeamManifest(body);
      } catch (error) {
        return json(res, 400, { error: error instanceof Error ? error.message : "Invalid bot package" });
      }
      // What the package asks to have connected: shown first, and the yes repeats it in the address, never in the file.
      const needs = packageDocument ? needsOf(packageDocument) : [];
      if (preview && packageDocument) return json(res, 200, { preview: true, needs, apps: packageDocument.package.requirements.apps });
      let agreed: ReturnType<typeof confirmedOf>["needs"];
      try {
        const said = url.searchParams.get("needs");
        agreed = said === null ? undefined : confirmedOf({ needs: JSON.parse(said) }).needs;
        checkNeeds(agreed, needs);
      } catch (error) {
        if (!(error instanceof ShareError) && !(error instanceof SyntaxError)) throw error;
        return json(res, error instanceof ShareError ? error.status : 400, { error: error.message });
      }
      const deps = { ...packageImportDeps(await defaultSelection()), ...teamCreator(auth), author: editorOf(auth), connect: restoring(requireSender(req, auth)) };
      const options = {
        ...(agreed ? { agreed: true } : {}),
        mode: importMode as "add" | "project",
        cwd: projectCwd,
        room: url.searchParams.get("room") ?? undefined,
        ...(importVisibility ? { visibility: importVisibility } : {}),
      };
      let imported: PackageImportResult;
      try {
        const result = packageDocument
          ? importPackageDocument(packageDocument, { ...options, trust: "file" }, deps)
          : importTeamManifest(manifest!, options, deps);
        if (result.alreadyAdded) return json(res, 200, result);
        imported = result;
      } catch (error) {
        if (error instanceof PackageImportError) return json(res, error.status, { error: error.message, code: error.code });
        throw error;
      }
      return json(res, 201, {
        name: imported.name,
        bots: imported.bots.map((bot) => publicBot(store.bot(bot.id) ?? bot)),
        group: imported.group,
        groups: imported.groups.map((created) => ({ ...created, messages: [] })),
        routines: imported.routines,
        offeredSkills: imported.offeredSkills,
        connections: imported.connections,
        skipped: imported.skipped,
        notes: imported.notes,
        presets: imported.presets ?? [],
        ...(imported.networkClosed ? { networkClosed: imported.networkClosed } : {}),
      });
    }
    return PASS;
  };
}
