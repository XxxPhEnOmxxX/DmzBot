import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { parseNodeId, type StudioPreview } from "../../../shared/studio";
import { t } from "@/lib/i18n";
import { listenLiveFrames } from "@/lib/live-events";
import { applyChange, operationOf, previewChange, undoChange, type ChannelOperation, type ConnectionOperation, type ItemOperation, type StudioOperation, type WorkOperation } from "@/lib/studio/change-api";
import type { Drop } from "@/lib/studio/drag";
import { withTerms, type LinkOperation, type LinkTerms } from "@/lib/studio/link-drag";
import type { LocaleKey } from "@/locales";

const REASONS: Readonly<Record<string, LocaleKey>> = {
  personal: "studio.why.personal", "manages-bot": "studio.why.managesBot", "manages-group": "studio.why.managesGroup", "bots.manage": "studio.why.everyBot", "apps-off": "studio.why.appsOff", "server.manage": "studio.why.server", "connectors.manage": "studio.why.connections",
  "inside-itself": "studio.why.insideItself", "tool-to-bot": "studio.why.toolToBot", "has-tool": "studio.why.hasTool",
};
/** Why something may not be done, from the code that came with it. */
export const reasonText = (code: string | undefined): string => t(code !== undefined && Object.hasOwn(REASONS, code) ? REASONS[code]! : "studio.why.other");

/** How long the reading's changes are gathered before what is shown is asked for again. */
const AGAIN_MS = 250;

/** A change that waits for a yes. */
export interface Asking {
  /** What it is about, by its id; and, of a move, the unit it would go to. */
  node: string;
  unit: string | null;
  /** Of an item: whether the bot gets it back, and not that it goes without it. */
  gives?: boolean;
  /** Whether it is a tool that is given to the unit, or to the whole company. */
  release?: true;
  /** Of a link being asked for: where it goes, and the terms it is asked with. */
  link?: { to: string; operation: LinkOperation };
  /** Of a unit being put together: what to say once it is activated. */
  activated?: string;
  /** Null while it is being asked for. */
  preview: StudioPreview | null;
  /** Why it has to be looked at again, or why it did not work. */
  error?: string;
  sending: boolean;
}
/** What was done, or why it was not. `change` is there while it can be undone. */
export interface Notice { key: number; text: string; /** What it is about, by its id. */ node?: string; change?: string; failed?: boolean; /** Something is left to do: read out at once, and there until it is closed. */ stays?: boolean; sending?: boolean }

export type StudioChanges = ReturnType<typeof useStudioChanges>;

/**
 * What the map changes in the organisation, one thing at a time: an order holds at once, a move is shown first and waits
 * for a yes. `hold` keeps the reading still from the question to its answer.
 */
