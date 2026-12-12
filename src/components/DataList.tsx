import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

export interface DataListRow {
  id: string;
  title: string;
  /** What to know at a glance, one line: role, place, last use. */
  meta?: string;
  /** A mark beside the title ("This device", a state). */
  badge?: ReactNode;
  actions?: ReactNode;
}

export interface DataListProps {
  /** Names the list for screen readers. */
  label: string;
  rows?: readonly DataListRow[];
  /** One line saying what goes here. */
  empty?: string;
  /** Rows are on their way: the space stays, so nothing jumps. */
  loading?: boolean;
  className?: string;
}

const PLACEHOLDERS = 3;

/** Rows of a title, a line of meta and actions. Narrow, each row stacks: the text, then its actions under it. */
export function DataList({ label, rows, empty, loading, className }: DataListProps) {
  if (!loading && rows?.length === 0 && empty) {
    return <p data-data-list-empty className={cn("py-3 text-[13px] text-ink-secondary", className)}>{empty}</p>;
  }
  return (
    <ul aria-label={label} aria-busy={loading ? true : undefined} className={cn("divide-y divide-hairline/40", className)}>
      {loading
        ? Array.from({ length: PLACEHOLDERS }, (_, index) => (
          <li key={index} data-data-list-placeholder aria-hidden="true" className="flex min-h-[56px] items-center py-2">
            <span className="h-3 w-1/3 rounded bg-inset" />
          </li>
        ))
        : (rows ?? []).map((row) => (
          <li key={row.id} className="flex min-h-[44px] flex-col gap-2 py-2.5 sm:flex-row sm:items-center sm:gap-4">
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-x-2 text-[14px] text-ink">
                <span data-data-list-title dir="auto" className="min-w-0 break-words">{row.title}</span>
                {row.badge}
              </p>
              {row.meta ? <p dir="auto" className="break-words text-[12px] text-ink-secondary">{row.meta}</p> : null}
            </div>
            {row.actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{row.actions}</div> : null}
          </li>
        ))}
    </ul>
  );
}
