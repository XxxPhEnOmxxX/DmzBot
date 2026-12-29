import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Search } from "lucide-react";
import { MENU_SHEET } from "@/components/menu-recipe";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { branchTo, findNodes } from "@/lib/studio/search";
import { isStructure, type StudioTree } from "@/lib/studio/tree";

const LISTED = 20;

/** Finds a place by name. `tree` is what the current look can show at its closest; `onFind` gets the place's key. */
export function StudioSearch({ tree, listed = false, onFind }: { tree: StudioTree; listed?: boolean; onFind: (key: string) => void }) {
  const label = t(listed ? "studio.search.listLabel" : "studio.search.label");
  const [text, setText] = useState(""), [open, setOpen] = useState(false), [active, setActive] = useState(0);
  const listId = useId(), list = useRef<HTMLUListElement>(null);
  const found = useMemo(() => findNodes(tree, text), [tree, text]);
  const shown = found.slice(0, LISTED), current = Math.min(active, shown.length - 1);
  const asked = open && text.trim() !== "", listing = asked && shown.length > 0;
  useEffect(() => { list.current?.children[current]?.scrollIntoView({ block: "nearest" }); }, [current, listing]);

  const clear = () => { setText(""); setActive(0); setOpen(false); };
  const choose = (key: string) => { clear(); onFind(key); };
  /** Where it is, from under the company; the families between a bot and what it has say nothing. */
  const where = (key: string) => branchTo(tree, key).slice(1).map((one) => tree.nodes.get(one)!).filter(({ kind }) => isStructure(kind)).map(({ name }) => name).join(" › ");
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    const move = (by: number) => { setOpen(true); if (shown.length) setActive((current + by + shown.length) % shown.length); };
    if (event.key === "ArrowDown" && text) move(1);
    else if (event.key === "ArrowUp" && text) move(-1);
    else if (event.key === "Enter" && asked) { if (listing) choose(shown[current]!); }
    else if (event.key === "Escape" && text) clear();
    else return;
    event.preventDefault();
  };

  return <div className="relative w-60 max-w-full max-md:order-last max-md:w-full" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
    <Search size={14} aria-hidden className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-ink-tertiary" />
    <input value={text} placeholder={label} aria-label={label} autoComplete="off" spellCheck={false}
      role="combobox" aria-autocomplete="list" aria-expanded={listing} aria-controls={listId} aria-activedescendant={listing ? `${listId}-${current}` : undefined}
      onChange={(event) => { setText(event.target.value); setActive(0); setOpen(true); }} onFocus={() => setOpen(true)} onKeyDown={onKeyDown}
      className="h-8 touch:h-10 w-full rounded-lg border border-hairline bg-inset ps-8 pe-2.5 text-[13px] text-ink placeholder:text-ink-tertiary" />
    <div className={cn(asked ? MENU_SHEET : "hidden", "absolute inset-x-0 top-full z-30 mt-1 w-72 max-w-[calc(100vw-24px)]")} onMouseDown={(event) => event.preventDefault()}>
      <ul ref={list} id={listId} role="listbox" aria-label={label} hidden={!listing} className="max-h-[min(320px,50vh)] overflow-y-auto">
        {asked && shown.map((key, index) => {
          const { name } = tree.nodes.get(key)!, path = where(key);
          return <li key={key} id={`${listId}-${index}`} role="option" aria-selected={index === current} onMouseMove={() => setActive(index)} onClick={() => choose(key)}
            className={cn("cursor-pointer rounded-md px-2 py-1.5 touch:py-2.5", index === current && "bg-menu-hover")}>
            <span title={name} className="block truncate text-[13px] leading-[18px] text-ink"><bdi>{name}</bdi></span>
            {path && <span title={path} className="block truncate text-[12px] leading-4 text-ink-secondary"><bdi>{path}</bdi></span>}
          </li>;
        })}
      </ul>
      <p role="status" className={cn("px-2 text-[12px] leading-4 text-ink-secondary", asked && (!listing || found.length > LISTED) && "py-1.5")}>
        {asked && (!listing ? t(listed ? "studio.search.listNone" : "studio.search.none") : found.length > LISTED && t("studio.search.more", { count: found.length - LISTED }))}
      </p>
    </div>
  </div>;
}
