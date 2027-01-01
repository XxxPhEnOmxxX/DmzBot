// The client of the Studio's operations (2026-12-27-86): asked for a preview, applied with its mark, and undone.
import type { IdleHours } from "../../../shared/idle-hours";
import type { Mandate } from "../../../shared/mandate";
import type { OrgOperation } from "../../../shared/org";
import type { ChosenTemplate, GroupMark, GroupMode, LinkTarget, MessengerPermission, PersonalPolicy, Place, StartRule } from "../../../shared/messengers";
import { parseNodeId, STUDIO_ROOT, type StudioApplied, type StudioItem, type StudioPreview } from "../../../shared/studio";
import { t } from "@/lib/i18n";
import { api, ApiError } from "@/state/api";
import type { Drop } from "./drag";
import type { LinkOperation } from "./link-drag";

const GIVE_UP_MS = 30_000;

export type StudioOperation =
  | { op: "arrange"; node: string; parent: string; after: string | null; side?: "left" | "right" }
  | { op: "move_bot"; bot: string; group: string; /** Opens it to the groups under that one too. */ subgroups?: boolean }
  | { op: "change_group"; group: string; parent: string }
  | { op: "release_resource"; family: "mcp" | "app"; name: string; node: string }
  | { op: "activate_unit"; group: string }
  | ConnectionOperation
  | LinkOperation
  | ChannelOperation
  | TriggerOperation
  | ItemOperation
  | WorkOperation;
/** What a bot's connections are changed by; `opens` switches the item on in the bot as well (server/studio/connection-operations.ts). */
export type ConnectionOperation = { bot: string; items: string[] } & ({ op: "connect_bot"; opens?: true } | { op: "disconnect_bot" });
/** Who a group turns to and how it gives out demands (2026-12-27-81). */
export type WorkOperation = Extract<OrgOperation, { op: "set_group_work" }>;
type OfChannel = { channel: string; revision: number };
/** What is changed on the channels people talk to bots through (server/messengers/operations.ts). */
export type ChannelOperation =
  | (OfChannel & ({ op: "change_channel"; name: string } | { op: "remove_channel" } | { op: "link_bot"; to: { bot: string } }))
  | (OfChannel & { link: string } & ({ op: "change_link"; permissions?: MessengerPermission[]; strangers?: boolean; mandate?: Mandate; start?: StartRule; idleHours?: IdleHours | null } | { op: "unlink_bot"; heir?: string } | { op: "resume_link_starts" }))
  | { op: "add_channel"; kind: string; name: string; place: Place; bot?: LinkTarget }
  | { op: "set_channel_policy"; policy: PersonalPolicy; was: PersonalPolicy }
  | (OfChannel & { op: "set_channel_templates"; templates: ChosenTemplate[] })
  | { op: "release_starts" }
  | { op: "add_contact"; channel: string; name: string; phone: string }
  | TriggerOperation
  | EventChannelOperation
  | GroupOperation;
/** What is decided on the groups of a channel (server/messengers/group-operations.ts). */
export type GroupOperation =
  | ({ group: string; revision: number } & (
    | { op: "activate_messenger_group"; mode: GroupMode; bots: string[]; tools: GroupTools; batch?: GroupBatch }
    | { op: "change_messenger_group"; mode?: GroupMode; bots?: string[]; tools?: GroupTools; batch?: GroupBatch }
    | { op: "stop_messenger_group" | "refuse_messenger_group" | "take_out_messenger_group" | "resume_messenger_initiative" | "resend_messenger_presentation" | "forget_messenger_group" }))
  | { op: "add_messenger_group"; channel: string; found: string };
type GroupTools = { bot: string; connection: string; mark: GroupMark }[];
type GroupBatch = { size: number; minutes: number };
/** How a channel of another system is linked and turned (server/event-channels/studio-operations.ts). */
export type EventChannelOperation = { channel: string; revision: number } & (
  | { op: "link_event_channel"; slot: string; to: { bot: string } | { unit: string }; mode: "replace" | "share" }
  | { op: "unlink_event_channel"; slot: string; from: { bot: string } | { unit: string } }
  | { op: "turn_event_channel"; to: "on" | "paused" });
/** What a channel's link and Automations do to a trigger of a channel; `revision`: the one the person saw. */
export type TriggerOperation = { trigger: string; revision: number } & ({ op: "turn_trigger"; on: boolean } | { op: "take_trigger" } | { op: "remove_trigger" });
/** What the switch of an item does: on a bot it leaves the item out or takes it back; on a unit or the company it takes away what was released. */
export type ItemOperation =
  | { op: "set_bot_servers"; bot: string; server: string; blocked: boolean }
  | { op: "set_bot_app"; bot: string; app: string; blocked: boolean }
  | { op: "set_bot_skill"; bot: string; skill: string; blocked: boolean }
  | { op: "withdraw_resource"; family: "mcp" | "app"; name: string; node: string };

/** `message` is the server's own; `preview` comes when there is something new to say yes to. */
export type ChangeAnswer<T> = { ok: true; data: T } | { ok: false; message: string; preview?: StudioPreview };

/** What moves a bot out of every group. */
export const NONE = "none";
/** What moves a unit out of every other. */
const TOP = "top";

export function operationOf(node: string, drop: Drop): StudioOperation {
  if (drop.kind === "arrange") return { op: "arrange", node, parent: drop.parent, after: drop.after, ...(drop.side && { side: drop.side }) };
  if (drop.release) return { op: "release_resource", ...drop.release, node: drop.unit ?? STUDIO_ROOT };
  const { kind, id } = parseNodeId(node)!;
  if (kind === "unit") return { op: "change_group", group: id, parent: drop.unit === null ? TOP : parseNodeId(drop.unit)!.id };
  return { op: "move_bot", bot: id, group: drop.unit === null ? NONE : parseNodeId(drop.unit)!.id };
}

const SWITCHES = ["set_bot_servers", "set_bot_app", "set_bot_skill", "withdraw_resource"] as const;
/** What the server says of an item's switch; none for one that has no switch. */
export const switchOf = ({ can }: Pick<StudioItem, "can">) => SWITCHES.flatMap((op) => can.filter((one) => one.op === op))[0];

export function blockOf(item: StudioItem, blocked: boolean): ItemOperation | null {
  const { holder, family, name } = item, bot = parseNodeId(holder)?.id ?? "";
  switch (switchOf(item)?.op) {
    case "set_bot_servers": return { op: "set_bot_servers", bot, server: name, blocked };
    case "set_bot_app": return { op: "set_bot_app", bot, app: name, blocked };
    case "set_bot_skill": return { op: "set_bot_skill", bot, skill: name, blocked };
    // Releasing it again is asked with who it is for, not with a switch.
    case "withdraw_resource": return blocked && (family === "mcp" || family === "app") ? { op: "withdraw_resource", family, name, node: holder } : null;
    default: return null;
  }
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
/** By the receipt in the conversation, which is then shown as undone. */
export const undoReceipt = (threadId: string, requestId: string) => send<object>(`/api/threads/${encodeURIComponent(threadId)}/undo`, { requestId });
/** `notice` is what it could not put back, in the person's language. */
export const previewUndo = (change: string) => send<StudioPreview>(`/api/studio/changes/${encodeURIComponent(change)}/preview`, {});
export const undoChange = (change: string, mark?: string) => send<{ notice?: string }>(`/api/studio/changes/${encodeURIComponent(change)}/undo`, mark === undefined ? {} : { mark });
