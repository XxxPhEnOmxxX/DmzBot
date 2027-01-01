import { useState, type ReactNode } from "react";
import { CircleAlert } from "lucide-react";
import { openBotSettings } from "@/components/bot-panel/panel-link";
import { Segmented } from "@/components/bot-panel/rows";
import { myDefaultBot, DEFAULT_BOT_NAME, useViewerEmail } from "@/lib/default-bot";
import { t } from "@/lib/i18n";
import { useBotConnections } from "@/lib/studio/use-bot-connections";
import type { LinkOperation, LinkTerms } from "@/lib/studio/link-drag";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { MovePreview } from "./MovePreview";
import type { Asking } from "./use-studio-changes";

const CAN = ["ask", "work", "notify"] as const;
const WORDS = { ask: "agentLinks.can.ask", work: "agentLinks.can.work", notify: "agentLinks.can.notify" } as const;
const numberOf = (value: string, most: number) => (/^\d+$/.test(value) && Number(value) >= 1 && Number(value) <= most ? Number(value) : undefined);

type Words = Pick<Asking, "preview" | "error" | "sending"> & { from: string; to: string; operation: LinkOperation; onTerms: (terms: LinkTerms) => void; onApply: () => void; onCancel: () => void };

/** From one's own node the line may also be asked as anyone asks it: in chat, with one's own bot. That is chosen first,
 * so the administration's is never made by mistake. */
function AskOrAdminister(props: Words) {
  const [how, setHow] = useState<"ask" | "administration">("ask");
  const viewer = useViewerEmail(), bot = useStoreSelector((state) => myDefaultBot(state.bots, viewer)), dispatch = useStoreDispatch();
  const choice = <Segmented label={t("studio.link.how")} attr="data-link-how" value={how} onChange={setHow} options={[
    { value: "ask", label: t("studio.link.how.ask") }, { value: "administration", label: t("studio.link.how.administration") },
  ]} />;
  if (how === "administration") return <Administered {...props}><div className="mt-3">{choice}</div></Administered>;
  const open = () => { if (bot) dispatch({ type: "select", id: bot.id }); props.onCancel(); };
  return <MovePreview plain title={t("studio.link.ask", { from: props.from, to: props.to })} applyLabel={t("studio.link.openChat")} name={props.from} to={props.to}
    preview={props.preview} error={undefined} sending={props.sending} onApply={open} onCancel={props.onCancel}>
    <div className="mt-3 flex flex-col gap-2">{choice}
      <p className="text-[13px] leading-[18px] text-ink-secondary">{t("studio.link.askThrough", { bot: bot?.name ?? DEFAULT_BOT_NAME, to: props.to })}</p>
    </div>
  </MovePreview>;
}

/** A link asked for on the map: what it would let through, and the terms it is asked with. Nothing here releases anything. */
export function LinkPreview({ mayAsk, ...props }: Words & { mayAsk?: boolean }) {
  return mayAsk ? <AskOrAdminister {...props} /> : <Administered {...props} />;
}

/** Who asks cannot send over the link without “Teamwork” (G23): said, with the way to that connection's switch on their bot's
 * card where this person may turn it on. */
function CannotSend({ bot, from, onCancel }: { bot: string; from: string; onCancel: () => void }) {
  const listed = useStoreSelector((state) => state.bots.some((one) => one.id === bot));
  return <p data-link-cannot-send className="mt-2 flex flex-wrap items-center gap-x-2 text-[13px] leading-[18px] text-ink-secondary">
    <CircleAlert size={14} aria-hidden className="shrink-0 text-warning" />
    <span className="min-w-0 break-words">{t("studio.link.noTeamwork", { from, connection: t("botAccess.capabilities.teamwork") })}</span>
    {listed && <Connect bot={bot} onCancel={onCancel} />}
  </p>;
}

function Connect({ bot, onCancel }: { bot: string; onCancel: () => void }) {
  const { answer } = useBotConnections(bot, true, ""), dispatch = useStoreDispatch();
  // Unread (or refused to who does not configure the bot) offers nothing.
  if (!answer || answer === "failed" || !answer.items.some(({ id, can }) => id === "teamwork" && can)) return null;
  return <button type="button" onClick={() => { openBotSettings(dispatch, "access", { botId: bot, page: "connections" }); onCancel(); }} className="relative rounded-sm font-medium text-accent-text hover:underline touch:before:absolute touch:before:-inset-3">{t("studio.link.connect")}</button>;
}

function Administered({ from, to, operation, preview, error, sending, onTerms, onApply, onCancel, children }: Words & { children?: ReactNode }) {
  // Between two people's own agents there is only telling and asking, and it begins with telling (U5).
  const people = operation.from.kind === "person" && operation.to.kind === "person";
  const can = operation.can ?? [people ? "notify" : "ask"], offered = people ? CAN.filter((one) => one !== "work") : CAN, units = operation.from.kind === "group" && operation.to.kind === "group";
  const box = (label: string, checked: boolean, onChange: (checked: boolean) => void) => <label className="flex min-h-8 items-center gap-2 text-[13px] leading-[18px] touch:min-h-10">
    <input type="checkbox" checked={checked} disabled={sending} onChange={(event) => onChange(event.target.checked)} />{label}
  </label>;
  const number = (label: string, empty: string, value: number | undefined, most: number, set: (value: number | undefined) => void) => <label className="flex min-w-0 flex-1 flex-col gap-1 text-[13px] leading-[18px]">
    {label}<input inputMode="numeric" placeholder={empty} defaultValue={value ?? ""} disabled={sending} onBlur={(event) => { const next = numberOf(event.target.value, most); if (next !== value) set(next); }}
      onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }} className="w-full rounded-lg border border-hairline bg-inset px-2.5 py-1.5 text-[13px] outline-none focus-visible:outline-2 focus-visible:outline-focus" />
  </label>;
  return <MovePreview tall title={t("studio.link.ask", { from, to })} applyLabel={t("studio.link.make")} name={from} to={to} preview={preview} error={error} sending={sending} onApply={onApply} onCancel={onCancel}>
    {preview?.warnings?.map(({ code, bot }) => code === "no-teamwork" && bot && <CannotSend key={bot} bot={bot} from={from} onCancel={onCancel} />)}
    {children}
    <fieldset className="mt-3 flex flex-col gap-2">
      <legend className="text-[13px] font-medium leading-[18px]">{t("agentLinks.limitCan")}</legend>
      <div className="flex flex-wrap gap-x-4">{offered.map((one) => <span key={one}>{box(t(WORDS[one]), can.includes(one), (checked) => {
        const next = CAN.filter((each) => (each === one ? checked : can.includes(each)));
        // A link that lets nothing through is none.
        if (next.length) onTerms({ can: next });
      })}</span>)}</div>
      <div className="flex items-end gap-3">
        {number(t("agentLinks.limitRounds"), t("studio.link.usualRounds"), operation.rounds, 100, (rounds) => onTerms({ rounds }))}
        {number(t("agentLinks.limitDays"), t("studio.link.noEnd"), operation.days, 3650, (days) => onTerms({ days }))}
      </div>
      {units && box(t("agentLinks.allBots"), operation.allBots === true, (allBots) => onTerms({ allBots }))}
      {box(t("studio.link.bothWays"), operation.bothWays === true, (bothWays) => onTerms({ bothWays }))}
    </fieldset>
  </MovePreview>;
}
