// The company's node, open: the General instructions, the links between agents, what bots of different groups may do and
// whether people may have channels of their own. Each asks its own permission, the one asked where it is today; the New bot defaults are the installation's
// template, the company's general defaults.
import { useState } from "react";
import { createPortal } from "react-dom";
import { useIdentity } from "@/identity/use-identity";
import { ReachSetting } from "@/identity/GroupsPage";
import { t } from "@/lib/i18n";
import { useOrgView } from "@/lib/use-org-view";
import { useCan } from "@/lib/use-permission";
import { STUDIO_ROOT, type StudioView } from "../../../../shared/studio";
import { AgentLinksDialog } from "../../agent-links/AgentLinks";
import { GeneralContextDialog } from "../../GeneralContextDialog";
import { NewBotDialog } from "../../NewBotDialog";
import { AddChannel } from "../channels/AddChannel";
import { ChannelPolicy } from "../channels/ChannelPolicy";

export function CompanyOpen({ view, hold, reload }: { view: StudioView; hold: () => () => void; reload: () => void }) {
  const org = useOrgView(), instructs = useCan("bots.manage") === true, signedIn = useIdentity().status === "server", serves = useCan("server.manage") === true;
  const [open, setOpen] = useState<"context" | "links" | "defaults" | null>(null), close = () => setOpen(null);
  return <>
    {(instructs || signedIn || serves) && <div className="flex flex-wrap gap-2 p-3">
      {instructs && <button type="button" className="ui-button ui-button-sm" onClick={() => setOpen("context")}>{t("team.instructions")}</button>}
      {serves && <button type="button" className="ui-button ui-button-sm" onClick={() => setOpen("defaults")}>{t("newBot.defaults")}</button>}
      {signedIn && <button type="button" className="ui-button ui-button-sm" onClick={() => setOpen("links")}>{t("studio.manageLinks")}</button>}
    </div>}
    {org?.structure && org.units.length > 0 && <ReachSetting reach={org.reach} onChanged={async () => reload()} />}
    <AddChannel view={view} node={STUDIO_ROOT} hold={hold} reload={reload} />
    <ChannelPolicy view={view} hold={hold} reload={reload} />
    {open === "context" && instructs && <GeneralContextDialog label={t("teamSettings.general")} onClose={close} />}
    {/* The dialog is fixed to the window, and a node is drawn under a transform. */}
    {open === "defaults" && serves && createPortal(<NewBotDialog defaultsMode onClose={close} />, document.body)}
    {open === "links" && <AgentLinksDialog onClose={close} />}
  </>;
}
