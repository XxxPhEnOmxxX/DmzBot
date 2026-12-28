import { useEffect, useMemo, useState } from "react";

const SHOWN_MS = 10_000;

/** A notice goes away by itself after ten seconds, but not under the pointer, with the focus in it, or while `held`. The
 * props go on its element. */
export function useNoticeTime(held: boolean, onDone: () => void) {
  const [over, setOver] = useState(false), [inside, setInside] = useState(false), kept = over || inside || held;
  useEffect(() => {
    if (kept) return;
    const timer = setTimeout(onDone, SHOWN_MS);
    return () => clearTimeout(timer);
  }, [kept, onDone]);
  return useMemo(() => ({ onPointerEnter: () => setOver(true), onPointerLeave: () => setOver(false), onFocus: () => setInside(true), onBlur: () => setInside(false) }), []);
}
