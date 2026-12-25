import { useEffect, useMemo, useRef, useState } from "react";
import { FlaskConical, Settings2, Undo2, X } from "lucide-react";

import type { ChannelCatalog } from "../../../shared/event-channel";
import { NEW_CHANNEL } from "../../../shared/event-channel-edits";
import type { ChannelConfirmation, ChannelDetail, ChannelTestedEvent, ChannelView } from "../../../shared/event-channel-view";
import { Segmented } from "@/components/SettingsPrimitives";
import { ToolPage, ToolPageActions, ToolPageHeader } from "@/components/ToolPageShell";
import { useViewerEmail } from "@/lib/default-bot";
import { useCan } from "@/lib/use-permission";
import { lackText } from "@/lib/event-channels";
import { nodeById } from "@/lib/flow-links";
import { slotNames } from "@/lib/flow-words";
import { t } from "@/lib/i18n";
import { PANEL_BESIDE_BOARD, STEP_AND_PANEL_FIT, useMediaQuery } from "@/lib/use-media-query";
import { useFlowDraft } from "@/state/flow-draft";
import { api } from "@/state/store";
import { ChannelConfirm } from "./ChannelConfirm";
import { ChannelOptions } from "./ChannelOptions";
import type { StepForm } from "./controls/control";
import { DraftNotice } from "./DraftNotice";
import { CHANNEL_TITLE } from "./field";
import { FlowCanvas } from "./FlowCanvas";
import { FlowList } from "./FlowList";
import { FlowTest } from "./FlowTest";
import { NodePanel } from "./NodePanel";
import { SlotNames } from "./slot-names";

export interface FlowEditorProps {
  /** Null for a channel not created yet. */
  channel: string | null;
  bots: StepForm["bots"];
  teams: StepForm["teams"];
  groups: StepForm["groups"];
  /** Just created here: it is said, and the keyboard goes on from the name. */
  created?: boolean;
  /** Opens with the test open, as it was when the channel was created. */
  testing?: boolean;
  onClose: () => void;
  /** `testing`: whether the test was open, be it under a step's panel. */
  onSaved: (channel: ChannelView, testing: boolean) => void;
}

/** A channel's flow, open to be changed: as a board or as a list, with one step's panel beside it. */
export function FlowEditor(props: FlowEditorProps) {
  const { channel, onClose } = props, [read, setRead] = useState<{ catalog: ChannelCatalog; saved: ChannelDetail | null } | null>(null), [error, setError] = useState<string | null>(null), [again, setAgain] = useState(0);
  useEffect(() => {
    let current = true;
    setError(null);
    Promise.all([api<ChannelCatalog>("/api/event-channels/catalog"), channel === null ? null : api<ChannelDetail>(`/api/event-channels/${channel}`)])
      .then(([catalog, saved]) => { if (current) setRead({ catalog, saved }); }, (cause: Error) => { if (current) setError(cause.message || t("eventChannels.failed")); });
    return () => { current = false; };
  }, [channel, again]);
  // The draft and the places of the steps are kept under who edits.
  const person = useViewerEmail();
  if (read && person) return <Editor {...props} {...read} person={person} />;
  return (
    <div className="flex h-full flex-1 flex-col items-center justify-center gap-3 text-[13px] text-ink-secondary">
      {error ? <><p role="alert" className="text-danger">{error}</p><div className="flex gap-2"><button type="button" onClick={onClose} className="ui-button ui-button-sm">{t("eventChannels.edit.back")}</button><button type="button" onClick={() => setAgain(again + 1)} className="ui-button ui-button-sm">{t("common.tryAgain")}</button></div></> : <p role="status">{t("eventChannels.edit.loading")}</p>}
    </div>
  );
}

/** Beside the flow where there is room, over it where there is not. */
const SIDE = "absolute inset-y-0 end-0 z-30 flex shadow-2xl [&[hidden]]:hidden lg:static lg:shadow-none";
type Notice = { tone: "done" | "wrong"; text: string; list?: string[] };

