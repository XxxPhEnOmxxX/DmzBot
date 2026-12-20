import { z } from "zod";
import type { JsonValue } from "../../shared/json";
import { computerInventoryRequest } from "./computer-requests";
import { serverFetch } from "./relay-server";

export interface LocalVmWorkspaceStatus {
  mode: "shared" | "per-bot" | "pool" | "unknown";
  maxInstances: number;
  container: "running" | "stopped" | "missing" | "unknown";
  network: "loopback" | "unsafe" | "unknown";
  security: "hardened" | "unsafe" | "unknown";
  persistence: "durable" | "unsafe" | "unknown";
  desktopReady: boolean;
  ready: boolean;
}

const localVmStatusPayloadSchema = z.object({
  mode: z.enum(["shared", "per-bot", "pool"]).optional(),
  max_instances: z.number().int().positive().optional(),
  container: z.enum(["running", "stopped", "missing"]).optional(),
  network: z.enum(["loopback", "unsafe", "unknown"]).optional(),
  security: z.enum(["hardened", "unsafe", "unknown"]).optional(),
  persistence: z.enum(["durable", "unsafe", "unknown"]).optional(),
  desktopReady: z.boolean().optional(),
  ready: z.boolean().optional(),
  viewer_url: z.string().min(1).optional(),
});

function parseLocalVmStatusPayload(raw: JsonValue) {
  const parsed = localVmStatusPayloadSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/** UI-safe facts only: the response's secret-bearing viewer_url and diagnostics never reach React state. */
export function sanitizeLocalVmWorkspaceStatus(raw: JsonValue): LocalVmWorkspaceStatus {
  const value = parseLocalVmStatusPayload(raw);
  const mode = value?.mode ?? "unknown";
  const container = value?.container ?? "unknown";
  const network = value?.network ?? "unknown";
  const security = value?.security ?? "unknown";
  const persistence = value?.persistence ?? "unknown";
  const maxInstances = value?.max_instances ?? 0;
  const desktopReady = value?.desktopReady === true;
  const ready = Boolean(
    value?.ready === true &&
      container === "running" &&
      network === "loopback" &&
      security === "hardened" &&
      persistence === "durable" &&
      desktopReady,
  );
  return { mode, maxInstances, container, network, security, persistence, desktopReady, ready };
}

/** Only for the immediate main-process handoff: never in component state, logs, errors, analytics or state events. */
export function readyLocalVmViewerUrl(raw: JsonValue): string | null {
  const value = parseLocalVmStatusPayload(raw);
  if (!value || !sanitizeLocalVmWorkspaceStatus(raw).ready) return null;
  return value.viewer_url ?? null;
}

/** Fetches the viewer address and hands it straight to a new tab. Opening is the only moment it exists here: no copy is
 * kept. */
export async function openLocalVmViewer(_title: string): Promise<void> {
  const response = await serverFetch(...computerInventoryRequest("status"));
  const url = response.ok ? readyLocalVmViewerUrl(await response.json().catch(() => null)) : null;
  if (!url) return;
  window.open(url, "_blank", "noopener,noreferrer");
}

/** A status answer without its viewer address, which carries the VM's VNC password in its fragment: safe for state. */
export function withoutViewerUrl<T>(raw: unknown): T {
  const { viewer_url: _viewerUrl, ...rest } = (raw ?? {}) as { viewer_url?: unknown };
  return rest as T;
}
