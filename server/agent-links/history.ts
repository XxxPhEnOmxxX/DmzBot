// What a change of a link leaves in the history of the structure (2026-12-27-88): what it was, what takes it back and what
// it touched. By id, as every kept change: never a text, and nothing of what a link releases.
import type { AgentLink } from "../../shared/agent-link.ts";
import type { StoredOperation, Touched } from "../studio/changes.ts";

export const linkFactKey = (id: string): string => `link:${id}.terms`;

/** What an undo compares: the terms and how it stands, never what was released. */
export const linkTermsNow = (link: AgentLink | null): unknown =>
  link && { state: link.state, can: link.can, maxRounds: link.maxRounds, expiresAt: link.expiresAt, fromPaused: link.fromPausedBy !== null, toPaused: link.toPausedBy !== null };

export interface LinkChange { operations: StoredOperation[]; undo: StoredOperation[] | null; touched: Touched[] }

/** `before` is null for a link that was just made. */
export function linkChange(before: AgentLink | null, after: AgentLink): LinkChange {
  const paused = (link: AgentLink) => Number(link.fromPausedBy !== null) + Number(link.toPausedBy !== null);
  const made = before === null, ended = after.state === "ended";
  const op = made ? "create_link" : ended ? "end_link" : paused(after) > paused(before) ? "pause_link" : paused(after) < paused(before) ? "resume_link" : "change_link";
  const { id: link, from, to } = after;
  // A yes to a request is not taken back by this: ending the link is how it is.
  const granted = !made && before.grantedBy !== after.grantedBy && before.grantedBy === null;
  const undo: StoredOperation[] | null = made ? [{ op: "end_link", link }]
    : ended ? [{ op: "create_link", restore: { from: before.from, to: before.to, can: before.can, maxRounds: before.maxRounds, expiresAt: before.expiresAt } }]
      : op === "pause_link" ? [{ op: "resume_link", link }]
        : op === "resume_link" ? [{ op: "pause_link", link }]
          : granted ? null : [{ op: "change_link", link, terms: { can: before.can, maxRounds: before.maxRounds, expiresAt: before.expiresAt } }];
  return {
    operations: [{ op, link, from: { kind: from.kind, id: from.id }, to: { kind: to.kind, id: to.id } }],
    undo,
    touched: [{ key: linkFactKey(link), after: linkTermsNow(after) }],
  };
}
