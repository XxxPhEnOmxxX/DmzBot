// The way to a new channel, on the node where it is made: a group's, the company's or one's own bot's.
import { useState } from "react";
import { t } from "@/lib/i18n";
import { parseNodeId, STUDIO_ROOT, type StudioView } from "../../../../shared/studio";
import { NewChannel } from "./NewChannel";

export function AddChannel({ view, node, hold, reload }: { view: StudioView; node: string; hold: () => () => void; reload: () => void }) {
  const may = view.nodes.find(({ id }) => id === node)?.can.some(({ op, allowed }) => op === "add_channel" && allowed) ?? false;
  const [open, setOpen] = useState(false);
  if (!may) return null;
  const at = node === STUDIO_ROOT ? null : parseNodeId(node)!;
  return <div className="p-3">
    <button type="button" className="ui-button ui-button-sm touch:min-h-11" onClick={() => setOpen(true)}>{t("studio.channels.add")}</button>
    {open && <NewChannel place={at === null ? { at: "company" } : { at: at.kind === "bot" ? "bot" : "unit", id: at.id }} hold={hold} changed={reload} onClose={() => setOpen(false)} />}
  </div>;
}
