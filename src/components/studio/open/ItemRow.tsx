import type { ReactNode } from "react";
import { Ban } from "lucide-react";
import type { StudioItem } from "../../../../shared/studio";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { switchOf } from "@/lib/studio/change-api";
import { Switch } from "../../SettingsPrimitives";
import { reasonText } from "../use-studio-changes";
import { isOut, itemName, itemNote } from "./item-words";

/** One thing a bot has: its name, where it came from, and the switch that leaves it out of this bot or takes it back. Who
 * may not use the switch reads why in its place. */
export function ItemRow({ item, from, note, busy = false, below, label, menu, onBlock, onOpen }: {
  item: StudioItem;
  /** The name of where it came from, for who may know it. */
  from?: string;
  /** What the family says of it besides. */
  note?: ReactNode;
  busy?: boolean;
  /** Under it: what the switch did, or what it would do. */
  below?: ReactNode;
  /** What the switch says it is, when it reaches past this bot. */
  label?: string;
  /** What else may be done with it, after the switch. */
  menu?: ReactNode;
  onBlock?: (blocked: boolean) => void;
  /** Its content, to be read. */
  onOpen?: () => void;
}) {
  const name = itemName(item), out = isOut(item), key = switchOf(item);
  const words = cn("block max-w-full truncate text-start text-[13px] leading-[18px]", out ? "text-ink-tertiary" : "text-ink");
  return <li data-studio-item={item.id} className="px-3 py-2">
    <div className="flex min-h-8 items-center gap-3">
      <div className="min-w-0 flex-1">
        {onOpen ? <button type="button" title={item.name} onClick={onOpen} className={cn(words, "rounded-sm hover:underline touch:py-1.5")}><bdi>{name}</bdi></button> : <span title={item.name} className={words}><bdi>{name}</bdi></span>}
        <span className="block break-words text-[12px] leading-4 text-ink-secondary">{itemNote(item, from)}{note && <> · {note}</>}</span>
        {key && !key.allowed && <span className="mt-0.5 flex items-start gap-1.5 text-[12px] leading-4 text-ink-secondary"><Ban size={12} aria-hidden className="mt-0.5 shrink-0" />{reasonText(key.reason)}</span>}
      </div>
      {key?.allowed && onBlock && <Switch compact checked={!out} aria-disabled={busy || undefined} aria-label={label ?? (key.op === "withdraw_resource" ? t("studio.item.released", { name }) : t("studio.item.switch", { name }))}
        onClick={() => { if (!busy) onBlock(!out); }} className="touch:before:absolute touch:before:-inset-3" />}
      {menu}
    </div>
    {below}
  </li>;
}
