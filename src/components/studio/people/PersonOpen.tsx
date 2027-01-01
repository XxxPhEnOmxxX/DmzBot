// A person's node opened in place (2026-12-27-90). Each reader is shown its own part: the person their channels, who
// administers channels the links it may undo and an invitation, who administers people the account, anybody else the
// note alone. The frame around it, and the page on a phone, are the open node's.
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { identityDelete, identityGet, identityPost } from "@/identity/identity-api";
import { LinkLine } from "@/identity/LinkLine";
import { useReauth } from "@/identity/ReauthDialog";
import { t } from "@/lib/i18n";
import { useActiveLocale } from "@/lib/use-active-locale";
import type { PersonInfo } from "../../../../shared/identity/types";
import type { StudioItem } from "../../../../shared/studio";
import { LoadFailed, Loading } from "../../LoadFailed";
import { NodeModal } from "../open/NodeModal";
import { NodeRow } from "../open/NodeRow";
import { Administered, Group, MyAccounts, Said } from "./PersonChannels";

const SMALL = "ui-button ui-button-sm touch:min-h-11";
const STATE = { invited: "studio.personOpen.invited", disabled: "studio.personOpen.disabled" } as const;

export function PersonOpen({ note, items, self, advanced, invite, people, person, mine, onOpenPeople }: {
  /** Their role and groups, as the map says them. */
  note: string;
  /** The channel items of their node. */
  items: readonly StudioItem[];
  /** The node is the reader's own. */
  self: boolean;
  advanced: boolean;
  /** The reading says the reader may invite to channels. */
  invite: boolean;
  /** The reader administers people. */
  people: boolean;
  /** The key the map knows them by. Without it nothing is administered from here. */
  person?: string;
  /** The reader's own channels. Mounted on their own node alone: it is always of whoever is signed in. */
  mine?: (onLinked: () => void) => ReactNode;
  onOpenPeople?: () => void;
}) {
  useActiveLocale();
  const [version, setVersion] = useState(0);
  const others = !self && advanced && person !== undefined;
  return <div>
    <p className="border-b border-hairline px-3 py-2 text-[13px] text-ink-secondary">{note}</p>
    {self && <MyAccounts onChanged={() => setVersion((now) => now + 1)} pending={(reload) => <div key={version}>{mine?.(reload)}</div>}
      web={<ul><NodeRow name={t("studio.personOpen.active")} /></ul>} />}
    {others && <Administered person={person} items={items} invite={invite} />}
    {others && people && <Account person={person} onOpenPeople={onOpenPeople} />}
  </div>;
}

function Account({ person, onOpenPeople }: { person: string; onOpenPeople?: () => void }) {
  const { ask, dialog } = useReauth(), locale = useActiveLocale();
  const [list, setList] = useState<PersonInfo[]>(), [failed, setFailed] = useState(false), [refused, setRefused] = useState<string | null>(null);
  const [said, setSaid] = useState(""), [link, setLink] = useState<string>(), [cancelling, setCancelling] = useState(false), [cancelled, setCancelled] = useState(false), [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setFailed(false);
    const read = await identityGet<{ people: PersonInfo[] }>("/api/identity/people");
    if (read.ok) setList(read.data.people); else setFailed(true);
  }, []);
  useEffect(() => { void load(); }, [load]);
  if (!list) return failed ? <LoadFailed onRetry={() => void load()} className="p-3" /> : <Loading className="p-3" />;
  const found = list.find((one) => one.key === person);
  if (!found) return null;

  const path = `/api/identity/invites/${encodeURIComponent(found.id)}`;
  const send = async (run: () => Promise<Awaited<ReturnType<typeof identityPost<{ link?: string }>>>>, done: (data: { link?: string }) => void) => {
    if (busy) return;
    setBusy(true); setRefused(null); setSaid("");
    const result = await ask(run);
    setBusy(false);
    if (result.ok) done(result.data);
    else if (result.refusal.code !== "reauth_required") setRefused(result.refusal.message);
  };
  const resend = () => void send(() => identityPost<{ link?: string }>(`${path}/resend`), (data) => { setLink(data.link); if (!data.link) setSaid(t("studio.personOpen.resent")); });
  const cancel = () => void send(() => identityDelete<{ link?: string }>(path), () => { setCancelling(false); setCancelled(true); setSaid(t("studio.personOpen.cancelled")); });
  return <Group label={t("studio.personOpen.account")}>
    {!cancelled && <ul><NodeRow name={found.email} note={found.state === "invited" && found.inviteUntil !== undefined
      ? t("studio.personOpen.sent", { when: new Date(found.inviteUntil).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" }) })
      : t(STATE[found.state as keyof typeof STATE] ?? "studio.personOpen.active")}
      below={found.state === "invited" && <p className="mt-2 flex flex-wrap gap-2">
        <button type="button" className={SMALL} disabled={busy} onClick={resend}>{t("studio.personOpen.resend")}</button>
        <button type="button" className={SMALL} disabled={busy} onClick={() => { setRefused(null); setCancelling(true); }}>{t("studio.personOpen.cancel")}</button></p>} /></ul>}
    {link && <div className="px-3 py-2"><LinkLine link={link} label={t("studio.personOpen.unsent")} /></div>}
    {onOpenPeople && !cancelled && <p className="px-3 py-2"><button type="button" className={SMALL} onClick={onOpenPeople}>{t("studio.personOpen.openPeople")}</button></p>}
    {refused && !cancelling && <p role="alert" className="px-3 text-[13px] text-danger">{refused}</p>}
    <Said words={said} />
    {cancelling && <NodeModal onClose={() => setCancelling(false)} steps={[{ title: t("studio.personOpen.cancelTitle"),
      body: <><p>{t("studio.personOpen.cancelBody")}</p>{refused && <p role="alert" className="mt-3 text-[13px] text-danger">{refused}</p>}</>,
      foot: <button type="button" className="ui-button ui-button-primary" disabled={busy} onClick={cancel}>{t("studio.personOpen.cancelYes")}</button> }]} />}
    {dialog}
  </Group>;
}
