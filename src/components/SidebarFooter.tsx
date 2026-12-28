import { ChevronDown, ChevronRight } from "lucide-react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useAdvancedMode } from "@/lib/interface-mode";
import type { SidebarDensity } from "@/lib/sidebar-preferences";

import { SidebarConnectApps } from "./SidebarConnectApps";
import { SidebarFooterNav, useAutomationsNeedYou } from "./SidebarFooterNav";

function ToolsFoldButton({ collapsed, alert, onToggle }: { collapsed: boolean; alert: boolean; onToggle?: () => void }) {
  if (!onToggle) return null;
  const label = t(collapsed ? "sidebar.section.expand" : "sidebar.section.collapse", { name: t("sidebar.tools") });
  const Chevron = collapsed ? ChevronRight : ChevronDown;
  return (
    <button
      type="button"
      data-sidebar-tools-fold=""
      data-tour={collapsed ? "tools" : undefined}
      aria-expanded={!collapsed}
      aria-label={label}
      title={label}
      onClick={onToggle}
      className="relative mx-auto flex size-[46px] shrink-0 items-center justify-center rounded-xl text-ink-secondary hover:bg-raised hover:text-ink"
    >
      <Chevron size={18} aria-hidden="true" />
      {alert && <span data-testid="section-alert" aria-hidden="true" className="absolute end-2 top-2 size-2 rounded-full bg-danger" />}
    </button>
  );
}

/** The bot list's foot: the tools in Advanced, Connect apps in Simple. The account is in the rail. */
export function SidebarFooter({ density, toolsCollapsed, onToggleTools }: {
  density: SidebarDensity;
  toolsCollapsed: boolean;
  onToggleTools?: () => void;
}) {
  const advanced = useAdvancedMode(), automationsNeedYou = useAutomationsNeedYou();
  const icons = density === "icons";
  if (!advanced) return icons ? null : <div data-sidebar-footer="simple" className="flex px-4 pb-4 pt-2"><SidebarConnectApps /></div>;
  const toolsOpen = !icons || !toolsCollapsed;
  return (
    <div className={cn("pb-3 pt-2", icons ? "flex flex-col items-center gap-1 px-2" : "px-3")}>
      {icons && <ToolsFoldButton collapsed={toolsCollapsed} alert={toolsCollapsed && automationsNeedYou} onToggle={onToggleTools} />}
      {toolsOpen && <SidebarFooterNav density={density} collapsed={toolsCollapsed} onToggleCollapsed={onToggleTools} />}
    </div>
  );
}
