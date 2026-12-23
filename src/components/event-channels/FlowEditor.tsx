import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Settings2, Undo2 } from "lucide-react";

import type { ChannelCatalog } from "../../../shared/event-channel";
import { NEW_CHANNEL } from "../../../shared/event-channel-edits";
import type { ChannelConfirmation, ChannelDetail, ChannelView } from "../../../shared/event-channel-view";
import { Segmented } from "@/components/SettingsPrimitives";
import { useViewerEmail } from "@/lib/default-bot";
import { nodeById } from "@/lib/flow-links";
import { t } from "@/lib/i18n";
import { SIDEBAR_INLINE, useMediaQuery } from "@/lib/use-media-query";
import { useFlowDraft } from "@/state/flow-draft";
import { api } from "@/state/store";
import { ChannelConfirm } from "./ChannelConfirm";
import { ChannelOptions } from "./ChannelOptions";
import type { StepForm } from "./controls/control";
import { FlowCanvas } from "./FlowCanvas";
import { FlowList } from "./FlowList";
import { NodePanel } from "./NodePanel";

export interface FlowEditorProps {
  /** Null for a channel not created yet. */
  channel: string | null;
  bots: StepForm["bots"];
  onClose: () => void;
  onSaved: (channel: ChannelView) => void;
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

type Notice = { tone: "done" | "wrong"; text: string };

function Editor({ person, channel, bots, catalog, saved, onClose, onSaved }: FlowEditorProps & { person: string; catalog: ChannelCatalog; saved: ChannelDetail | null }) {
  const draft = useFlowDraft(person, channel, saved), { content, problems, changes, saving, refused } = draft, readOnly = saved !== null && !saved.channel.canChange, onEdit = readOnly ? undefined : draft.edit;
  const [step, setStep] = useState<string | null>(null), [options, setOptions] = useState(false), [asked, setAsked] = useState<ChannelConfirmation | null>(null), [notice, setNotice] = useState<Notice | null>(null);
  const wide = useMediaQuery(SIDEBAR_INLINE, true), [view, setView] = useState<"board" | "list">("board"), board = wide && view === "board";
  const main = useRef<HTMLDivElement>(null), saveButton = useRef<HTMLButtonElement>(null), node = step === null ? undefined : nodeById(content.flow, step), untouched = channel === null && content.flow.name === NEW_CHANNEL.flow.name;
  const open = (next: string | null) => { setOptions(false); setStep(next); };
  const close = () => { const from = step; setStep(null); setOptions(false); if (from !== null) main.current?.querySelector<HTMLElement>(`[data-flow-open="${CSS.escape(from)}"]`)?.focus({ preventScroll: true }); };
  const rename = (name: string) => draft.edit({ channel: { name: name.slice(0, 80) } });

  const save = async (confirmed = false) => {
    setNotice(null);
    if (untouched) rename(t("eventChannels.edit.newName"));
    const outcome = await draft.save(confirmed);
    setAsked(outcome.is === "confirm" ? outcome.confirmation : null);
    if (outcome.is === "saved") { setNotice({ tone: "done", text: t("eventChannels.edit.saved") }); onSaved(outcome.channel); }
    else if (outcome.is === "moved") setNotice({ tone: "wrong", text: t("eventChannels.edit.moved") });
    else if (outcome.is === "failed") setNotice({ tone: "wrong", text: outcome.error });
    else if (outcome.is === "problems") {
      const first = outcome.problems.find((one) => one.node !== undefined && nodeById(content.flow, one.node));
      setNotice({ tone: "wrong", text: t("eventChannels.edit.fix") });
      if (first) open(first.node!);
    }
    if (outcome.is !== "confirm" && document.activeElement === document.body) saveButton.current?.focus();
  };
  const form: StepForm | null = node ? { catalog, content, node, bots, problems, onEdit: draft.edit } : null;
  const panel = options ? <ChannelOptions form={{ catalog, content, node: { id: "", type: "" }, bots, problems, onEdit: draft.edit }} readOnly={readOnly} onClose={() => setOptions(false)} />
    : form && <NodePanel {...form} onEdit={onEdit} onOpen={open} onClose={close} />;
  return (
    <section aria-label={t("eventChannels.edit.title")} data-flow-editor={channel ?? "new"} className="flex h-full min-h-0 min-w-0 flex-1 flex-col bg-app">
      <header className="flex flex-wrap items-center gap-2 border-b border-hairline/40 px-3 py-2">
        <button type="button" onClick={onClose} aria-label={t("eventChannels.edit.back")} className="ui-icon-button ui-button-ghost"><ArrowLeft size={16} aria-hidden="true" /></button>
        <input type="text" dir="auto" value={untouched ? "" : content.flow.name} placeholder={t("eventChannels.edit.newName")} aria-label={t("eventChannels.edit.name")} readOnly={readOnly} maxLength={80} onChange={(event) => rename(event.target.value)}
          className="h-8 min-w-32 flex-1 rounded-lg bg-transparent px-2 text-[15px] font-semibold text-ink outline-none placeholder:text-ink-tertiary hover:bg-ink/[0.04] focus-visible:outline-2 focus-visible:outline-focus" />
        {wide && <Segmented label={t("eventChannels.edit.view")} value={view} onChange={setView} options={[{ value: "board", label: t("eventChannels.edit.board") }, { value: "list", label: t("eventChannels.edit.list") }]} />}
        <button type="button" aria-label={t("eventChannels.edit.options")} title={t("eventChannels.edit.options")} aria-pressed={options} onClick={() => { setStep(null); setOptions(!options); }} className="ui-icon-button ui-button-ghost"><Settings2 size={16} aria-hidden="true" /></button>
        {!readOnly && <>
          <button type="button" disabled={!changes} aria-label={t("eventChannels.edit.undo")} title={t("eventChannels.edit.undo")} onClick={draft.undo} className="ui-icon-button ui-button-ghost"><Undo2 size={16} aria-hidden="true" /></button>
          <button type="button" disabled={!changes || saving} onClick={() => { draft.discard(); setNotice(null); }} className="ui-button ui-button-md ui-button-ghost">{t("eventChannels.edit.discard")}</button>
          <button ref={saveButton} type="button" disabled={!changes || saving} onClick={() => void save()} className="ui-button ui-button-md ui-button-primary">{t("eventChannels.edit.save")}</button>
        </>}
      </header>
      <div role="status" className="empty:hidden">
        {(notice || refused.length > 0) && <p className={`border-b border-hairline/40 px-5 py-2 text-[13px] ${notice?.tone === "done" ? "text-ink-secondary" : "text-ink"}`}>{[notice?.text, refused.length > 0 ? t(refused.length === 1 ? "eventChannels.edit.refused.one" : "eventChannels.edit.refused.other", { count: refused.length }) : ""].filter(Boolean).join(" ")}</p>}
      </div>
      <div ref={main} className="relative flex min-h-0 flex-1">
        <div className="min-h-0 min-w-0 flex-1">
          {board ? <FlowCanvas catalog={catalog} content={content} problems={problems} selected={step} onSelect={open} onEdit={onEdit} person={person} channel={channel ?? "new"} />
            : <FlowList catalog={catalog} content={content} problems={problems} selected={step} onSelect={open} onEdit={onEdit} />}
        </div>
        {panel && <div className="absolute inset-y-0 end-0 z-30 flex shadow-2xl lg:static lg:shadow-none">{panel}</div>}
      </div>
      <ChannelConfirm asked={asked} name={content.flow.name} confirmLabel={t("eventChannels.edit.save")} busy={saving} onCancel={() => { setAsked(null); saveButton.current?.focus(); }} onConfirm={() => void save(true)} />
    </section>
  );
}
