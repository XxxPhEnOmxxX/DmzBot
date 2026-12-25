import { useMemo, useRef, type ReactNode } from "react";

import { ensureDefaultGroup } from "@/lib/department-api";
import { InterDepartmentDialog } from "./InterDepartmentDialog";
import type { Bot, Group } from "@/state/store";
import { t } from "@/lib/i18n";
import { useStoreDispatch } from "@/state/store-select";

/** Draws a group's sidebar row; `open` is what a click (false) or its New thread button (true) does instead. */
export type DefaultGroupRowDraw = (group: Group, open: (newThread: boolean) => void) => ReactNode;

/**
 * The row of "Everyone" before anyone opened it. It is drawn by the same row a real group gets, from a stand-in with
 * the name and bots the server will give the group, so opening it (which makes the group) changes nothing on screen but
 * the selection.
 */
function DefaultGroupRow({ memberIds, draw, onOpened }: { memberIds: readonly string[]; draw: DefaultGroupRowDraw; onOpened?: () => void }) {
  const dispatch = useStoreDispatch();
  const opening = useRef(false);
  const name = t("team.defaultGroup.teamHub");
  const members = memberIds.join(" ");
  const standIn = useMemo<Group>(() => ({
    id: "default-group:team", threadId: "", name, memberIds: members ? members.split(" ") : [], defaultResponder: { kind: "auto" },
    bulletin: "", unread: false, createdAt: 0, messages: [], defaultKind: "team",
  }), [name, members]);

  const open = async (newThread: boolean) => {
    if (opening.current) return;
    opening.current = true;
    try {
      const { group } = await ensureDefaultGroup({ kind: "team" });
      dispatch({ type: "groupPatched", group });
      dispatch({ type: "select", id: group.id });
      if (newThread) dispatch({ type: "newGroupTask", groupId: group.id });
      onOpened?.();
    } catch (error) {
      dispatch({ type: "error", message: error instanceof Error ? error.message : String(error) });
    } finally {
      opening.current = false;
    }
  };

  return <div data-default-group="team">{draw(standIn, (newThread) => void open(newThread))}</div>;
}

/** "Everyone" before anyone opened it: once there are team bots. It seats only the bots everyone sees (server/default-groups.ts). */
export function TeamHubDefaultRow({ bots, sections, draw, onOpened }: { bots: Bot[]; sections?: string[]; draw: DefaultGroupRowDraw; onOpened?: () => void }) {
  const teamBots = bots.filter((b) => !b.hidden && !b.defaultBot);
  if (teamBots.length === 0 || ((sections?.length ?? 0) === 0 && teamBots.length < 2)) return null;
  return <DefaultGroupRow memberIds={teamBots.filter((bot) => (bot.visibility ?? "everyone") === "everyone").map((bot) => bot.id)} draw={draw} onOpened={onOpened} />;
}

export function SidebarDepartmentDialogs({ interDeptOpen, onCloseInterDept }: { interDeptOpen: boolean; onCloseInterDept: () => void }) {
  return (<>{interDeptOpen && <InterDepartmentDialog onClose={onCloseInterDept} />}</>);
}
