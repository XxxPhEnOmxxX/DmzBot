// What the Studio's history view reads: page by page, and again when the structure changes, as far as it was read.
import { useCallback, useEffect, useState } from "react";
import { listenLiveFrames } from "@/lib/live-events";
import { api } from "@/state/api";
import type { StudioHistory, StudioHistoryRow } from "../../../shared/studio-history";

function read(node: string | undefined, before: string | undefined): Promise<StudioHistory> {
  const asked = new URLSearchParams();
  if (node !== undefined) asked.set("node", node);
  if (before !== undefined) asked.set("before", before);
  return api<StudioHistory>(`/api/studio/changes${asked.size ? `?${asked}` : ""}`);
}

async function readPages(node: string | undefined, pages: number): Promise<StudioHistory> {
  const rows: StudioHistoryRow[] = [];
  let next: string | undefined;
  for (let page = 0; page < pages; page++) {
    const one = await read(node, next);
    rows.push(...one.rows);
    next = one.next;
    if (next === undefined) break;
  }
  return { rows, ...(next !== undefined && { next }) };
}

/** `rows` is null until the first answer for this node; the last answer stays while it is read again. */
export function useHistory(node: string | undefined) {
  const [held, setHeld] = useState<{ node: string | undefined; history: StudioHistory } | null>(null);
  const [failed, setFailed] = useState(false), [asked, setAsked] = useState({ pages: 1, tries: 0 });
  const reload = useCallback(() => setAsked((now) => ({ ...now, tries: now.tries + 1 })), []);
  const older = useCallback(() => setAsked((now) => ({ ...now, pages: now.pages + 1 })), []);
  useEffect(() => { setAsked((now) => (now.pages === 1 ? now : { ...now, pages: 1 })); }, [node]);
  useEffect(() => {
    let left = false;
    readPages(node, asked.pages).then((history) => { if (!left) { setHeld({ node, history }); setFailed(false); } }, () => { if (!left) setFailed(true); });
    return () => { left = true; };
  }, [node, asked]);
  useEffect(() => listenLiveFrames({ onFrame: (frame) => { if (frame.kind === "studio") reload(); }, onMissedFrames: reload }), [reload]);
  const history = held && held.node === node ? held.history : null;
  return { rows: history?.rows ?? null, more: history?.next !== undefined, failed, older, reload };
}