function Editor({ person, channel, bots, teams: offered, groups: given, catalog, saved, created, testing: opensTesting = false, onClose, onSaved }: FlowEditorProps & { person: string; catalog: ChannelCatalog; saved: ChannelDetail | null }) {
  const draft = useFlowDraft(person, channel, saved), { content, problems, changes, saving, refused } = draft, readOnly = saved !== null && !saved.channel.canChange, onEdit = readOnly ? undefined : draft.edit;
  const [step, setStep] = useState<string | null>(null), [options, setOptions] = useState(false), [asked, setAsked] = useState<ChannelConfirmation | null>(null), [last, setNotice] = useState<Notice | null>(null), notice = last?.tone === "done" && changes > 0 ? null : last;
  const wide = useMediaQuery(STEP_AND_PANEL_FIT, true), [view, setView] = useState<"board" | "list">("board"), board = wide && view === "board", beside = useMediaQuery(PANEL_BESIDE_BOARD, true);
  const nameOf = (id: string) => bots.find((bot) => bot.id === id)?.name ?? t("eventChannels.edit.otherBot");
  // The channel's own are named too, where this person is offered none.
  const teams = useMemo(() => [...new Map([...(saved?.channel.slots ?? []).flatMap(({ team, name }) => (team && name ? [{ key: team, name }] : [])), ...offered].map((one) => [one.key, one])).values()], [saved, offered]);
  const groups = useMemo(() => [...new Map([...(saved?.channel.unit ? [saved.channel.unit] : []), ...(saved?.channel.slots ?? []).flatMap(({ unit, name }) => (unit && name ? [{ id: unit, name }] : [])), ...given].map((one) => [one.id, one])).values()], [saved, given]);
  // On the organisation's channel only whoever manages every bot puts a group.
  const manages = useCan("bots.manage") !== false, offers = manages || content.unit !== undefined;
  const who = useMemo(() => slotNames(content.slots, nameOf, (key) => t("eventChannels.edit.department", { name: teams.find((one) => one.key === key)?.name ?? key }), (id) => t("eventChannels.edit.group", { name: groups.find((one) => one.id === id)?.name ?? id })), [content.slots, bots, teams, groups]);
  const [testing, setTesting] = useState(opensTesting), [tested, setTested] = useState<ChannelTestedEvent | null>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  useEffect(() => { if (created) { setNotice({ tone: "done", text: t("eventChannels.edit.saved") }); nameInput.current?.focus({ preventScroll: true }); } }, [created]);
  const main = useRef<HTMLDivElement>(null), saveButton = useRef<HTMLButtonElement>(null), node = step === null ? undefined : nodeById(content.flow, step), untouched = channel === null && content.flow.name === NEW_CHANNEL.flow.name;
  const open = (next: string | null) => { setOptions(false); setStep(next); };
  const close = () => { const from = step; setStep(null); setOptions(false); if (from !== null) main.current?.querySelector<HTMLElement>(`[data-flow-open="${CSS.escape(from)}"]`)?.focus({ preventScroll: true }); };
  const rename = (name: string) => draft.edit({ channel: { name: name.slice(0, 80) } });

  const save = async (confirmed = false) => {
    setNotice(null);
    if (untouched) rename(t("eventChannels.edit.newName"));
    const outcome = await draft.save(confirmed);
    setAsked(outcome.is === "confirm" ? outcome.confirmation : null);
    if (outcome.is === "saved") { setNotice({ tone: "done", text: t("eventChannels.edit.saved") }); onSaved(outcome.channel, testing); }
    else if (outcome.is === "moved") setNotice({ tone: "wrong", text: t("eventChannels.edit.moved") });
    else if (outcome.is === "lacks") {
      setNotice({ tone: "wrong", text: t("eventChannels.edit.lacks"), list: [...new Set(outcome.lacks.map((lack) => lackText(lack, nameOf)))] });
    } else if (outcome.is === "failed") setNotice({ tone: "wrong", text: outcome.error });
    else if (outcome.is === "problems") {
      const first = outcome.problems.find((one) => one.node !== undefined && nodeById(content.flow, one.node));
      setNotice({ tone: "wrong", text: t("eventChannels.edit.fix") });
      if (first) open(first.node!);
    }
    if (outcome.is !== "confirm" && document.activeElement === document.body) saveButton.current?.focus();
  };
  const form: StepForm | null = node ? { catalog, content, node, bots, teams, groups: offers ? groups : [], problems, onEdit: draft.edit } : null;
  const panel = options ? <ChannelOptions form={{ catalog, content, node: { id: "", type: "" }, bots, teams, groups, problems, onEdit: draft.edit }} readOnly={readOnly} onClose={() => setOptions(false)} />
    : form && <NodePanel {...form} onEdit={onEdit} onOpen={open} onClose={close} />;
  const showTest = () => { const shown = testing && !panel; setStep(null); setOptions(false); setTesting(!shown); };
  return (
    <SlotNames value={who}><ToolPage label={t("eventChannels.edit.title")}>
      <ToolPageHeader backLabel={t("eventChannels.edit.back")} onBack={onClose}>
        <input ref={nameInput} type="text" dir="auto" value={untouched ? "" : content.flow.name} placeholder={t("eventChannels.edit.newName")} aria-label={t("eventChannels.edit.name")} readOnly={readOnly} maxLength={80} onChange={(event) => rename(event.target.value)}
          className={`min-w-32 flex-1 ${CHANNEL_TITLE}`} />
        <ToolPageActions>
        {wide && <Segmented label={t("eventChannels.edit.view")} value={view} onChange={setView} options={[{ value: "board", label: t("eventChannels.edit.board") }, { value: "list", label: t("eventChannels.edit.list") }]} />}
        <button type="button" aria-label={t("eventChannels.edit.options")} title={t("eventChannels.edit.options")} aria-pressed={options} onClick={() => { setStep(null); setOptions(!options); }} className="ui-icon-button ui-button-ghost"><Settings2 size={16} aria-hidden="true" /></button>
        {!readOnly && <>
          <button type="button" aria-label={t("eventChannels.edit.test")} title={t("eventChannels.edit.test")} aria-pressed={testing && !panel} onClick={showTest} className="ui-icon-button ui-button-ghost"><FlaskConical size={16} aria-hidden="true" /></button>
          <button type="button" disabled={!changes || saving} aria-label={t("eventChannels.edit.undo")} title={t("eventChannels.edit.undo")} onClick={draft.undo} className="ui-icon-button ui-button-ghost"><Undo2 size={16} aria-hidden="true" /></button>
          <button type="button" disabled={!changes || saving} onClick={() => { draft.discard(); setNotice(null); }} className="ui-button ui-button-md ui-button-ghost">{t("eventChannels.edit.discard")}</button>
          <button ref={saveButton} type="button" disabled={!changes || saving} onClick={() => void save()} className="ui-button ui-button-md ui-button-primary">{t("eventChannels.edit.save")}</button>
        </>}
        </ToolPageActions>
      </ToolPageHeader>
      <div role="status" className="empty:hidden">
        {(notice || refused.length > 0) && <p className={`border-b border-hairline/40 px-5 py-2 text-[13px] ${notice?.tone === "done" ? "text-ink-secondary" : "text-ink"}`}>{[notice?.text, refused.length > 0 ? t(refused.length === 1 ? "eventChannels.edit.refused.one" : "eventChannels.edit.refused.other", { count: refused.length }) : ""].filter(Boolean).join(" ")}</p>}
        {notice?.list && <ul className="list-disc space-y-0.5 border-b border-hairline/40 py-2 pe-5 ps-9 text-[13px] text-ink">{notice.list.map((text) => <li key={text} className="break-words">{text}</li>)}</ul>}
      </div>
      <div className="border-b border-hairline/40 px-5 py-2 has-[[data-draft-notice]:empty]:hidden"><DraftNotice draft={draft} /></div>
      <div ref={main} className="relative flex min-h-0 flex-1">
        <div className="min-h-0 min-w-0 flex-1">
          {board ? <FlowCanvas catalog={catalog} content={content} problems={problems} selected={step} onSelect={open} onEdit={onEdit} tested={tested} covered={!beside && (panel || testing) ? 380 : 0} person={person} channel={channel ?? "new"} />
            : <FlowList catalog={catalog} content={content} problems={problems} selected={step} onSelect={open} onEdit={onEdit} />}
        </div>
        {testing && <aside hidden={Boolean(panel)} aria-label={t("eventChannels.edit.test")} data-flow-testing="" className={`${SIDE} w-[min(380px,100vw)] flex-col border-s border-hairline/40 bg-panel`}>
          <div className="flex items-center gap-3 border-b border-hairline/40 px-5 py-4"><h2 className="min-w-0 flex-1 text-[15px] font-semibold text-ink">{t("eventChannels.edit.test")}</h2>
            <button type="button" onClick={() => setTesting(false)} aria-label={t("automations.panel.close")} className="ui-icon-button ui-button-ghost"><X size={16} aria-hidden="true" /></button></div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4"><FlowTest catalog={catalog} draft={draft} onTested={setTested} onOpen={open} /></div>
        </aside>}
        {panel && <div className={SIDE}>{panel}</div>}
      </div>
      <ChannelConfirm asked={asked} name={content.flow.name} confirmLabel={t("eventChannels.edit.save")} busy={saving} onCancel={() => { setAsked(null); saveButton.current?.focus(); }} onConfirm={() => void save(true)} />
    </ToolPage></SlotNames>
  );
}
