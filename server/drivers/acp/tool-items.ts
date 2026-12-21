import { extractMcpImages, isOwnScreenToolName } from "../../mcp-tool-images.ts";
import { toolDetailPreview } from "../../tool-summary.ts";
import { loadsSkill } from "../../usage-trace/detail.ts";

export type AcpToolEndEvent = { type: "item.completed" } & (
  | { itemType: "tool"; itemId: string | undefined; ok: boolean; output?: string }
  | { itemType: "assistant_image"; data: string; fromTool: true }
  | { itemType: "assistant_image"; data: string; alt: string }
);

const ACP_KINDS = new Set(["read", "edit", "delete", "move", "search", "execute", "think", "fetch", "switch_mode"]);
const MCP_TITLE = /^mcp__[\w-]+__[\w.-]+$/;
/** A tool's own name: one lowercase token, so no sentence and no path. */
const TOOL_ID = /^[a-z][a-z0-9_-]{0,63}$/;

type AcpToolCall = { title?: unknown; kind?: unknown; rawInput?: unknown };

function runsCommandLine(call: AcpToolCall): boolean {
  if (typeof call.title === "string" && call.title.startsWith("mcp__")) return false;
  if (call.kind === "execute") return true;
  if (call.kind !== undefined && call.kind !== "other") return false;
  const input = call.rawInput as { command?: unknown; CommandLine?: unknown } | null | undefined;
  return !!(input?.command || input?.CommandLine);
}

/**
 * The name a call's span takes in the usage record: the tool's, never its free title, which carries command lines, paths
 * and queries. A title that is itself a tool's name stays, else the call's ACP kind, else "tool".
 */
export function acpToolName(call: AcpToolCall): string {
  const title = typeof call.title === "string" ? call.title : "";
  if (MCP_TITLE.test(title)) return title;
  if (runsCommandLine(call)) return "shell";
  if (TOOL_ID.test(title) || loadsSkill(title)) return title;
  // Grok Build titles an MCP call <server>.<tool> and names both in its input.
  const mcp = call.rawInput as { providerIdentifier?: unknown; toolName?: unknown } | null | undefined;
  if (typeof mcp?.providerIdentifier === "string" && typeof mcp.toolName === "string" && title === `${mcp.providerIdentifier}.${mcp.toolName}`
    && TOOL_ID.test(mcp.providerIdentifier) && TOOL_ID.test(mcp.toolName)) return title;
  return typeof call.kind === "string" && ACP_KINDS.has(call.kind) ? call.kind : "tool";
}

/**
 * The events that end a finished tool item: its completion, then any images its result carries. An item already in
 * `ended` gets none, and an item that ends here joins it: ACP v1 lets an update name a tool call that already finished.
 * DmzBot's own computer/browser calls (named by this update or listed in `own.ids` when they started) add no images.
 * `made` reads the images the engine's own media tool made (the bot's, not a tool result's), counted like any it makes.
 */
export function acpToolEndEvents(
  update: { status?: unknown; rawOutput?: unknown; content?: unknown; title?: unknown },
  itemId: string | undefined,
  ended: Set<string>,
  own: { ids: Set<string>; servers: ReadonlySet<string> },
  made?: (update: { rawOutput?: unknown; content?: unknown }) => string[],
): AcpToolEndEvent[] {
  if (itemId !== undefined) {
    if (ended.has(itemId)) return [];
    ended.add(itemId);
  }
  const ownScreen = (itemId !== undefined && own.ids.delete(itemId)) || isOwnScreenToolName(update.title, own.servers);
  const madeImages = update.status === "failed" ? [] : made?.(update) ?? [];
  return [
    { type: "item.completed", itemType: "tool", itemId, ok: update.status !== "failed", output: toolDetailPreview(update.rawOutput ?? update.content) },
    ...madeImages.length
      ? madeImages.map((data): AcpToolEndEvent => ({ type: "item.completed", itemType: "assistant_image", data, alt: "Generated image" }))
      : (ownScreen ? [] : extractMcpImages(update.content ?? update.rawOutput)).map((img): AcpToolEndEvent => ({ type: "item.completed", itemType: "assistant_image", data: img.data, fromTool: true })),
  ];
}
