import { useCallback, useState, type ReactNode } from "react";
import { BookOpen, Bot as NewBotIcon, Brain, Cpu, Globe, Link2, Monitor, Play, Settings, UserPlus, type LucideIcon } from "lucide-react";
import { GroupContext } from "@/identity/GroupContext";
import { t } from "@/lib/i18n";
import type { TreeNode } from "@/lib/studio/tree";
import { useOrgView } from "@/lib/use-org-view";
import { useCan, useNewBotMenus } from "@/lib/use-permission";
import { useStoreDispatch } from "@/state/store-select";
import { parseNodeId, STUDIO_ROOT } from "../../../shared/studio";
import { openBotSettings } from "../bot-panel/panel-link";
import { GeneralContextDialog } from "../GeneralContextDialog";
import { SettingsDialog } from "../settings/SettingsDialog";
import { TeamMemoryDialog } from "../TeamMemoryDialog";
import type { BotShow } from "./BotNode";
import { NewBotModal } from "./NewBotModal";
import { NewPersonModal } from "./people/NewPersonModal";

export interface NodeAction {
  icon: LucideIcon;
  label: string;
  /** `opener`: where the keyboard goes back to. */
  onClick: (opener: HTMLElement) => void;
}

type Editing = { what: "context" | "memory" | "person" | "bot"; unit: string | null; name: string };
/** Whether this person may invite somebody from that node, and the way to whoever already has an e-mail. */
export interface PeopleActions { invites: (id: string) => boolean; personOf: (email: string) => (() => void) | undefined }

/** What a node's menu has besides putting it elsewhere, for what this person may do; and the dialogs it opens. */
export function useNodeActions(bots: ReadonlyMap<string, BotShow>, manageLinks?: () => void, activating?: (id: string) => (() => void) | undefined, people?: PeopleActions, configure?: (id: string) => void): { actionsOf: (node: TreeNode) => readonly NodeAction[]; dialogs: ReactNode } {
  const dispatch = useStoreDispatch(), manages = useCan("bots.manage") === true, serves = useCan("server.manage") === true, connects = useCan("connectors.manage") === true, org = useOrgView(), units = org?.units, { showNewBot } = useNewBotMenus();
  const [editing, setEditing] = useState<Editing | null>(null), close = useCallback(() => setEditing(null), []);
  const actionsOf = useCallback(({ id, kind, name }: TreeNode): NodeAction[] => {
    const links = manageLinks ? [{ icon: Link2, label: t("studio.manageLinks"), onClick: manageLinks }] : [];
    if (kind === "bot") {
      const { bot, computer, browsing } = bots.get(id) ?? {};
      if (!bot) return [];
      const settings = (section: "overview" | "model") => () => openBotSettings(dispatch, section, { botId: bot.id });
      return [
        { icon: Settings, label: t("studio.configure"), onClick: settings("overview") },
        { icon: Cpu, label: t("canvas.defaultModel"), onClick: settings("model") },
        ...(computer ? [{ icon: Monitor, label: t("studio.openScreen"), onClick: computer.onOpen }] : []),
        ...(browsing ? [{ icon: Globe, label: t("studio.openBrowser"), onClick: (opener: HTMLElement) => browsing.onOpen(opener, true) }] : []),
        ...links,
      ];
    }
    const invite = people?.invites(id) ? [{ icon: UserPlus, label: t("studio.newPerson"), onClick: () => setEditing({ what: "person", unit: kind === "unit" ? parseNodeId(id)?.id ?? null : null, name }) }] : [];
    if (kind === "people") return invite;
    if (kind !== "unit" && kind !== STUDIO_ROOT) return [];
    const unit = kind === "unit" ? parseNodeId(id)?.id ?? null : null, edit = (what: Editing["what"]) => () => setEditing({ what, unit, name });
    const activate = activating?.(id);
    const instructs = unit === null ? manages : units?.some((one) => one.id === unit && one.manages);
    // Only to who has something to change there: the group's own, the structure's, or on the company the new bot
    // defaults and the channels policy.
    const configures = configure && (instructs || org?.structure === true || (unit === null && (serves || connects)));
    // As the server answers (org-setup-host.ts): besides making bots, managing that group or every bot.
    const newBot = unit !== null && showNewBot && (manages || instructs) ? [{ icon: NewBotIcon, label: t("studio.newBot.here"), onClick: () => setEditing({ what: "bot", unit, name }) }] : [];
    return [
      ...newBot,
      ...(configures ? [{ icon: Settings, label: t("studio.configure"), onClick: () => configure(id) }] : []),
      ...(activate ? [{ icon: Play, label: t("studio.assembly.activate"), onClick: activate }] : []),
      ...invite,
      ...(instructs ? [{ icon: BookOpen, label: t("team.instructions"), onClick: edit("context") }] : []),
      ...(manages ? [{ icon: Brain, label: t("team.memory"), onClick: edit("memory") }] : []),
      ...(unit === null ? links : []),
    ];
  }, [activating, bots, configure, connects, dispatch, manageLinks, manages, org, people, serves, showNewBot, units]);
  return { actionsOf, dialogs: editing && (editing.what === "bot" ? <NewBotModal unitId={editing.unit!} unitName={editing.name} onClose={close} /> : editing.what === "person" ? <NewPersonModal unit={editing.unit ?? undefined} personOf={people?.personOf} onClose={close} /> : <Editor {...editing} onClose={close} />) };
}

function Editor({ what, unit, name, onClose }: Editing & { onClose: () => void }) {
  const general = t("teamSettings.general");
  if (what === "memory") return <TeamMemoryDialog section="" {...(unit === null ? { label: general } : { unit, label: name })} onClose={onClose} />;
  return unit === null ? <GeneralContextDialog label={general} onClose={onClose} /> : <SettingsDialog title={name} onClose={onClose}><GroupContext unitId={unit} /></SettingsDialog>;
}
