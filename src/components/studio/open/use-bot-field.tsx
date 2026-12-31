import { useCallback, useRef, useState, type ReactNode } from "react";
import { nodeId } from "../../../../shared/studio";
import { t } from "@/lib/i18n";
import type { Drafts } from "@/lib/studio/config/drafts";
import { changeField, type FieldChange, type Undone } from "@/lib/studio/config/field-change";
import { api } from "@/state/api";
import type { BotUpdatePatch } from "@/state/bot-patch-queue";
import type { Bot } from "@/state/store";
import { FieldNotice } from "./FieldNotice";

/** What the bot's route takes: null takes the field back to its resting value. The folder has no way in the store, which shows
 * a change before the server took it. */
type Fields = BotUpdatePatch & Pick<Bot, "alwaysAllow" | "recordBrowserSteps" | "memoryEnabled">;
export type FieldPatch = { [Name in keyof Fields]?: Fields[Name] | null } & { cwd?: string | null };

interface Said { key: number; text: string; failed?: boolean; sending?: boolean; undo?: () => Promise<Undone> }
type Along = Pick<BotUpdatePatch, "keepThreadModels" | "threadId" | "applyToAllThreads"> & { keepPersonApps?: true };
export interface SaveField {
  /** The field on the screen: where `below` says what came of it. */
  at: string;
  /** That it was done, in the person's language. */
  said: string;
  /** What a field the bot does not have stands for, where null does not take it back. */
  absent?: FieldPatch;
  /** How the route is to take it, sent with the change and with its undo. Not a field of the bot. */
  along?: Along;
  /** The same for the undo, when it is not to reach as far as the change did. */
  undoAlong?: Along;
  /** What the change took with it that the field does not hold: put back after an undo. */
  putBack?: () => Promise<unknown>;
  /** The server is known to refuse this person the value from before. */
  final?: boolean;
  /** The draft it was typed in, by its draftField name: it goes once saved, unless more was typed meanwhile. */
  draft?: string;
}

/** Fields of one bot (its own id) that hold at once, by the bot's route or by one of their own (`write`), each with an undo for ten seconds or why it was
 * refused, on the field itself. */
export function useBotField(bot: string, drafts?: Drafts) {
  const [shown, setShown] = useState<ReadonlyMap<string, Said>>(new Map()), [sent, setSent] = useState<ReadonlySet<string>>(new Set());
  const busy = useRef(new Set<string>()), keys = useRef(0);
  const say = useCallback((at: string, said: Omit<Said, "key"> | null) => setShown((now) => {
    const next = new Map(now);
    if (said) next.set(at, { key: ++keys.current, ...said }); else next.delete(at);
    return next;
  }), []);
  /** One write at a time for each field, so that a second press is not a second change. */
  const once = useCallback(async <T,>(at: string, work: () => Promise<T>): Promise<T | undefined> => {
    if (busy.current.has(at)) return undefined;
    busy.current.add(at);
    setSent(new Set(busy.current));
    try { return await work(); } finally { busy.current.delete(at); setSent(new Set(busy.current)); }
  }, []);

  /** Whether it was saved. */
  const save = useCallback(async (patch: FieldPatch, { at, said, absent = {}, along, undoAlong = along, putBack, final = false, draft }: SaveField): Promise<boolean> => {
    const names = Object.keys(patch) as (keyof FieldPatch)[], node = nodeId("bot", bot);
    const typed = draft === undefined ? undefined : drafts?.get(node, draft)?.text;
    const of = (kept: object): FieldPatch => Object.fromEntries(names.map((name) => [name, (kept as FieldPatch)[name] ?? absent[name] ?? null]));
    let how = along;
    return await once(at, async () => {
      say(at, null);
      const changed = await changeField<FieldPatch>({
        field: `${bot}:${names.toSorted().join()}`, to: patch,
        read: async () => {
          const kept = (await api<{ bots: { id: string }[] }>("/api/bots?messages=0")).bots.find(({ id }) => id === bot);
          if (!kept) throw new Error(t("studio.field.gone"));
          return of(kept);
        },
        write: async (to) => of((await api<{ bot: object }>(`/api/bots/${encodeURIComponent(bot)}`, { method: "PATCH", body: JSON.stringify({ ...to, ...how }) })).bot),
      });
      if ("refused" in changed) { say(at, { text: changed.refused, failed: true }); return false; }
      if (draft !== undefined && typed !== undefined && drafts?.get(node, draft)?.text === typed) drafts.clear(node, draft);
      how = undoAlong;
      say(at, { text: said, ...(!final && { undo: async () => {
        const answer = await changed.undo();
        if (answer !== "undone" || !putBack) return answer;
        try { await putBack(); return answer; } catch (error) { return { failed: error instanceof Error ? error.message : String(error) }; }
      } }) });
      return true;
    }) ?? false;
  }, [bot, drafts, once, say]);

  /** The same for what has a route of its own. */
  const write = useCallback(async <T,>(change: FieldChange<T>, { at, said }: Pick<SaveField, "at" | "said">): Promise<boolean> => await once(at, async () => {
    say(at, null);
    const changed = await changeField(change);
    say(at, "refused" in changed ? { text: changed.refused, failed: true } : { text: said, undo: changed.undo });
    return !("refused" in changed);
  }) ?? false, [once, say]);

  const undo = useCallback((at: string, one: Said) => void once(at, async () => {
    setShown((now) => new Map(now).set(at, { ...one, sending: true }));
    const answer = await one.undo!();
    say(at, answer === "undone" ? { text: t("studio.undone") } : { text: answer === "changed-since" ? t("studio.field.since") : answer.failed, failed: true });
  }), [once, say]);

  const below = (at: string): ReactNode => {
    const one = shown.get(at);
    return one && <Below key={one.key} at={at} one={one} undo={undo} say={say} />;
  };
  /** Takes away what was said at a field, for something newer said in its place. */
  const clear = useCallback((at: string) => say(at, null), [say]);
  return { save, write, saving: (at: string) => sent.has(at), below, clear };
}

function Below({ at, one, undo, say }: { at: string; one: Said; undo: (at: string, one: Said) => void; say: (at: string, said: null) => void }) {
  const done = useCallback(() => say(at, null), [at, say]);
  return <FieldNotice text={one.text} failed={one.failed} sending={one.sending} onUndo={one.undo && (() => undo(at, one))} onDone={done} />;
}
