import { useEffect, useState } from "react";

/** Past which the rest comes with or without a frame: a tab in the background draws none. */
const LATEST_MS = 100;

/** False while what comes first is drawn and painted, then true for good. */
export function useSecondStep(): boolean {
  const [second, setSecond] = useState(false);
  useEffect(() => {
    let painted: ReturnType<typeof setTimeout> | undefined;
    const go = () => setSecond(true);
    // The frame's callback runs before its painting; the timer set in it, after.
    const frame = requestAnimationFrame(() => { painted = setTimeout(go); });
    const late = setTimeout(go, LATEST_MS);
    return () => { cancelAnimationFrame(frame); clearTimeout(painted); clearTimeout(late); };
  }, []);
  return second;
}
