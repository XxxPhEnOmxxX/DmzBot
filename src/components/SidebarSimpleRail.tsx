import { Search } from "lucide-react";
import type { ReactNode } from "react";

import { t } from "@/lib/i18n";

import { SidebarInboxButton } from "./SidebarInboxRow";
import { SIMPLE_TOP_BUTTON } from "./SidebarSimpleTop";

export function SidebarRailSeparator() {
  return <div aria-hidden="true" data-sidebar-rail-separator="" className="mx-auto my-1.5 h-px w-8 shrink-0 bg-hairline/70" />;
}

/** The top of Simple's collapsed rail: Inbox, Search and New, stacked. */
export function SidebarRailTop({ onSearch, plus, running }: { onSearch: () => void; plus: ReactNode; running: boolean }) {
  return (
    <div data-sidebar-rail-top className="flex flex-col items-center gap-1 pt-1">
      <SidebarInboxButton className={SIMPLE_TOP_BUTTON} iconSize={16} running={running} />
      <button type="button" onClick={onSearch} aria-label={t("sidebar.searchAria")} title={t("sidebar.searchAria")} className={SIMPLE_TOP_BUTTON}>
        <Search size={16} aria-hidden="true" />
      </button>
      <div className="relative flex">{plus}</div>
    </div>
  );
}
