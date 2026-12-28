import { useCallback, useEffect, useState } from "react";
import { loginUsableBy } from "../../../../shared/logins";
import { t } from "@/lib/i18n";
import { useCan } from "@/lib/use-permission";
import { listVault } from "@/lib/vault";
import { VaultSettings, type VaultErasing } from "../../VaultSettings";
import { NodeModal } from "../open/NodeModal";
import { CardRow } from "./CardRow";
import { useCard } from "./card-hold";

/** How many logins and secrets the bot may use, by name in the window. A value is never read: no route returns one. */
export function VaultRow() {
  const { bot } = useCard(), keeps = useCan("connectors.manage") === true, [count, setCount] = useState<number | "failed" | null>(null);
  const [open, setOpen] = useState(false), [asked, setAsked] = useState<VaultErasing | null>(null), [erasing, setErasing] = useState(false);
  const read = useCallback(() => {
    let current = true;
    void listVault().then(({ logins = [], secrets = [] }) => [...logins, ...secrets].filter((one) => loginUsableBy(one, bot.id)).length, () => "failed" as const).then((found) => { if (current) setCount(found); });
    return () => { current = false; };
  }, [bot.id]);
  useEffect(() => open ? undefined : read(), [open, read]);
  const title = t("botSettings.sections.vault"), close = () => { setOpen(false); setAsked(null); }, show = () => setOpen(true);
  const erase = async () => { setErasing(true); await asked!.erase(); setErasing(false); setAsked(null); };
  return <>
    <CardRow id="vault" label={title} {...(keeps ? { onEdit: show } : { onRead: show })}
      value={count === null ? t("common.loading") : count === "failed" ? t("common.loadFailed") : count === 0 ? t("botSettings.vault.empty") : t(count === 1 ? "studio.card.vault.one" : "studio.card.vault.count", { count })} />
    {open && <NodeModal onClose={close} onBack={() => setAsked(null)} steps={[
      { title, body: <div className="[--settings-edge:var(--color-hairline)]"><VaultSettings botId={bot.id} onErase={setAsked} onLeave={close} /></div> },
      ...(asked ? [{ title: t("settings.vault.secret.deleteFor", { name: asked.name }), body: <p>{t("studio.card.vault.delete")}</p>,
        foot: <button type="button" className="rounded-xl bg-danger px-4 py-2 text-[13px] font-medium text-white hover:brightness-110 disabled:opacity-50" disabled={erasing} onClick={() => void erase()}>{t("settings.logins.deleteConfirm")}</button> }] : []),
    ]} />}
  </>;
}
