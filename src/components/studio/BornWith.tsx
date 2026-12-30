// What a bot would be born connected to, in the whole editor the group's "+" opens (2026-12-27-89): each one can be taken out
// before the bot is made. What is missing is not touched: it stays asked for.
import { useEffect, useState } from "react";
import type { BotModel } from "../../../shared/bot-models";
import type { ConnectionId } from "../../../shared/connections";
import type { BotCreationDraft } from "@/lib/bot-creation-draft";
import { t } from "@/lib/i18n";
import { api } from "@/state/api";
import { itemLabel } from "./item-label";

export function BornWith({ draft, unitId }: { draft: BotCreationDraft; unitId: string | null }) {
  const model = draft.role ?? "new";
  const [read, setRead] = useState<{ model: string; all: readonly ConnectionId[]; born: ConnectionId[] } | null>(null);
  useEffect(() => {
    let gone = false;
    const unit = unitId ? `unitId=${encodeURIComponent(unitId)}&` : "";
    void Promise.all([api<{ born: { connected: ConnectionId[] } }>(`/api/new-bot?${unit}model=${encodeURIComponent(model)}`), api<{ models: BotModel[] }>("/api/bot-models")])
      // Unread, nothing is offered: the bot is born as the model says, as without this block.
      .then(([answer, { models }]) => { if (!gone) setRead({ model, all: models.find(({ id }) => id === model)?.connections ?? [], born: answer.born.connected }); })
      .catch(() => { if (!gone) setRead(null); });
    return () => { gone = true; };
  }, [model, unitId]);
  if (read?.model !== model || !read.born.length) return null;
  const left = draft.left?.model === model ? draft.left.connections : read.all;
  const flip = (id: ConnectionId) => draft.leave(model, read.all.filter((one) => (one === id ? !left.includes(id) : left.includes(one))));
  // The space is around the fieldset: its own padding would go under the legend, not over it.
  return <div className="px-5 pt-3"><fieldset className="text-[13px]">
    <legend className="text-ink-secondary">{t("studio.newBot.uses")}</legend>
    <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
      {read.born.map((id) => <label key={id} className="flex min-h-8 items-center gap-1.5 touch:min-h-10">
        <input type="checkbox" className="shrink-0 accent-accent" data-born-with={id} checked={left.includes(id)} onChange={() => flip(id)} />
        {itemLabel(id)}
      </label>)}
    </div>
  </fieldset></div>;
}
