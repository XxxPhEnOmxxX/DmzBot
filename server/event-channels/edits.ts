import type { FlowDocument, FlowProblem } from "../../shared/event-channel.ts";
import type { ChannelRevision } from "./diff.ts";

/** What `change` takes. An option set to null goes back to its default. */
export type ChannelEdit =
  | { add: { id: string; type: string; [option: string]: unknown } }
  | { set: string; options: Record<string, unknown> }
  | { remove: string }
  | { link: [from: string, to: string] }
  | { unlink: [from: string, to: string] }
  | { channel: { name?: string; perDay?: number | null; log?: boolean } }
  | { slot: string; to: { bots: string[] } | { team: string } | null };

export type Edited = { ok: true; flow: FlowDocument; slots: ChannelRevision["slots"]; log: boolean } | { ok: false; problems: FlowProblem[] };

export function applyEdits(_before: Pick<ChannelRevision, "flow" | "slots" | "log">, _edits: readonly unknown[]): Edited {
  throw new Error("not implemented");
}
