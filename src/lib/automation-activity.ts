// The follow-up of unattended work as the Automations screen reads it (ADR 0021, 6). There is no live frame for a wait, so
// it is read again when what runs changes and as each minute turns.
import { useCallback, useEffect, useState } from "react";

import { t } from "@/lib/i18n";
import { en, type LocaleKey } from "@/locales";
import { api } from "@/state/store";
import type { FollowUpEvent, FollowUpPending, FollowUpResult } from "../../shared/automation-follow-up";

export interface Waiting { waiting: number; mine: number }
export interface FollowUp {
  responsible: { name: string | null; you: boolean };
  events: FollowUpEvent[];
  pendings: FollowUpPending[];
  /** Seen only in summary: how many wait and were refused, and no list of either. */
  summary?: true;
  waiting?: number;
  refused?: number;
  /** The author's own results that no list of theirs shows. */
  runs?: FollowUpResult[];
}

/** How many waits each automation has, and how many of them are this person's. `changed` reads it again. */
export function useWaiting(changed: readonly unknown[]): Record<string, Waiting> {
  const [counts, setCounts] = useState<Record<string, Waiting>>({});
  useEffect(() => {
    let live = true;
    // Unread is "nothing waits": the screen works without it.
    api("/api/automations/activity").then((body) => { if (live && body?.automations) setCounts(body.automations as Record<string, Waiting>); }, () => undefined);
    return () => { live = false; };
  }, changed);
  return counts;
}

/** One automation's follow-up; null until read, and for who may not follow it (the server answers 404). */
export function useFollowUp(id: string, changed: readonly unknown[]): { followUp: FollowUp | null; reload(): void } {
  const [followUp, setFollowUp] = useState<FollowUp | null>(null);
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    let live = true;
    Promise.all([api(`/api/automations/${id}/mandate`), api(`/api/automations/${id}/activity`)]).then(([mandate, activity]) => {
      if (live && mandate?.responsible && activity?.pendings) setFollowUp({ ...activity, responsible: mandate.responsible });
    }, () => { if (live) setFollowUp(null); });
    return () => { live = false; };
  }, [id, asked, ...changed]);
  return { followUp, reload: useCallback(() => setAsked((n) => n + 1), []) };
}

/** A code the server wrote, in the person's words; undefined for one this screen does not know. */
export function codeText(prefix: string, code: string | undefined): string | undefined {
  if (!code) return undefined;
  const key = `${prefix}.${code}`;
  return key in en ? t(key as LocaleKey) : undefined;
}
