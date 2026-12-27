import { useEffect, useId, useRef, useState, type ReactNode } from "react";

import { cn } from "@/lib/cn";
import { MENU_SHEET } from "../menu-recipe";

export interface Suggestion { key: string; name: string; detail?: string; face: ReactNode }

/** A field that finds someone to add: typed or clicked open, walked with the arrows, taken with Enter. */
export function SuggestField({ label, find, none, noMatch, disabled, onPick, listClassName }: {
  label: string;
  find: (query: string) => Suggestion[];
  /** What the open list says when there is nobody left to add, and when nobody matches what was typed. */
  none: string;
  noMatch: string;
  disabled: boolean;
  onPick: (key: string) => void;
  listClassName: string;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const listRef = useRef<HTMLUListElement | null>(null);
  const matches = find(query);
  const current = Math.min(active, matches.length - 1);
  const showing = open && matches.length > 0;
  // Opened inside a scrolling panel, the list may start below its edge.
  useEffect(() => { if (open) listRef.current?.scrollIntoView?.({ block: "nearest" }); }, [open]);
  useEffect(() => {
    if (showing) listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: "nearest" });
  }, [showing, current]);
  const pick = (key: string) => {
    if (disabled) return;
    onPick(key);
    setQuery("");
    setActive(0);
    setOpen(false);
  };
  const move = (by: number) => {
    if (!open) { setOpen(true); return; }
    if (matches.length) setActive((current + by + matches.length) % matches.length);
  };
  return (
    <>
      <input value={query} placeholder={label} aria-label={label}
        role="combobox" aria-expanded={showing} aria-controls={listId} aria-autocomplete="list"
        aria-activedescendant={showing ? `${listId}-${current}` : undefined}
        onChange={(event) => { setQuery(event.target.value); setActive(0); setOpen(true); }}
        onClick={() => setOpen(true)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") { event.preventDefault(); move(1); }
          if (event.key === "ArrowUp") { event.preventDefault(); move(-1); }
          if (event.key === "Enter" && showing) { event.preventDefault(); pick(matches[current]!.key); }
          if (event.key === "Escape" && open) { event.preventDefault(); setOpen(false); }
        }}
        className="w-full rounded-lg border border-hairline/50 bg-transparent px-3 py-2 text-[14px] text-ink placeholder:text-ink-secondary focus:border-focus focus:outline-none" />
      {open && (
        <ul ref={listRef} id={listId} role="listbox" aria-label={label} onMouseDown={(event) => event.preventDefault()}
          className={cn(MENU_SHEET, "overflow-y-auto", listClassName)}>
          {matches.length === 0 ? (
            <li className="px-2 py-1.5 text-[13px] text-ink-secondary">{query.trim() ? noMatch : none}</li>
          ) : matches.map((one, index) => (
            <li key={one.key} id={`${listId}-${index}`} role="option" aria-selected={index === current} data-share-suggestion={one.key}
              onMouseEnter={() => setActive(index)} onMouseDown={() => pick(one.key)}
              className={cn("flex shrink-0 cursor-pointer items-center gap-3 rounded-md px-2 py-1", index === current && "bg-menu-hover")}>
              {one.face}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] leading-[18px] text-ink">{one.name}</span>
                {one.detail && <span className="block truncate text-[12px] leading-4 text-ink-secondary">{one.detail}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
