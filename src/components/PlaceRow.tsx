import type { ReactNode } from "react";
import { Check, Cloud, Laptop, Loader2, Server } from "lucide-react";
import { cn } from "@/lib/cn";
import type { LivingPlace, LivingPlaceKind } from "@/lib/lives-on";

const KIND_ICON: Record<LivingPlaceKind, typeof Laptop> = { "this-computer": Laptop, "my-cloud": Cloud, "own-server": Server };

export function PlaceIcon({ place, size = 16, className }: { place: Pick<LivingPlace, "kind">; size?: number; className?: string }) {
  const Icon = KIND_ICON[place.kind];
  return <Icon size={size} aria-hidden="true" className={cn("shrink-0", className)} />;
}

/** A row in the place menus: icon, title, a 12px line, a check for the place it is about, dimmed while it can't be used. */
export function PlaceRow({ place, title, detail, checked, disabled, busy, onClick, data }: { place: LivingPlace; title: ReactNode; detail?: ReactNode; checked?: boolean; disabled?: boolean; busy?: boolean; onClick: () => void; data: Record<string, string> }) {
  return (
    <button type="button" role={checked === undefined ? "menuitem" : "menuitemradio"} aria-checked={checked} disabled={disabled || busy} aria-busy={busy || undefined} onClick={onClick} {...data}
      className={cn("flex w-full min-w-0 shrink-0 items-start gap-2 rounded-md px-2 py-1.5 text-start focus-visible:outline-none",
        checked ? "bg-menu-active" : "hover:bg-menu-hover focus-visible:bg-menu-hover", disabled && "cursor-default opacity-50 hover:bg-transparent")}>
      {busy ? <Loader2 size={16} aria-hidden="true" className="mt-px shrink-0 animate-spin text-ink-secondary motion-reduce:animate-none" /> : <PlaceIcon place={place} className="mt-px text-ink-secondary" />}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[14px] leading-[18px] text-ink" dir="auto">{title}</span>
        {detail && <span className="text-[12px] leading-4 text-ink-secondary">{detail}</span>}
      </span>
      {checked && <Check size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-accent" />}
    </button>
  );
}
