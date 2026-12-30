// The company's node, open: the General instructions, the links between agents, what bots of different groups may do and
// whether people may have channels of their own. Each asks its own permission, the one asked where it is today.
import { useState } from "react";
import { useIdentity } from "@/identity/use-identity";
import { ReachSetting } from "@/identity/GroupsPage";
import { t } from "@/lib/i18n";
import { useOrgView } from "@/lib/use-org-view";
import { useCan } from "@/lib/use-permission";
import type { StudioView } from "../../../../shared/studio";
import { AgentLinksDialog } from "../../agent-links/AgentLinks";
import { GeneralContextDialog } from "../../GeneralContextDialog";
import { ChannelPolicy } from "../channels/ChannelPolicy";

export function CompanyOpen({ view, hold, reload }: { view: StudioView; hold: () => () => void; reload: () => void }) {
  const org = useOrgView(), instructs = useCan("bots.manage") === true, signedIn = useIdentity().status === "server";
  const [open, setOpen] = useState<"context" | "links" | null>(null), close = () => setOpen(null);
  return <>
    {(instructs || signedIn) && <div className="flex flex-wrap gap-2 p-3">
      {instructs && <button type="button" className="ui-button ui-button-sm" onClick={() => setOpen("context")}>{t("team.instructions")}</button>}
      {signedIn && <button type="button" className="ui-button ui-button-sm" onClick={() => setOpen("links")}>{t("studio.manageLinks")}</button>}
    </div>}
    {org?.structure && org.units.length > 0 && <ReachSetting reach={org.reach} onChanged={async () => reload()} />}
    <ChannelPolicy view={view} hold={hold} reload={reload} />
    {open === "context" && instructs && <GeneralContextDialog label={t("teamSettings.general")} onClose={close} />}
    {open === "links" && <AgentLinksDialog onClose={close} />}
  </>;
}
