import type { ReactNode } from "react";
import { Ban } from "lucide-react";
import { cn } from "@/lib/cn";
import { Switch } from "../../SettingsPrimitives";

/** One line of an open node: a name, what is said of it, and the switch or the menu at its end. */
export function NodeRow({ name, title = name, out = false, note, why, toggle, menu, below, onOpen, ...data }: {
  name: string;
  /** The whole of the name, where `name` is a part of it. */
  title?: string;
  /** The bot goes without it. */
  out?: boolean;
  note?: ReactNode;
  /** Why the switch is not there. */
  why?: string;
  toggle?: { on: boolean; label: string; busy?: boolean; onClick: () => void };
  /** What else may be done with it, after the switch. */
  menu?: ReactNode;
  /** Under it: what a change did, or what it would do. */
  below?: ReactNode;
  /** Its content, to be read. */
  onOpen?: () => void;
} & { [attribute: `data-${string}`]: string }) {
  const words = cn("block max-w-full truncate text-start text-[13px] leading-[18px]", out ? "text-ink-tertiary" : "text-ink");
  return <li {...data} className="px-3 py-2 data-[studio-tool]:cursor-grab data-[studio-tool]:select-none">
    <div className="flex min-h-8 items-center gap-3">
      <div className="min-w-0 flex-1">
        {onOpen ? <button type="button" title={title} onClick={onOpen} className={cn(words, "rounded-sm hover:underline touch:py-1.5")}><bdi>{name}</bdi></button> : <span title={title} className={words}><bdi>{name}</bdi></span>}
        {note && <span className="block break-words text-[12px] leading-4 text-ink-secondary">{note}</span>}
        {why && <span className="mt-0.5 flex items-start gap-1.5 text-[12px] leading-4 text-ink-secondary"><Ban size={12} aria-hidden className="mt-0.5 shrink-0" />{why}</span>}
      </div>
      {toggle && <Switch compact checked={toggle.on} aria-disabled={toggle.busy || undefined} aria-label={toggle.label} onClick={() => { if (!toggle.busy) toggle.onClick(); }} className="touch:before:absolute touch:before:-inset-3" />}
      {menu}
    </div>
    {below}
  </li>;
}
