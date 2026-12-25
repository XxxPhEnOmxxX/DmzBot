// Every error is `{ error: DataError }`.
// `export` answers the file itself: it is written in a temporary folder that goes with the response, and no server path
// reaches the browser.
// `GET /api/groups/:id/data` names a room's bots that have data there, and opens nothing.
// Security: a person reaches a bot's data only through a conversation of that bot they can see, named in `?thread=`; its
// layer (layer.ts) is what answers, and nothing is opened before that check.
import { createReadStream } from "node:fs";
import { mkdtemp, realpath, rm, stat } from "node:fs/promises";
import type { ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { basename, join, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import { z } from "zod";

import { DATA_LIMITS, type DataError, type DataErrorCode, type DataExportFormat, type RoomDataResponse } from "../../shared/data-surface.ts";
import { PASS, type RouteContext, type RouteHandler } from "../routes/table.ts";
import type { DataLayer } from "./layer.ts";
import type { DataSheetRegistry } from "./sheet.ts";
import { cancelCardRun, exportData, renderCard, resultRelation, showCard, toDataError, type DataContext, type ExportInput } from "./tools.ts";
import { DataFailure, type ChartCompiler, type ChartRenderer, type DataEngine, type VegaLiteValidator } from "./types.ts";

export interface DataRouteDeps {
  bot(id: string): { id: string } | null | undefined;
  engine: Pick<DataEngine, "unavailable" | "forBot">;
  sheets: Pick<DataSheetRegistry, "for">;
  /** The layer of a conversation the caller may see and the bot is in; null for every other, whatever the reason. */
  conversation(auth: RouteContext["auth"], botId: string, threadId: string): DataLayer | null;
  /** A room the caller may see; null for every other, whatever the reason. */
  room(auth: RouteContext["auth"], groupId: string): { threadId: string; memberIds: readonly string[] } | null;
  /** Whether a layer has used Data, asked without opening anything. */
  hasData(layerId: string): boolean;
  compileChart: ChartCompiler;
  validateVegaLite: VegaLiteValidator;
  renderer: ChartRenderer;
}

const ROUTE = /^\/api\/bots\/([\w-]+)\/data(?:\/(.+))?$/;
const ROOM_ROUTE = /^\/api\/groups\/([\w-]+)\/data$/;
const CARD_ID = /^c_\d+$/;
const TABLE_NAME_UNREADABLE = "That table name is not valid percent-encoding.";
/** A path segment's own value, or null when it is not valid percent-encoding: url.pathname keeps the escapes. */
function tableNameFrom(segment: string): string | null {
  try { return decodeURIComponent(segment); } catch { return null; }
}
const identifier = z.string().min(1).max(300);
const cardId = z.string().regex(CARD_ID);
const EXPORT_TYPES: Record<DataExportFormat, string> = {
  csv: "text/csv; charset=utf-8",
  parquet: "application/vnd.apache.parquet",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  png: "image/png",
  svg: "image/svg+xml; charset=utf-8",
};
const chartSpec = z.object({
  type: z.enum(["bar", "line", "area", "scatter", "histogram", "pie", "heatmap"]),
  x: z.string().max(200),
  y: z.string().max(200).optional(),
  color: z.string().max(200).optional(),
  agg: z.enum(["count", "sum", "avg", "min", "max", "median"]).optional(),
  sort: z.enum(["x", "-x", "y", "-y"]).optional(),
  limit: z.number().int().min(1).max(1000).optional(),
  stack: z.boolean().optional(),
  timeUnit: z.enum(["hour", "day", "week", "month", "quarter", "year"]).optional(),
  bins: z.number().int().min(2).max(500).optional(),
  size: z.string().max(200).optional(),
}).strict();
const pageBody = z.object({
  table: identifier.optional(),
  cardId: cardId.optional(),
  offset: z.number().int().min(0),
  limit: z.number().int().min(1).max(DATA_LIMITS.pageSize),
  sort: z.object({ column: z.string().max(300), direction: z.enum(["asc", "desc"]) }).strict().optional(),
  filter: z.string().max(200).optional(),
  filterColumn: identifier.optional(),
}).strict();
const runBody = z.object({
  sql: z.string().max(100_000),
  cardId: cardId.optional(),
  title: z.string().max(200).optional(),
  chart: chartSpec.optional(),
  vegaLite: z.record(z.string(), z.unknown()).optional(),
  live: z.boolean().optional(),
}).strict();
const cancelBody = z.object({ cardId }).strict();
const cardPatch = z.object({ title: z.string().min(1).max(200).optional(), pinned: z.boolean().optional() }).strict();
const exportBody = z.object({
  cardId: cardId.optional(),
  table: identifier.optional(),
  format: z.enum(["csv", "parquet", "xlsx", "png", "svg"]),
}).strict();

export function dataErrorStatus(code: DataErrorCode): number {
  switch (code) {
    case "invalid_input": return 400;
    case "card_not_found": case "table_not_found": case "source_not_found": return 404;
    case "write_refused": case "cancelled": return 409;
    case "engine_unavailable": case "engine_busy": case "timeout": return 503;
    default: return 422;
  }
}

export function createDataRoutes(deps: DataRouteDeps): RouteHandler {
  /** A busy server's refusal carries its sentence's key: the person reads it in their language. */
  const replyError = (ctx: RouteContext, error: DataError) => ctx.json(ctx.res, dataErrorStatus(error.code), { error, ...(error.code === "engine_busy" ? { errorKey: "serverError.data.busy" } : {}) });
  const invalid = (message: string): DataError => ({ code: "invalid_input", message });

  /** Undefined means a 400 was already sent. */
  async function body<T>(ctx: RouteContext, schema: z.ZodType<T>): Promise<T | undefined> {
    let raw: unknown;
    try {
      raw = await ctx.readBody(ctx.req, 256_000);
    } catch (error) {
      replyError(ctx, invalid((error as Error).message || "The request body is not JSON."));
      return undefined;
    }
    const parsed = schema.safeParse(raw);
    if (!parsed.success) {
      replyError(ctx, invalid(parsed.error.issues.map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`).join("; ")));
      return undefined;
    }
    return parsed.data;
  }

  async function download(ctx: RouteContext, context: DataContext, input: ExportInput, signal: AbortSignal): Promise<void> {
    const folder = await mkdtemp(join(tmpdir(), "dmz-data-export-"));
    // The export resolves links, so an error may name the folder either way.
    const paths = [await realpath(folder), folder];
    const hide = (text: string) => paths.reduce((out, path) => out.replaceAll(`${path}${sep}`, "").replaceAll(path, ""), text);
    try {
      const { path } = await exportData({ ...context, exportRoots: () => [folder] }, input);
      const { size } = await stat(path);
      // exportData names the file with tableNameFrom, so the header only ever carries [a-z0-9_] and the extension.
      ctx.res.writeHead(200, { "content-type": EXPORT_TYPES[input.format], "content-length": size, "content-disposition": `attachment; filename="${basename(path)}"` });
      await pipeline(createReadStream(path), ctx.res);
    } catch (error) {
      // A download cut short has no one left to answer.
      if (ctx.res.headersSent || ctx.res.destroyed) return;
      if (error instanceof DataFailure || signal.aborted) {
        const shown = toDataError(error, undefined, signal);
        return replyError(ctx, { ...shown, message: hide(shown.message), ...(shown.hint ? { hint: hide(shown.hint) } : {}) });
      }
      console.error("data export failed:", error);
      return replyError(ctx, { code: "sql_error", message: "The export could not be written." });
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  }

  /** Which of a room's bots have data there, for the members the caller reaches in it. */
  function roomData(ctx: RouteContext, groupId: string): void {
    ctx.res.setHeader("cache-control", "no-store");
    const room = deps.room(ctx.auth, groupId);
    // The visibility gate answers a room the person does not see this way; one that is not there answers the same.
    if (!room) return ctx.json(ctx.res, 404, { error: "no such channel" });
    const bots = room.memberIds.filter((id) => {
      const layer = deps.bot(id) ? deps.conversation(ctx.auth, id, room.threadId) : null;
      return layer !== null && deps.hasData(layer.id);
    });
    return ctx.json(ctx.res, 200, { bots } satisfies RoomDataResponse);
  }

  return async (ctx) => {
    const roomId = ctx.method === "GET" ? ROOM_ROUTE.exec(ctx.path)?.[1] : undefined;
    if (roomId) return roomData(ctx, roomId);
    const match = ROUTE.exec(ctx.path);
    if (!match) return PASS;
    const { res, method } = ctx;
    res.setHeader("cache-control", "no-store");
    const bot = deps.bot(match[1]!);
    if (!bot) return replyError(ctx, { code: "source_not_found", message: "no such bot" });
    const threadId = ctx.url.searchParams.get("thread");
    if (!threadId) return replyError(ctx, invalid("thread is required: the conversation whose data this is."));
    const layer = deps.conversation(ctx.auth, bot.id, threadId);
    if (!layer) return replyError(ctx, { code: "source_not_found", message: "no such conversation" });
    const unavailable = deps.engine.unavailable();
    if (unavailable !== null) return replyError(ctx, { code: "engine_unavailable", message: unavailable });
    const rest = match[2] ?? "";
    const [head, second, third] = rest.split("/");
    const abort = new AbortController();
    res.once("close", () => { if (!res.writableEnded) abort.abort(); });
    const database = await deps.engine.forBot(layer.id);
    const sheet = deps.sheets.for(bot.id, layer);
    const context: DataContext = {
      database, sheet, compileChart: deps.compileChart, validateVegaLite: deps.validateVegaLite, renderer: deps.renderer,
      // Only an export writes a file, and download() gives it its own folder.
      exportRoots: () => [], signal: abort.signal, connection: "panel", by: "person",
    };
    try {
      if (rest === "" && method === "GET") {
        return ctx.json(res, 200, { sheet: sheet.sheet(), tables: await database.listTables() });
      }
      if (rest === "page" && method === "POST") {
        const input = await body(ctx, pageBody);
        if (!input) return;
        if (Boolean(input.table) === Boolean(input.cardId)) return replyError(ctx, invalid("Give exactly one of table or cardId."));
        let target: string;
        if (input.cardId) {
          const card = sheet.card(input.cardId);
          if (!card) return replyError(ctx, { code: "card_not_found", message: `No card ${input.cardId} on the sheet.` });
          if (!card.result) return replyError(ctx, invalid(`${card.id} has no result to page${card.error ? `: ${card.error.message}` : "."}`));
          target = resultRelation(card.result);
        } else {
          target = await database.resolveTable(input.table!);
        }
        return ctx.json(res, 200, await database.page(target, { offset: input.offset, limit: input.limit, sort: input.sort, filter: input.filter, filterColumn: input.filterColumn, signal: abort.signal }));
      }
      if (rest === "run" && method === "POST") {
        const input = await body(ctx, runBody);
        if (!input) return;
        const existing = input.cardId ? sheet.card(input.cardId) : undefined;
        const chart = input.chart ?? (input.vegaLite ? undefined : existing?.chart);
        const vegaLite = input.vegaLite ?? (chart ? undefined : existing?.vegaLite);
        const result = await showCard(context, { id: input.cardId, title: input.title, sql: input.sql, kind: chart || vegaLite ? "chart" : "table", chart, vegaLite, live: input.live });
        return ctx.json(res, 200, { card: sheet.card(result.id), result });
      }
      if (rest === "cancel" && method === "POST") {
        const input = await body(ctx, cancelBody);
        if (!input) return;
        const card = sheet.card(input.cardId);
        if (!card) return replyError(ctx, { code: "card_not_found", message: `No card ${input.cardId} on the sheet.` });
        cancelCardRun(sheet, card.id);
        const cancelled = card.status === "running"
          ? sheet.updateCard(card.id, { status: "failed", error: { code: "cancelled", message: "Cancelled from the Data tab." } })
          : card;
        return ctx.json(res, 200, { card: cancelled });
      }
      if (head === "cards" && second && CARD_ID.test(second)) {
        const card = sheet.card(second);
        if (!card) return replyError(ctx, { code: "card_not_found", message: `No card ${second} on the sheet.` });
        if (!third && method === "PATCH") {
          const patch = await body(ctx, cardPatch);
          if (!patch) return;
          return ctx.json(res, 200, { card: sheet.updateCard(card.id, patch) });
        }
        if (!third && method === "DELETE") {
          cancelCardRun(sheet, card.id);
          await sheet.removeCard(card.id);
          return ctx.json(res, 200, { ok: true });
        }
        if (third === "image" && method === "GET") {
          const query = ctx.url.searchParams;
          const format = query.get("format") === "svg" ? "svg" : "png";
          const width = Number(query.get("width"));
          const scale = Number(query.get("scale"));
          const image = await renderCard(context, card, format, {
            theme: query.get("theme") === "dark" ? "dark" : "light",
            width: Number.isFinite(width) && width >= 100 && width <= 4000 ? Math.trunc(width) : undefined,
            scale: Number.isFinite(scale) && scale >= 1 && scale <= 4 ? scale : undefined,
          });
          return sendImage(res, format, image);
        }
      }
      if (head === "tables" && second && third === "stats" && method === "GET") {
        const name = tableNameFrom(second);
        if (name === null) return replyError(ctx, invalid(TABLE_NAME_UNREADABLE));
        const table = await database.resolveTable(name);
        return ctx.json(res, 200, await database.stats(table, { signal: abort.signal }));
      }
      if (head === "tables" && second && third === "histogram" && method === "GET") {
        const column = ctx.url.searchParams.get("column");
        if (!column) return replyError(ctx, invalid("column is required."));
        const bins = Number(ctx.url.searchParams.get("bins"));
        const name = tableNameFrom(second);
        if (name === null) return replyError(ctx, invalid(TABLE_NAME_UNREADABLE));
        const table = await database.resolveTable(name);
        return ctx.json(res, 200, await database.histogram(table, column, { bins: Number.isInteger(bins) && bins >= 2 && bins <= 200 ? bins : undefined, signal: abort.signal }));
      }
      if (rest === "export" && method === "POST") {
        const input = await body(ctx, exportBody);
        if (!input) return;
        return await download(ctx, context, { id: input.cardId, table: input.table, format: input.format }, abort.signal);
      }
      return replyError(ctx, { code: "invalid_input", message: `No ${method} ${ctx.path} route.` });
    } catch (error) {
      if (error instanceof DataFailure || abort.signal.aborted) return replyError(ctx, toDataError(error, undefined, abort.signal));
      throw error;
    }
  };
}

function sendImage(res: ServerResponse, format: "png" | "svg", image: string | Buffer): void {
  const bytes = typeof image === "string" ? Buffer.from(image, "utf8") : image;
  res.writeHead(200, { "content-type": format === "svg" ? "image/svg+xml; charset=utf-8" : "image/png", "content-length": bytes.length });
  res.end(bytes);
}
