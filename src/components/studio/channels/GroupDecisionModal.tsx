import { useState } from "react";
import { t } from "@/lib/i18n";
import { mcpServersForBot, useMcpServers } from "@/lib/mcp-servers";
import { applyChange, previewChange, type GroupOperation } from "@/lib/studio/change-api";
import { useStoreSelector } from "@/state/store-select";
import type { StudioPreview } from "../../../../shared/studio";
import { GROUP_MARKS, GROUP_MODES, WHOLE_READS, type GroupMark, type GroupMode, type MessengerGroupView, type MessengerView } from "../../../../shared/messengers";
import { TextField } from "../../TextField";
import { NodeModal } from "../open/NodeModal";
import { PreviewBody } from "../PreviewBody";

const BUTTON = "ui-button ui-button-sm touch:min-h-11";
const NOTE = "text-[12px] leading-4 text-ink-secondary";
const ROW = "flex items-start gap-2 py-1 touch:py-2";
const keyOf = (bot: string, connection: string) => JSON.stringify([bot, connection]);

/** Deciding on a group, in two steps: what is chosen, then what the server says it changes, and the yes to that. Of a group
 * with bots out of the reader's sight only the mode and the batch are sent, so that nothing unseen is taken away. */
export function GroupDecisionModal({ channel, group, botName, changed, onClose }: {
  channel: MessengerView; group: MessengerGroupView & { hidden?: true }; botName: (id: string) => string; changed: () => void; onClose: () => void;
}) {
  const stored = useStoreSelector((state) => state.bots), { servers } = useMcpServers();
  const linked = channel.groupBots ?? [];
  const [chosen, setChosen] = useState<string[]>(() => (group.bots.length ? group.bots : linked.filter((one) => !one.why).slice(0, 1).map((one) => one.bot)));
  const [mode, setMode] = useState<GroupMode>(group.mode ?? "called");
  const [marks, setMarks] = useState<Record<string, GroupMark | "none">>(() => Object.fromEntries(group.tools.map((tool) => [keyOf(tool.bot, tool.connection), tool.mark])));
  const [size, setSize] = useState(String(group.batch.size)), [minutes, setMinutes] = useState(String(group.batch.minutes));
  const [asked, setAsked] = useState<{ operation: GroupOperation; preview: StudioPreview | null; error?: string } | null>(null), [busy, setBusy] = useState(false);
  const activates = group.state !== "active";

  const connectionsOf = (bot: string) => {
    const own = mcpServersForBot(servers ?? [], stored.find((one) => one.id === bot)?.mcpServers, bot).map((server) => server.name);
    return [...new Set([...own, ...group.tools.filter((tool) => tool.bot === bot).map((tool) => tool.connection)])];
  };
  const operation = (): GroupOperation => {
    const tools = chosen.flatMap((bot) => connectionsOf(bot).flatMap((connection) => {
      const mark = marks[keyOf(bot, connection)];
      return mark && mark !== "none" ? [{ bot, connection, mark }] : [];
    }));
    const batch = mode === "called" ? {} : { batch: { size: Number(size), minutes: Number(minutes) } };
    const of = { group: group.id, revision: group.revision };
    if (activates) return { op: "activate_messenger_group", ...of, mode, bots: chosen, tools, ...batch };
    return { op: "change_messenger_group", ...of, mode, ...(group.hidden ? {} : { bots: chosen, tools }), ...batch };
  };

  async function see() {
    const wanted = operation();
    setAsked({ operation: wanted, preview: null });
    const answer = await previewChange(wanted);
    setAsked(answer.ok ? { operation: wanted, preview: answer.data } : { operation: wanted, preview: null, error: answer.message });
  }
  async function yes() {
    if (!asked?.preview || busy) return;
    setBusy(true);
    const answer = await applyChange(asked.operation, asked.preview.mark);
    setBusy(false);
    if (answer.ok) { changed(); onClose(); } else setAsked({ ...asked, preview: null, error: answer.message });
  }
  // Activating sends every bot and mark, which is not for who cannot see them all.
  const blocked = activates && group.hidden;
  const title = t(activates ? "studio.groups.authorizeTitle" : "studio.groups.changeTitle");

  const choose = <>
    <p className={`break-words ${NOTE}`}>{t("studio.groups.outsiderName")} <bdi className="text-ink">{group.name ?? t("studio.groups.unnamed")}</bdi></p>
    {group.hidden ? <p className="mt-2 rounded-lg border border-hairline bg-inset p-2">{t(activates ? "studio.groups.hiddenActivate" : "studio.groups.hidden")}</p>
      : <fieldset className="mt-3"><legend className="font-semibold">{t("studio.groups.fact.bots")}</legend>
        {linked.map(({ bot, why }) => <label key={bot} className={ROW}>
          <input type="checkbox" className="mt-0.5" disabled={Boolean(why)} checked={chosen.includes(bot)} onChange={() => setChosen((held) => (held.includes(bot) ? held.filter((one) => one !== bot) : [...held, bot]))} />
          <span className={why ? "text-ink-secondary" : ""}><bdi>{botName(bot)}</bdi>{why && <span className="block text-[12px]">{t(`studio.groups.why.${why}`)}</span>}</span>
        </label>)}
        <p className={NOTE}>{t("studio.groups.first")}</p>
      </fieldset>}
    <fieldset className="mt-3"><legend className="font-semibold">{t("studio.groups.fact.mode")}</legend>
      {GROUP_MODES.map((one) => {
        const off = one !== "called" && !WHOLE_READS;
        return <label key={one} className={ROW}>
          <input type="radio" name="group-mode" className="mt-0.5" disabled={off} checked={mode === one} onChange={() => setMode(one)} />
          <span>{t(`studio.groups.mode.${one}`)}<span className="block text-[12px] text-ink-secondary">{off ? t("studio.groups.notYet") : t(`studio.groups.does.${one}`)}</span></span>
        </label>;
      })}
    </fieldset>
    <ul className={`mt-3 list-disc ps-4 ${NOTE}`}>{(["warnBackups", "warnRepeat", "warnCommon"] as const).map((one) => <li key={one}>{t(`studio.groups.${one}`)}</li>)}</ul>
    {!group.hidden && chosen.map((bot, nth) => connectionsOf(bot).map((connection, at) => <fieldset key={keyOf(bot, connection)} className="mt-3">
      <legend className="font-semibold"><bdi>{t("studio.groups.connectionOf", { connection, bot: botName(bot) })}</bdi></legend>
      {(["none", ...GROUP_MARKS] as const).map((mark) => <label key={mark} className={ROW}>
        <input type="radio" name={`group-mark-${nth}-${at}`} className="mt-0.5" checked={(marks[keyOf(bot, connection)] ?? "none") === mark} onChange={() => setMarks((held) => ({ ...held, [keyOf(bot, connection)]: mark }))} />
        <span>{`${connection} · ${t(`studio.groups.mark.${mark}`)}`}</span>
      </label>)}
    </fieldset>))}
    {mode !== "called" && <div className="mt-3 flex flex-wrap gap-3">
      <TextField label={t("studio.groups.batchSize")} value={size} onChange={setSize} />
      <TextField label={t("studio.groups.batchMinutes")} value={minutes} onChange={setMinutes} />
    </div>}
  </>;

  const steps = [{
    title, body: choose,
    foot: <>
      <button type="button" className={BUTTON} onClick={onClose}>{t("common.cancel")}</button>
      <button type="button" className={`${BUTTON} ui-button-primary`} disabled={blocked || (!group.hidden && chosen.length === 0)} onClick={() => void see()}>{t("studio.groups.see")}</button>
    </>,
  }, ...(asked ? [{
    title,
    body: <>{!asked.error && <PreviewBody preview={asked.preview} />}{asked.error && <p role="alert" className="text-[13px] text-warning">{asked.error} {t("studio.groups.nothingApplied")}</p>}</>,
    foot: <>
      <button type="button" className={BUTTON} onClick={() => setAsked(null)}>{t("studio.step.back")}</button>
      {asked.error ? <button type="button" className={BUTTON} onClick={onClose}>{t("common.close")}</button>
        : <button type="button" className={`${BUTTON} ui-button-primary`} disabled={busy || !asked.preview} onClick={() => void yes()}>{t(activates ? "studio.groups.authorizeYes" : "studio.groups.changeYes")}</button>}
    </>,
  }] : [])];
  return <NodeModal steps={steps} onBack={() => setAsked(null)} onClose={onClose} />;
}
