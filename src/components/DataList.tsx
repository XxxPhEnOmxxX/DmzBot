import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";

import { cn } from "@/lib/cn";

export interface DataListRow {
  id: string;
  title: string;
  /** What to know at a glance, one line: role, place, last use. */
  meta?: string;
  /** A sentence of its own under the meta, such as why the row stopped. */
  note?: string;
  /** A mark beside the title ("This device", a state). */
  badge?: ReactNode;
  actions?: ReactNode;
  /** The actions go under the text at any width: for a row with too many to stand beside it. */
  stacked?: boolean;
  /** A round mark before the text, such as a person's initials. */
  leading?: ReactNode;
  /** Facts that line up across rows, after the text: at most two. */
  columns?: readonly ReactNode[];
  /** The whole row opens something. A row has this or `actions`, never both: a button holds no button. */
  onOpen?: () => void;
}

export interface DataListProps {
  /** Names the list for screen readers. */
  label: string;
  rows?: readonly DataListRow[];
  /** One line saying what goes here. */
  empty?: string;
  /** Rows are on their way: the space stays, so nothing jumps. */
  loading?: boolean;
  /** The list sits straight in a card: each row carries the side padding, so it lights up edge to edge. */
  flush?: boolean;
  className?: string;
}

const PLACEHOLDERS = 3;
const COLUMNS = ["sm:w-32", "sm:w-24 sm:text-end"];

/** What a row says. Spans only, so that the same markup fits inside a button. */
function RowText({ row }: { row: DataListRow }) {
  return (
    <>
      {row.leading !== undefined && (
        <span aria-hidden="true" className="flex size-7 shrink-0 items-center justify-center rounded-full bg-inset text-[11px] font-semibold text-ink-secondary">{row.leading}</span>
      )}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:items-center sm:gap-4">
        <span className="block min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 text-[14px] text-ink">
            <span data-data-list-title dir="auto" className="min-w-0 break-words">{row.title}</span>
            {row.badge}
          </span>
          {row.meta ? <span dir="auto" className="block break-words text-[12px] text-ink-secondary">{row.meta}</span> : null}
          {row.note ? <span data-data-list-note dir="auto" className="block break-words text-[12px] text-ink">{row.note}</span> : null}
        </span>
        {row.columns ? (
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 text-[12px] text-ink-secondary sm:shrink-0 sm:flex-nowrap sm:gap-x-4">
            {row.columns.map((column, index) => (
              <span key={index} dir="auto" className={cn("min-w-0 break-words", index > 0 && "before:me-2 before:content-['·'] sm:before:content-none", COLUMNS[index])}>{column}</span>
            ))}
          </span>
        ) : null}
      </span>
    </>
  );
}

/** Rows of a title, a line of meta and actions. Narrow, each row stacks: the text, then its actions under it. */
export function DataList({ label, rows, empty, loading, flush = false, className }: DataListProps) {
  const side = flush ? "px-4" : undefined;
  if (!loading && rows?.length === 0 && empty) {
    return <p data-data-list-empty className={cn("py-3 text-[13px] text-ink-secondary", side, className)}>{empty}</p>;
  }
  return (
    <ul aria-label={label} aria-busy={loading ? true : undefined} className={cn("divide-y divide-hairline/40", className)}>
      {loading
        ? Array.from({ length: PLACEHOLDERS }, (_, index) => (
          <li key={index} data-data-list-placeholder aria-hidden="true" className={cn("flex min-h-[56px] items-center py-2", side)}>
            <span className="h-3 w-1/3 rounded bg-inset" />
          </li>
        ))
        : (rows ?? []).map((row) => {
          if (row.onOpen) {
            return (
              <li key={row.id}>
                <button type="button" data-data-list-open onClick={row.onOpen}
                  className={cn("flex min-h-[52px] w-full cursor-pointer items-center gap-3 py-2.5 text-start transition-colors hover:bg-menu-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus motion-reduce:transition-none", side)}>
                  <RowText row={row} />
                  <ChevronRight size={14} aria-hidden="true" className="shrink-0 text-ink-tertiary rtl:-scale-x-100" />
                </button>
              </li>
            );
          }
          if (row.leading !== undefined || row.columns) {
            // It lines up with the rows that open: the chevron's room stays empty, and its actions go under the facts.
            return (
              <li key={row.id} className={cn("flex min-h-[52px] flex-col gap-2 py-2.5", side)}>
                <div className="flex items-center gap-3"><RowText row={row} /><span aria-hidden="true" className="w-3.5 shrink-0" /></div>
                {row.actions ? <div className="flex flex-wrap items-center gap-2 ps-10">{row.actions}</div> : null}
              </li>
            );
          }
          return (
            <li key={row.id} className={cn("flex min-h-[44px] flex-col gap-2 py-2.5", !row.stacked && "sm:flex-row sm:items-center sm:gap-4", side)}>
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-x-2 text-[14px] text-ink">
                  <span data-data-list-title dir="auto" className="min-w-0 break-words">{row.title}</span>
                  {row.badge}
                </p>
                {row.meta ? <p dir="auto" className="break-words text-[12px] text-ink-secondary">{row.meta}</p> : null}
                {row.note ? <p data-data-list-note dir="auto" className="break-words text-[12px] text-ink">{row.note}</p> : null}
              </div>
              {row.actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{row.actions}</div> : null}
            </li>
          );
        })}
    </ul>
  );
}
