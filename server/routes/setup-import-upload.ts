// Settings → Import in server mode (2026-12-17-17): a person uploads a .zip of their AI apps' folders, sees what it
// holds, and brings it in. Skills go to bots the person owns; MCP servers are the company's, so they ask for
// connectors.manage (and bots.trust for one that runs a command) and arrive off, with no value of env or header.
// Stateless: the archive is sent again to apply, and no copy of it outlives the request.
import type { SetupImportResult, SetupUploadPreview } from "../../shared/setup-import.ts";
import { botOwner } from "../../shared/bot-owner.ts";
import { mayRunCommands, permissionRefusal } from "../identity/trust-fields.ts";
import type { McpConfig } from "../host/mcp-config.ts";
import { isRemoteMcpServer } from "../mcp-registry.ts";
import { personKey } from "../person-key.ts";
import { may } from "../request-auth.ts";
import { openUpload, UPLOAD_LIMITS, UploadRefused, type Upload, type UploadedTool } from "../setup-import-upload.ts";
import { installSkill, listSkills, readSkillFile, setSkillEnabled } from "../skills.ts";
import type { BotRecord, Store } from "../store.ts";
import { userError } from "../user-errors.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface SetupUploadRouteDeps {
  serverMode: boolean;
  store: Pick<Store, "bots">;
  cfg: { mcpServers?: Record<string, unknown> };
  mcp: Pick<McpConfig, "addMany">;
  sessions: { isLive(sessionId: string): boolean };
  mcpPolicyRefusal(name: string, server: object): string | undefined;
}

const PATHS = new Set(["/api/setup-import/preview", "/api/setup-import/apply"]);
const BODY_MAX = Math.ceil(UPLOAD_LIMITS.zipBytes / 3) * 4 + 64 * 1024;

const strings = (value: unknown): string[] | null =>
  Array.isArray(value) && value.length <= 1_000 && value.every((one) => typeof one === "string") ? [...new Set(value as string[])] : null;

/** Skills copied onto each chosen bot, on unless the scan flagged it (as Import on this computer does). */
function bringSkills(upload: Upload, names: readonly string[], bots: readonly BotRecord[]): NonNullable<SetupImportResult["skills"]> {
  const found = upload.skills();
  const result: NonNullable<SetupImportResult["skills"]> = { added: [], present: [], skipped: [], filesLeftOut: found.filesLeftOut, review: [] };
  for (const input of found.inputs.filter((one) => names.includes(one.name))) {
    const outcomes = bots.map((bot) => {
      if (listSkills(bot.id).some((skill) => skill.name === input.name)) {
        return readSkillFile(bot.id, input.name) === input.skillMd ? "present" : "conflict";
      }
      const installed = installSkill(bot.id, input.entry.label, [{ path: "SKILL.md", content: input.skillMd }, ...input.files]);
      if ("error" in installed) return "failed";
      if (input.entry.warnings.length) return "added";
      return "error" in setSkillEnabled(bot.id, input.name, true) ? "failed" : "added";
    });
    const reason = outcomes.includes("conflict") ? "conflict" : outcomes.includes("failed") ? "failed" : null;
    if (outcomes.includes("added")) {
      result.added.push(input.name);
      if (input.entry.warnings.length) result.review.push(input.name);
    } else if (!reason) result.present.push(input.name);
    if (reason) result.skipped.push({ name: input.name, reason });
  }
  return result;
}

export function createSetupUploadRoutes(deps: SetupUploadRouteDeps): RouteHandler {
  return async ({ req, res, path, method, auth, json, readBody }) => {
    if (!deps.serverMode || !PATHS.has(path) || method !== "POST" || auth.kind !== "session" || !auth.principal) return PASS;
    res.setHeader("Cache-Control", "no-store");
    if (!String(req.headers["content-type"] ?? "").toLowerCase().startsWith("application/json")) {
      return json(res, 415, { error: "content-type must be application/json" });
    }
    const body = await readBody(req, BODY_MAX) as { zip?: unknown; skills?: unknown; botIds?: unknown; tools?: unknown };
    if (!deps.sessions.isLive(auth.session.id)) return json(res, 401, userError("serverError.auth.sessionRevoked"));
    if (typeof body.zip !== "string") return json(res, 400, userError("serverError.setupImport.unreadable"));
    const me = personKey(auth.session);
    // Security: only the person's own bots, whatever they may manage.
    const own = deps.store.bots.filter((bot) => botOwner(bot) === me && !bot.hidden && !bot.movedTo);
    const admin = may(auth, "connectors.manage");
    let upload: Upload;
    try {
      upload = openUpload(Buffer.from(body.zip, "base64"), { mcpPolicyRefusal: deps.mcpPolicyRefusal });
    } catch (error) {
      if (error instanceof UploadRefused) return json(res, 400, userError(`serverError.setupImport.${error.reason}`));
      throw error;
    }
    try {
      // Without connectors.manage nothing is compared with the company's servers, which this person does not see.
      const tools = () => upload.tools(admin ? deps.cfg.mcpServers ?? {} : {});
      const blocked = (tool: UploadedTool) => (!admin ? "connectors" as const
        : !isRemoteMcpServer(tool.server) && !mayRunCommands(auth) ? "trust" as const : undefined);
      if (path.endsWith("/preview")) {
        const found = upload.skills();
        const preview: SetupUploadPreview = {
          skills: found.inputs.map(({ name, files, entry }) => ({ name, source: entry.source as SetupUploadPreview["skills"][number]["source"], warnings: entry.warnings, files: files.length })),
          secret: found.secret,
          filesLeftOut: found.filesLeftOut,
          tools: tools().map((tool) => ({
            name: tool.name, source: tool.source, status: tool.status, values: tool.values,
            kind: isRemoteMcpServer(tool.server) ? "remote" as const : "command" as const,
            ...(blocked(tool) ? { blocked: blocked(tool) } : {}),
          })),
          bots: own.map(({ id, name }) => ({ id, name })),
        };
        return json(res, 200, preview);
      }
      const names = strings(body.skills), botIds = strings(body.botIds), wanted = strings(body.tools);
      if (!names || !botIds || !wanted) return json(res, 400, { error: "skills, botIds and tools must be lists" });
      // Every refusal comes before the first write.
      const bots = botIds.map((id) => own.find((bot) => bot.id === id));
      if (bots.some((bot) => !bot)) return json(res, 403, userError("serverError.setupImport.notYourBot"));
      if (wanted.length && !admin) return json(res, 403, permissionRefusal("connectors.manage"));
      const chosen = wanted.length ? tools().filter((tool) => wanted.includes(tool.name) && tool.status === "new") : [];
      if (chosen.some((tool) => blocked(tool) === "trust")) return json(res, 403, permissionRefusal("bots.trust"));
      let added: SetupImportResult["tools"];
      if (chosen.length) {
        const saved = await deps.mcp.addMany(async () => ({ servers: Object.fromEntries(chosen.map((tool) => [tool.name, tool.server])) }));
        if (!("body" in saved)) return json(res, saved.status, { error: saved.error });
        added = { added: chosen.map((tool) => tool.name), present: [], skipped: [] };
      }
      const result: SetupImportResult = {
        ...(names.length && bots.length ? { skills: bringSkills(upload, names, bots as BotRecord[]) } : {}),
        ...(added ? { tools: added } : {}),
      };
      return json(res, 200, result);
    } finally {
      upload.close();
    }
  };
}