export function useStudioChanges({ hold }: { hold: () => () => void }) {
  const [asking, setAsking] = useState<Asking | null>(null), [notice, setNotice] = useState<Notice | null>(null);
  const latest = useRef({ hold, asking, notice });
  latest.current = { hold, asking, notice };
  /** The question on the screen: an answer to one that was given up is dropped. */
  const question = useRef<{ operation: StudioOperation; release: () => void; /** The last time it was asked: an earlier answer no longer counts. */ asked?: object } | null>(null);
  const busy = useRef(false), keys = useRef(0);
  useEffect(() => () => { question.current?.release(); question.current = null; }, []);

  const say = useCallback((text: string, more: Omit<Notice, "key" | "text"> = {}) => setNotice({ key: ++keys.current, text, ...more }), []);
  const close = useCallback(() => {
    question.current?.release();
    question.current = null;
    setAsking(null);
  }, []);
  /** One write at a time, so that a second press is not a second change. */
  const once = useCallback(async (work: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    try { await work(); } finally { busy.current = false; }
  }, []);

  // Someone else changed what is shown: a question on the screen is asked again, so that the yes is to what holds now.
  useEffect(() => {
    let burst: ReturnType<typeof setTimeout> | undefined;
    const again = () => {
      burst = undefined;
      const mine = question.current;
      if (!mine || busy.current) return;
      const asked = mine.asked = {};
      void previewChange(mine.operation).then((answer) => {
        const shown = latest.current.asking;
        if (question.current !== mine || mine.asked !== asked || busy.current || !shown) return;
        if (!answer.ok && !shown.preview) { close(); say(answer.message, { node: shown.node, failed: true }); return; }
        // What was shown stays with the reason beside it: only the person gives the question up.
        if (!answer.ok) setAsking({ ...shown, error: answer.message });
        else if (answer.data.mark !== shown.preview?.mark) setAsking({ ...shown, preview: answer.data, error: shown.preview ? t("studio.move.changed") : undefined });
      });
    };
    const changed = () => { burst ??= setTimeout(again, AGAIN_MS); };
    const stop = listenLiveFrames({ onFrame: (frame) => { if (frame.kind === "studio") changed(); }, onMissedFrames: changed });
    return () => { stop(); clearTimeout(burst); };
  }, [close, say]);

  const ask = useCallback((operation: StudioOperation, about: Pick<Asking, "node" | "unit" | "gives" | "activated" | "release" | "link">) => {
    const asked = {}, mine: NonNullable<typeof question.current> = question.current = { operation, release: latest.current.hold(), asked };
    setAsking({ ...about, preview: null, sending: false });
    void previewChange(operation).then((answer) => {
      if (question.current !== mine || mine.asked !== asked) return;
      if (answer.ok) setAsking({ ...about, preview: answer.data, sending: false });
      else { close(); say(answer.message, { node: about.node, failed: true }); }
    });
  }, [close, say]);

  const drop = useCallback((node: string, to: Drop) => {
    if (busy.current) return;
    close();
    setNotice(null);
    if (to.kind === "move" && !to.allowed) { say(reasonText(to.reason), { node, failed: true }); return; }
    const operation = operationOf(node, to);
    if (to.kind === "arrange") {
      void once(async () => {
        const answer = await applyChange(operation);
        if (!answer.ok) say(answer.message, { node, failed: true });
        else if (answer.data.change !== null) say(t("studio.arranged"), { node, ...(answer.data.undoable && { change: answer.data.change }) });
      });
      return;
    }
    ask(operation, { node, unit: to.unit, ...(to.release && { release: true as const }) });
  }, [ask, close, once, say]);

  /** A move that is not a drop: shown first too. */
  const move = useCallback((operation: Extract<StudioOperation, { op: "move_bot" }>, about: Pick<Asking, "node" | "unit">) => {
    if (busy.current) return;
    close();
    setNotice(null);
    ask(operation, about);
  }, [ask, close]);

  /** A line pulled to where it may land: shown first, like a move. */
  const link = useCallback((node: string, to: string, operation: LinkOperation) => {
    if (busy.current) return;
    close();
    setNotice(null);
    ask(operation, { node, unit: null, link: { to, operation } });
  }, [ask, close]);

  /** Other terms are another question: what was shown no longer stands. */
  const revise = useCallback((terms: LinkTerms) => {
    const mine = question.current, shown = latest.current.asking;
    if (!mine || !shown?.link || busy.current) return;
    const operation = withTerms(shown.link.operation, terms), asked = mine.asked = {};
    mine.operation = operation;
    const next: Asking = { ...shown, link: { ...shown.link, operation }, preview: null, error: undefined };
    setAsking(next);
    void previewChange(operation).then((answer) => {
      if (question.current !== mine || mine.asked !== asked) return;
      setAsking(answer.ok ? { ...next, preview: answer.data } : { ...next, error: answer.message });
    });
  }, []);

  /** Puts a unit to work: shown first, with who starts and what it still lacks. */
  const activate = useCallback((node: string, name: string) => {
    if (busy.current) return;
    close();
    setNotice(null);
    ask({ op: "activate_unit", group: parseNodeId(node)!.id }, { node, unit: null, activated: t("studio.assembly.activated", { name }) });
  }, [ask, close]);

  /** The switch of an item, or what is changed on a channel. Leaving it out holds at once, unless the server asks for a yes; taking it back is shown first.
   * `text` says that it was left out. */
  const change = useCallback((operation: ItemOperation | ChannelOperation | WorkOperation | ConnectionOperation | Extract<StudioOperation, { op: "release_resource" }>, { node, text }: { node: string; text: string }) => {
    if (busy.current) return;
    close();
    setNotice(null);
    // What gives is shown first: a switch turned back on, and what connects or releases.
    // A contact already there changes nothing and asks no yes, so it is looked at first too; `text` says it was registered.
    if (("blocked" in operation && !operation.blocked) || operation.op === "connect_bot" || operation.op === "release_resource" || operation.op === "add_contact") { ask(operation, { node, unit: null, gives: true, ...(operation.op === "add_contact" && { activated: text }) }); return; }
    const mine = question.current = { operation, release: latest.current.hold() };
    void once(async () => {
      const answer = await applyChange(operation);
      if (question.current !== mine) return;
      if (!answer.ok && answer.preview) { setAsking({ node, unit: null, preview: answer.preview, sending: false }); return; }
      close();
      if (!answer.ok) say(answer.message, { node, failed: true });
      else say(text, { node, ...(answer.data.undoable && answer.data.change !== null && { change: answer.data.change }) });
    });
  }, [ask, close, once, say]);

  const apply = useCallback(() => {
    const mine = question.current, shown = latest.current.asking;
    if (!mine || !shown?.preview) return;
    const { preview } = shown;
    void once(async () => {
      setAsking({ ...shown, error: undefined, sending: true });
      const answer = await applyChange(mine.operation, preview.mark);
      if (question.current !== mine) return;
      if (!answer.ok) { setAsking({ ...shown, preview: answer.preview ?? preview, error: answer.message, sending: false }); return; }
      close();
      const { notice: told, undoable, change } = answer.data, back = undoable && change !== null && { change };
      // What the preview already said is in its lines; the rest was found only once it was done.
      if (told && !preview.lines.join("\n").includes(told)) say(told, { node: shown.node, stays: true, ...back });
      else say(shown.activated ?? preview.lines.join(" "), { node: shown.node, ...back });
    });
  }, [close, once, say]);

  /** Not while it is being applied: what was sent cannot be called back. */
  const cancel = useCallback(() => { if (!busy.current) close(); }, [close]);

  const undo = useCallback(() => {
    const shown = latest.current.notice;
    if (shown?.change === undefined) return;
    const { change, node } = shown;
    void once(async () => {
      setNotice({ ...shown, sending: true });
      const answer = await undoChange(change);
      if (!answer.ok) say(answer.message, { node, failed: true });
      else if (answer.data.notice) say(answer.data.notice, { node, stays: true });
      else say(t("studio.undone"), { node });
    });
  }, [once, say]);
  const dismiss = useCallback(() => setNotice(null), []);

  return useMemo(() => ({ asking, notice, drop, move, link, revise, activate, change, apply, cancel, undo, dismiss }), [asking, notice, drop, move, link, revise, activate, change, apply, cancel, undo, dismiss]);
}
