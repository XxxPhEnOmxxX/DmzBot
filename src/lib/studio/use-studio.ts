// The structure of the organisation on this screen (2026-12-27-86): read when the Studio opens and again when the server
// says it may have changed. A reading that fails never takes away the one that is shown.
import { useEffect, useState } from "react";

import { studioViewSchema, type StudioView } from "../../../shared/studio";
import { listenLiveFrames } from "@/lib/live-events";
import { api, ApiError } from "@/state/api";

const BURST_MS = 50, GIVE_UP_MS = 30_000;

/** `stale`: the last reading failed and `view` is the one before; `failed`: there is none to show. */
export interface StudioReading { view: StudioView | null; status: "loading" | "ready" | "stale" | "failed" }

export interface Studio extends StudioReading {
  /** Reads now, in place of a reading still under way. */
  reload(): void;
  /** Keeps `view` as it is, during a gesture, until what it returns is called. */
  hold(): () => void;
}

const LOADING: StudioReading = { view: null, status: "loading" };

function studioReader(show: (reading: StudioReading) => void) {
  let shown = LOADING;
  /** The last good reading, which `shown` may not have yet because someone holds it. */
  let latest: StudioView | null = null;
  let current: AbortController | null = null;
  let again = false;
  let burst: ReturnType<typeof setTimeout> | undefined;
  const holders = new Set<object>();

  const put = (status: StudioReading["status"]) => {
    const view = holders.size && shown.view ? shown.view : latest;
    if (view === shown.view && status === shown.status) return;
    shown = { view, status };
    show(shown);
  };
  const forgetWaiting = () => { clearTimeout(burst); burst = undefined; again = false; };

  const read = async (background: boolean) => {
    forgetWaiting();
    current?.abort();
    const mine = current = new AbortController();
    if (!latest) put("loading");
    let good = true;
    try {
      const answer = studioViewSchema.parse(await api("/api/studio", {
        background, signal: mine.signal, timeoutMs: GIVE_UP_MS, headers: latest ? { "if-none-match": `"${latest.version}"` } : {},
      }));
      if (current !== mine) return;
      latest = [latest, shown.view].find((held) => held?.version === answer.version) ?? answer;
    } catch (cause) {
      if (current !== mine) return;
      good = latest !== null && cause instanceof ApiError && cause.status === 304;
    }
    current = null;
    put(good ? "ready" : latest ? "stale" : "failed");
    if (again) void read(true);
  };

  const changed = () => {
    burst ??= setTimeout(() => {
      burst = undefined;
      if (current) again = true;
      else void read(true);
    }, BURST_MS);
  };

  return {
    start() {
      const stop = listenLiveFrames({ onFrame: (frame) => { if (frame.kind === "studio") changed(); }, onMissedFrames: changed });
      void read(false);
      return () => {
        stop();
        forgetWaiting();
        current?.abort();
        current = null;
      };
    },
    reload() { void read(false); },
    hold() {
      const holder = {};
      holders.add(holder);
      return () => { if (holders.delete(holder)) put(shown.status); };
    },
  };
}

export function useStudio(): Studio {
  const [reading, setReading] = useState(LOADING);
  const [reader] = useState(() => studioReader(setReading));
  useEffect(() => reader.start(), [reader]);
  return { ...reading, reload: reader.reload, hold: reader.hold };
}
