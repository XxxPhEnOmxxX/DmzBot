// The way to a new channel, on the node where it is made: a group's or the company's.
import { useState } from "react";
import { t } from "@/lib/i18n";
import { parseNodeId, STUDIO_ROOT, type StudioView } from "../../../../shared/studio";
import { NewChannel } from "./NewChannel";

export function AddChannel({ view, node, hold, reload }: { view: StudioView; node: string; hold: () => () => void; reload: () => void }) {
  const may = view.nodes.find(({ id }) => id === node)?.can.some(({ op, allowed }) => op === "add_channel" && allowed) ?? false;
  const [open, setOpen] = useState(false);
  if (!may) return null;
  const unit = node === STUDIO_ROOT ? null : parseNodeId(node)!.id;
  return <div className="p-3">
    <button type="button" className="ui-button ui-button-sm touch:min-h-11" onClick={() => setOpen(true)}>{t("studio.channels.add")}</button>
    {open && <NewChannel place={unit === null ? { at: "company" } : { at: "unit", id: unit }} hold={hold} changed={reload} onClose={() => setOpen(false)} />}
  </div>;
}
