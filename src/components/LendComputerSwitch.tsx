import { useEffect, useState } from "react";
import { productName } from "@/lib/brand";
import { t } from "@/lib/i18n";
import { Switch } from "./SettingsPrimitives";

/** The add form: lend to the server being added once it is paired, if it turns out to be the person's own. Off unless
 * turned on; never shown when pairing a saved server again, where off would read as stopping it. */
export function AddFormLendSwitch({ address }: { address: string }) {
  const wish = window.ogb?.lendComputer?.wish;
  const [on, setOn] = useState(false);
  const trimmed = address.trim();
  useEffect(() => { if (wish && trimmed) void wish(trimmed, on).catch(() => {}); }, [wish, trimmed, on]);
  if (!wish) return null;
  const title = t("lend.addTitle");
  return <div data-lend-add={on ? "on" : "off"} className="flex items-start gap-3">
    <div className="min-w-0 flex-1">
      <div className="text-[13px] font-medium text-ink">{title}</div>
      <div className="text-[12px] leading-4 text-ink-secondary">{t("lend.addLine", { app: productName() })}</div>
    </div>
    <Switch checked={on} aria-label={title} className="self-center" onClick={() => setOn(!on)} />
  </div>;
}
