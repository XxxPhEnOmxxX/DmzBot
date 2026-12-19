import { Cloud } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";

/** `place`: what this Cloud is called here, a team's name on a team's Cloud; My Cloud otherwise. */
type SwitcherProps = {
  compact?: boolean; inline?: boolean; pill?: boolean; rail?: boolean; cloudHome?: boolean; owner?: string | null; place?: string;
};

/** Where the server is a Cloud home, the sidebar says so: the Cloud's name and whose it is. There is nothing to switch to. */
export function DesktopWorkspaceSwitcher({ compact = false, inline = false, pill = false, rail = false, cloudHome = false, owner = null, place }: SwitcherProps) {
  if (!cloudHome) return null;
  const cloudName = place || t("cloudSetup.myCloud");
  const whose = owner ? t("sidebar.cloudOwner", { email: owner }) : "";
  const label = `${cloudName}${whose ? ` · ${whose}` : ""}`;
  if (rail) return <div data-cloud-home-indicator data-workspace-switcher="rail" role="img" aria-label={label} title={label} className="flex size-9 items-center justify-center text-ink-secondary">
    <Cloud size={18} aria-hidden="true" />
  </div>;
  if (inline) return <div data-cloud-home-indicator data-workspace-switcher="inline" title={label}
    className={pill ? "flex h-8 min-w-0 items-center gap-1 rounded-full px-3 text-[13px] font-medium text-ink-secondary" : "flex min-w-0 items-center gap-1.5 px-2 text-[13px] font-medium text-ink-secondary"}>
    <Cloud size={pill ? 15 : 14} aria-hidden="true" className={pill ? "hidden shrink-0 text-ink-secondary @max-[124px]/sidebar-top:block" : "shrink-0 text-ink-secondary"} />
    <span className={pill ? "min-w-0 truncate @max-[124px]/sidebar-top:hidden" : "min-w-0 truncate"}>{cloudName}</span>
    {whose && <span className="sr-only"> · {whose}</span>}
  </div>;
  return <div data-cloud-home-indicator className={cn("py-1.5", compact ? "px-2" : "px-3")}>
    <div title={label} className={cn("flex items-center gap-2 py-2 text-[13px] font-medium text-ink", compact ? "justify-center px-1" : "px-2")}>
      <Cloud size={16} aria-hidden="true" className="shrink-0 text-ink-secondary" />
      {compact ? <span className="sr-only">{label}</span> : <span className="min-w-0 flex-1 truncate">{cloudName}
        {whose && <span className="block truncate text-[12px] font-normal text-ink-secondary">{whose}</span>}</span>}
    </div>
  </div>;
}
