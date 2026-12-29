// The structure of the organisation on this screen (2026-12-27-86): read when the Studio opens and again when the server
// says it may have changed. A reading that fails never takes away the one that is shown. The items of a bot come whole only
// while something of it is open (2026-12-27-85): the others say the names of what they have, in `has`.
import { useEffect, useMemo, useState } from "react";

import { studioViewSchema, type StudioView } from "../../../shared/studio";
import { listenLiveFrames } from "@/lib/live-events";
import { useActiveLocale } from "@/lib/use-active-locale";
import { api, ApiError } from "@/state/api";
import { inWords } from "./in-words";

const BURST_MS = 50, GIVE_UP_MS = 30_000;
/** Past this many the address would not fit, and everything comes. */
const MOST_OPEN = 200;

/** `stale`: the last reading failed and `view` is the one before; `failed`: there is none to show. */
export interface StudioReading { view: StudioView | null; status: "loading" | "ready" | "stale" | "failed" }

export interface Studio extends StudioReading {
  /** Reads now, in place of a reading still under way. */
  reload(): void;
  /** Keeps `view` as it is, during a gesture, until what it returns is called. */
  hold(): () => void;
}

const LOADING: StudioReading = { view: null, status: "loading" };
const NONE: ReadonlySet<string> = new Set();

const addressOf = (open: ReadonlySet<string>) => (open.size > MOST_OPEN ? "/api/studio" : `/api/studio?open=${[...open].sort().map((id) => encodeURIComponent(id).replaceAll("%3A", ":")).join(",")}`);

function studioReader(show: (reading: StudioReading) => void) {
  let shown = LOADING;
  /** The last good reading, which `shown` may not have yet because someone holds it. */
  let latest: StudioView | null = null;
  let current: AbortController | null = null;
  /** What is open, what the last good reading was asked with, and what the one under way is. */
  let open = NONE, came = NONE, asking = NONE;
  let started = false;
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
    const mine = current = new AbortController(), asked = asking = open;
    if (!latest) put("loading");
    let good = true;
    try {
      const answer = studioViewSchema.parse(await api(addressOf(asked), {
        background, signal: mine.signal, timeoutMs: GIVE_UP_MS, headers: latest ? { "if-none-match": `"${latest.version}"` } : {},
      }));
      if (current !== mine) return;
      latest = [latest, shown.view].find((held) => held?.version === answer.version) ?? answer;
    } catch (cause) {
      if (current !== mine) return;
      good = latest !== null && cause instanceof ApiError && cause.status === 304;
    }
    current = null;
    if (good) came = asked;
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
    open(next: ReadonlySet<string>) {
      open = next;
      const coming = current ? asking : came;
      if (started && [...next].some((id) => !coming.has(id))) void read(true);
    },
    start() {
      started = true;
      const stop = listenLiveFrames({ onFrame: (frame) => { if (frame.kind === "studio") changed(); }, onMissedFrames: changed });
      void read(false);
      return () => {
        stop();
        started = false;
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

/** `open`: the nodes whose items are in use; undefined until it is known, and until then nothing is read. */
export function useStudio(open: ReadonlySet<string> | undefined): Studio {
  const [reading, setReading] = useState(LOADING);
  const [reader] = useState(() => studioReader(setReading));
  const known = open !== undefined;
  useEffect(() => { if (open) reader.open(open); }, [reader, open]);
  useEffect(() => (known ? reader.start() : undefined), [reader, known]);
  const locale = useActiveLocale(), { view } = reading;
  // The words change with the language, and the reading does not.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const said = useMemo(() => view && inWords(view), [view, locale]);
  return { ...reading, view: said, reload: reader.reload, hold: reader.hold };
}
