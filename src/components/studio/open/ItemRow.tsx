import type { ReactNode } from "react";
import type { StudioItem } from "../../../../shared/studio";
import { t } from "@/lib/i18n";
import { switchOf } from "@/lib/studio/change-api";
import { reasonText } from "../use-studio-changes";
import { isOut, itemName, itemNote } from "./item-words";
import { NodeRow } from "./NodeRow";

/** One thing a bot has: its name, where it came from, and the switch that leaves it out of this bot or takes it back. Who
 * may not use the switch reads why in its place. */
export function ItemRow({ item, from, note, busy = false, below, label, menu, tool, onBlock, onOpen }: {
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
  /** Where it is on the map, for who may drag it from here to a group. */
  tool?: string;
  onBlock?: (blocked: boolean) => void;
  /** Its content, to be read. */
  onOpen?: () => void;
}) {
  const name = itemName(item), out = isOut(item), key = switchOf(item);
  return <NodeRow data-studio-item={item.id} {...(tool && { "data-studio-tool": tool })} name={name} title={item.name} out={out} note={<>{itemNote(item, from)}{note && <> · {note}</>}</>} why={key && !key.allowed ? reasonText(key.reason) : undefined}
    toggle={key?.allowed && onBlock ? { on: !out, busy, label: label ?? (key.op === "withdraw_resource" ? t("studio.item.released", { name }) : t("studio.item.switch", { name })), onClick: () => onBlock(!out) } : undefined}
    menu={menu} below={below} onOpen={onOpen} />;
}
