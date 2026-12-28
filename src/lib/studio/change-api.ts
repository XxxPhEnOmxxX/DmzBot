// The client of the Studio's operations (2026-12-27-86): asked for a preview, applied with its mark, and undone.
import { parseNodeId, type StudioApplied, type StudioPreview } from "../../../shared/studio";
import { t } from "@/lib/i18n";
import { api, ApiError } from "@/state/api";
import type { Drop } from "./drag";

const GIVE_UP_MS = 30_000;

export type StudioOperation =
  | { op: "arrange"; node: string; parent: string; after: string | null; side?: "left" | "right" }
  | { op: "move_bot"; bot: string; group: string };

/** `message` is the server's own; `preview` comes when there is something new to say yes to. */
export type ChangeAnswer<T> = { ok: true; data: T } | { ok: false; message: string; preview?: StudioPreview };

/** What moves a bot out of every group. */
const NONE = "none";

export function operationOf(node: string, drop: Drop): StudioOperation {
  if (drop.kind === "arrange") return { op: "arrange", node, parent: drop.parent, after: drop.after, ...(drop.side && { side: drop.side }) };
  return { op: "move_bot", bot: parseNodeId(node)!.id, group: drop.unit === null ? NONE : parseNodeId(drop.unit)!.id };
}

async function send<T>(path: string, body: object): Promise<ChangeAnswer<T>> {
  try {
    return { ok: true, data: await api<T>(path, { method: "POST", body: JSON.stringify(body), timeoutMs: GIVE_UP_MS }) };
  } catch (cause) {
    if (!(cause instanceof ApiError)) return { ok: false, message: t("identity.error.unreachable") };
    const preview = cause.body?.preview as StudioPreview | undefined;
    return { ok: false, message: cause.message, ...(preview && { preview }) };
  }
}

export const previewChange = (operation: StudioOperation) => send<StudioPreview>("/api/studio/preview", { operations: [operation] });
export const applyChange = (operation: StudioOperation, mark?: string) => send<StudioApplied>("/api/studio/apply", { operations: [operation], ...(mark !== undefined && { mark }) });
/** `notice` is what it could not put back, in the person's language. */
export const undoChange = (change: string) => send<{ notice?: string }>(`/api/studio/changes/${encodeURIComponent(change)}/undo`, {});
