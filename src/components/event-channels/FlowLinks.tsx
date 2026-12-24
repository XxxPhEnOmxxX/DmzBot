import type { FlowLine } from "@/lib/flow-layout";
import { cn } from "@/lib/cn";

/** The lines of a board. They say nothing a step's ways out do not say in words. */
export function FlowLinks({ lines, lit, dimmed, drawing }: { lines: readonly FlowLine[]; lit: (line: FlowLine) => boolean; dimmed: boolean; drawing: string | null }) {
  const line = (path: string, key: string, on: boolean, link?: string) => (
    <path key={key} d={path} data-flow-line={link} data-lit={on ? "" : undefined} fill="none" strokeWidth={on ? 2.5 : 1.5} strokeLinecap="round"
      className={cn(on ? "stroke-accent" : "stroke-ink-tertiary", dimmed && !on && "opacity-40")} />
  );
  return (
    <svg aria-hidden="true" width="1" height="1" className="pointer-events-none absolute start-0 top-0 overflow-visible">
      {/* The lit ones last, over the others. */}
      {[...lines].sort((one, other) => Number(lit(one)) - Number(lit(other))).map((one) => line(one.path, one.link.join(" "), lit(one), one.link.join(" ")))}
      {drawing && <path d={drawing} fill="none" strokeWidth={2} strokeDasharray="4 5" strokeLinecap="round" className="stroke-accent" />}
    </svg>
  );
}
