// The tool of a connected app that an automation may take a number from, found by typing and kept by its slug
// (2026-12-27-97). The server says which tools serve this automation; nothing here widens that.
import { useEffect, useId, useRef, useState } from "react";

import type { SourceApp } from "../../../shared/mandate.ts";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { MENU_SHEET } from "../menu-recipe";

export type { SourceApp };

export const toolNamed = (apps: SourceApp[], slug: string) => apps.flatMap((one) => one.tools).find((tool) => tool.slug === slug);

/** An app's name matches all of its tools. */
function matching(apps: SourceApp[], query: string): SourceApp[] {
  const sought = query.trim().toLocaleLowerCase();
  const has = (text: string) => text.toLocaleLowerCase().includes(sought);
  return apps.flatMap(({ app, tools }) => {
    const found = has(app) ? tools : tools.filter((tool) => has(tool.name));
    return found.length ? [{ app, tools: found }] : [];
  });
}

export function ToolPicker({ apps, unread, value, onPick }: { apps: SourceApp[]; unread: boolean; value: string; onPick(slug: string): void }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const chosen = toolNamed(apps, value);
  const app = apps.find((one) => one.tools.some((tool) => tool.slug === value))?.app;
  // What was chosen before the search under way, for Escape.
  const before = useRef(value);
  const groups = matching(apps, query), shown = groups.flatMap((one) => one.tools);
  const current = Math.min(active, shown.length - 1);
  useEffect(() => { if (open) list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: "nearest" }); }, [open, current]);
  const close = () => { setOpen(false); setQuery(""); setActive(0); };
  const pick = (slug: string) => { onPick(slug); close(); };
  const move = (by: number) => {
    if (!open) setOpen(true);
    else if (shown.length) setActive((current + by + shown.length) % shown.length);
  };
  // With the list unread, nothing says the saved tool is gone.
  const gone = !unread && value !== "" && !chosen;
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-[12px] font-medium text-ink-secondary">{t("automations.mandate.writeOutside.tool")}</label>
      <input id={id} value={open ? query : chosen ? `${chosen.name} · ${app}` : value} autoComplete="off" spellCheck={false} role="combobox" aria-autocomplete="list"
        aria-expanded={open} aria-controls={`${id}-list`} aria-activedescendant={open && shown.length ? `${id}-${current}` : undefined}
        aria-describedby={`${id}-help`} aria-invalid={gone || undefined}
        onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onBlur={close}
        onChange={(event) => {
          // A search chooses nothing: the one chosen before is not saved under other text.
          if (value && apps.length) { before.current = value; onPick(""); }
          setQuery(event.target.value); setActive(0); setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") { event.preventDefault(); move(1); }
          else if (event.key === "ArrowUp") { event.preventDefault(); move(-1); }
          else if (event.key === "Enter" && open && shown.length) { event.preventDefault(); pick(shown[current]!.slug); }
          // Prevented, so the window behind it stays open.
          else if (event.key === "Escape" && open) {
            event.preventDefault();
            if (!value && before.current) onPick(before.current);
            close();
          }
        }}
        className={cn("min-h-[44px] w-full rounded-md border bg-inset px-3 py-2 text-[14px] text-ink outline-none focus:border-accent-border sm:min-h-[36px]", gone ? "border-danger" : "border-ink/50")} />
      {open && (
        <div ref={list} id={`${id}-list`} role="listbox" aria-label={t("automations.mandate.writeOutside.tool")} onMouseDown={(event) => event.preventDefault()}
          className={cn(MENU_SHEET, "max-h-[240px] overflow-y-auto")}>
          {groups.map((group) => (
            <div key={group.app} role="group" aria-label={group.app} className="flex flex-col">
              <span aria-hidden="true" className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-ink-tertiary"><bdi>{group.app}</bdi></span>
              {group.tools.map((tool) => {
                const index = shown.indexOf(tool);
                return (
                  <div key={tool.slug} id={`${id}-${index}`} role="option" aria-selected={index === current}
                    onMouseMove={() => setActive(index)} onClick={() => pick(tool.slug)}
                    className={cn("cursor-pointer rounded-md px-2 py-1.5 text-[13px] text-ink touch:py-2.5", index === current && "bg-menu-hover")}>
                    <bdi>{tool.name}</bdi>
                  </div>
                );
              })}
            </div>
          ))}
          {!shown.length && <p role="status" className="px-2 py-1.5 text-[13px] text-ink-secondary">{t("automations.mandate.writeOutside.toolNoMatch")}</p>}
        </div>
      )}
      {gone && <p role="alert" className="text-[13px] text-danger">{t("automations.mandate.writeOutside.toolGone")}</p>}
      <p id={`${id}-help`} className="text-[12px] text-ink-secondary">{t("automations.mandate.writeOutside.toolHelp")}</p>
    </div>
  );
}
