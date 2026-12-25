// The apps a link may release for reading (ADR 0023, Q780/Q781) and what the turn that answers it may ask of them.
// Security invariant: a list of what passes, never of what is barred. Only the protocol and the listed reading tools of a
// released app go through; no write, no code, no connecting, no search, whatever a later catalog adds.
import type { Released } from "../../shared/agent-link.ts";
import { isReadOnlyAction } from "../../shared/connector-scopes.ts";
import type { ConnectorToolGrant } from "../../shared/wire.ts";
import { APP_TOOLS } from "../connector-app-tools.ts";
import { COMPOSIO_MULTI_EXECUTE_TOOL, connectorCallFromFrame } from "../connector-verdict.ts";

/** The apps with tools of their own under plain names (connector-app-tools.ts): the ones a confined turn can use. */
export const LINK_APPS = ["googlecalendar", "gmail"] as const;
export type LinkApp = (typeof LINK_APPS)[number];

const sourceOf = (app: LinkApp): string => `app:${app}`;
/** The granting person's memory with that agent, read only: released like an app, and needing no connection. */
export const MEMORY_SOURCE = "memory";
export const LINK_USES = [...LINK_APPS, MEMORY_SOURCE] as const;
export type LinkUse = (typeof LINK_USES)[number];
export const sourcesOf = (uses: readonly LinkUse[]): string[] => LINK_USES.filter((use) => uses.includes(use))
  .map((use) => (use === MEMORY_SOURCE ? use : sourceOf(use)));
export const memoryReleased = (released: Released): boolean => released.sources?.includes(MEMORY_SOURCE) === true;
export const appsReleased = (released: Released): LinkApp[] => LINK_APPS.filter((app) => released.sources?.includes(sourceOf(app)));
export const usesReleased = (released: Released): LinkUse[] => [...appsReleased(released), ...(memoryReleased(released) ? [MEMORY_SOURCE as LinkUse] : [])];

/** What a link's turn that releases apps mounts: the engine's hooks and the granting person's own apps bridge. */
export const LINK_APP_TOOLS: ReadonlySet<string> = new Set(["hooks", "composioOwn"]);

/** The reading tools of one app. */
const reads = (app: LinkApp): string[] => APP_TOOLS
  .filter((tool) => tool.name.startsWith(`${app}.`) && isReadOnlyAction(tool.slug, app)).map((tool) => tool.slug);

/** The bot's connected-app grants inside a link's turn: the reads of the released apps that the bot may use anyway. */
export function grantsFor(own: Record<string, ConnectorToolGrant> | undefined, apps: readonly LinkApp[]): Record<string, ConnectorToolGrant> {
  return Object.fromEntries(apps.flatMap((app) => {
    const grant = own === undefined ? { tools: "*" as const } : Object.hasOwn(own, app) ? own[app] : undefined;
    const tools = grant ? reads(app).filter((slug) => grant.tools === "*" || grant.tools.includes(slug)) : [];
    return tools.length ? [[app, { tools }]] : [];
  }));
}

const PROTOCOL = new Set(["initialize", "notifications/initialized", "ping", "tools/list"]);
const REFUSED = "This work comes through a link: it may only read what the link releases, so this call was not performed. Do not try another way.";

/** Null when this frame may go to the apps; else what the turn is told. */
export function relayRefusal(frame: unknown, apps: readonly LinkApp[]): string | null {
  const method = frame && typeof frame === "object" && !Array.isArray(frame) ? (frame as { method?: unknown }).method : undefined;
  if (typeof method !== "string") return REFUSED;
  if (method !== "tools/call") return PROTOCOL.has(method) ? null : REFUSED;
  const call = connectorCallFromFrame(frame);
  // A meta tool other than the batch comes out as "passthrough": refused with the rest.
  if (call.kind !== "tools" || (call.invoked.startsWith("COMPOSIO_") && call.invoked !== COMPOSIO_MULTI_EXECUTE_TOOL)) return REFUSED;
  const allowed = new Set(apps.flatMap(reads));
  return call.names.every((slug) => allowed.has(slug)) ? null : REFUSED;
}
