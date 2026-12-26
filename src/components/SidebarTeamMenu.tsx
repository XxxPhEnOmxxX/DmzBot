import { useState } from "react";
import { ArrowDown, ArrowUp, CheckCheck, Loader2, SquarePen, Trash2 } from "lucide-react";
import { cn } from "@/lib/cn";
import { markSidebarFolderRead, sidebarFolderUnread } from "@/lib/folder-read";
import { inFolders } from "@/lib/my-folders";
import { useMyFolders } from "@/lib/use-my-folders";
import { t } from "@/lib/i18n";
import { api } from "@/state/store";
import { sameFields, useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { MENU_ITEM, MENU_ITEM_SEPARATOR } from "./menu-recipe";

function Label({ children }: { children: string }) {
  return <span className="min-w-0 truncate">{children}</span>;
}

/** Reads every conversation of what the person filed in the folder; shown only while something there is unread. */
function MarkFolderRead({ name, className, onDone }: { name: string; className: string; onDone: () => void }) {
  const { bots, groups } = useStoreSelector((state) => ({ bots: state.bots, groups: state.groups }), sameFields);
  const folders = useMyFolders();
  const dispatch = useStoreDispatch();
  const [reading, setReading] = useState(false);
  const unread = sidebarFolderUnread(name, inFolders(folders, bots, "bots"), inFolders(folders, groups, "rooms"));
  if (!reading && unread.bots.length === 0 && unread.groups.length === 0) return null;
  const read = async () => {
    setReading(true);
    try {
      await markSidebarFolderRead(unread, (path, init) => api(path, init), (bot) => dispatch({ type: "botPatched", bot }), (group) => dispatch({ type: "groupPatched", group }));
      onDone();
    } catch (error) {
      dispatch({ type: "error", message: error instanceof Error ? `${t("sidebar.bot.markAllReadFailed")} ${error.message}` : t("sidebar.bot.markAllReadFailed") });
    } finally {
      setReading(false);
    }
  };
  return <button type="button" role="menuitem" data-team-mark-read className={className} disabled={reading} onClick={() => void read()}>
    {reading ? <Loader2 size={16} className="animate-spin" /> : <CheckCheck size={16} />}<Label>{reading ? t("team.markingAllRead") : t("team.markAllRead")}</Label>
  </button>;
}

/** A folder's menu, from its line's ⋯ or a right-click on its name. */
export function TeamMenuItems({ name, onRead, onRename, onDelete, onMoveUp, onMoveDown }: {
  /** The folder, as the sidebar names it. */
  name: string;
  onRead: () => void;
  onRename: () => void;
  onDelete: () => void;
  /** Only on the phone layout, which has no Alt+Up/Down and where a touch drag of a heading can't be relied on. */
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}) {
  const item = cn(MENU_ITEM, "hover:bg-menu-hover [&>svg]:shrink-0 [&>svg]:text-ink-secondary");
  return (
    <>
      <button type="button" role="menuitem" autoFocus data-team-rename className={item} onClick={onRename}><SquarePen size={16} /><Label>{t("sidebar.folders.rename")}</Label></button>
      <MarkFolderRead name={name} className={cn(item, "disabled:opacity-60")} onDone={onRead} />
      {onMoveUp && <button type="button" role="menuitem" data-team-move-up className={item} onClick={onMoveUp}><ArrowUp size={16} /><Label>{t("team.moveUp")}</Label></button>}
      {onMoveDown && <button type="button" role="menuitem" data-team-move-down className={item} onClick={onMoveDown}><ArrowDown size={16} /><Label>{t("team.moveDown")}</Label></button>}
      <div role="separator" className={MENU_ITEM_SEPARATOR} />
      <button type="button" role="menuitem" data-team-delete className={cn(item, "text-danger [&>svg]:text-danger")} onClick={onDelete}><Trash2 size={16} /><Label>{t("sidebar.folders.delete")}</Label></button>
    </>
  );
}
