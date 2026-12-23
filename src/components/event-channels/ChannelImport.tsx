import { useId, useRef, useState } from "react";
import { Upload } from "lucide-react";

import { FLOW_MAX_BYTES, type FlowDocument, type FlowProblem } from "../../../shared/event-channel";
import type { ChannelFileConflict, ChannelLack, ChannelView } from "../../../shared/event-channel-view";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { FIELD_EDGE } from "@/components/SettingsPrimitives";
import { lackText, serverText } from "@/lib/event-channels";
import { problemText } from "@/lib/flow-words";
import { t } from "@/lib/i18n";
import { api } from "@/state/store";
import { fileWords, type FileWords, problemLine } from "./file-words";

interface ChannelImportProps {
  /** The channel the file updates; without one, it makes a new one. */
  channel?: Pick<ChannelView, "id" | "name" | "revision">;
  /** A bot the person does not see has no name to give, and its id is never shown. */
  botName: (id: string) => string;
  onImported: (channel: ChannelView) => void;
}
interface Asked { file: string; revision?: number; conflict: ChannelFileConflict; words: FileWords | null }
type Wrong = { says?: string; lines: string[] };

/** A flow's steps for naming them; null for a file that is no flow, which the server says better. */
function flowIn(file: string): FlowDocument | null {
  try { const flow = JSON.parse(file.replace(/^\uFEFF/, "")) as FlowDocument; return Array.isArray(flow?.nodes) ? flow : null; } catch { return null; }
}

/** A file into a channel. Nothing is written before the person has read all the server says it would do. */
export function ChannelImport({ channel, botName, onImported }: ChannelImportProps) {
  const [busy, setBusy] = useState(false), [asked, setAsked] = useState<Asked | null>(null), [wrong, setWrong] = useState<Wrong | null>(null);
  const input = useRef<HTMLInputElement>(null), button = useRef<HTMLButtonElement>(null), running = useRef(false);

  async function send(file: string, revision: number | undefined, confirmed: boolean) {
    if (running.current) return;
    running.current = true;
    setBusy(true); setWrong(null);
    try {
      const body = JSON.stringify({ ...(channel ? { revision } : {}), file, ...(confirmed ? { confirmed } : {}) });
      const made = await api<{ channel: ChannelView }>(channel ? `/api/event-channels/${channel.id}/file` : "/api/event-channels/file", { method: channel ? "PUT" : "POST", body });
      setAsked(null);
      onImported(made.channel);
    } catch (cause) {
      const { status, body, message } = cause as { status?: number; body?: Partial<ChannelFileConflict> & { lacks?: ChannelLack[]; revision?: number; problems?: FlowProblem[] }; message?: string };
      const flow = flowIn(file), words = flow && (body?.texts || body?.problems) ? await fileWords(flow) : null;
      setAsked(status === 409 && body?.texts && !confirmed ? { file, revision, conflict: body as ChannelFileConflict, words } : null);
      if (status === 409 && body?.texts && !confirmed) return;
      if (body?.lacks) setWrong({ says: t("eventChannels.file.lacks"), lines: [...new Set(body.lacks.map((lack) => lackText(lack, botName)))] });
      else if (status === 409) setWrong({ lines: [t("eventChannels.file.changed")] });
      else if (!flow && body?.problems?.some(({ code }) => code === "shape")) setWrong({ lines: [t("eventChannels.file.notFlow")] });
      else if (body?.problems?.length) setWrong({ lines: body.problems.map((one) => problemLine(one, words)) });
      else setWrong({ lines: [message || t("eventChannels.file.failed")] });
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  async function choose(file: File | undefined) {
    // The same file may be chosen again, after it was fixed.
    if (input.current) input.current.value = "";
    if (!file) return;
    if (file.size > FLOW_MAX_BYTES) { setWrong({ lines: [problemText({ code: "too-big", message: "" })] }); return; }
    const text = await file.text().catch(() => null);
    if (text === null) setWrong({ lines: [t("eventChannels.file.failed")] });
    else await send(text, channel?.revision, false);
  }

  return (
    <div className="space-y-1.5">
      <input ref={input} type="file" accept=".json,application/json" hidden aria-hidden="true" tabIndex={-1} onChange={(event) => void choose(event.target.files?.[0])} />
      <button ref={button} type="button" aria-disabled={busy} onClick={() => { if (!busy) input.current?.click(); }} className="ui-button ui-button-md"><Upload size={14} aria-hidden="true" />{t(channel ? "eventChannels.file.update" : "eventChannels.file.import")}</button>
      {wrong && <div role="alert" className="text-[13px] text-ink">
        {wrong.says && <p className="font-medium">{wrong.says}</p>}
        {wrong.lines.map((one, index) => <p key={index} className="break-words">{one}</p>)}
      </div>}
      <ConfirmDialog open={asked !== null} tone="neutral" pending={busy} returnFocusRef={button}
        title={channel ? t("eventChannels.file.update.title", { name: channel.name }) : t("eventChannels.file.new.title")} confirmLabel={t(channel ? "eventChannels.file.update.confirm" : "eventChannels.file.new.confirm")}
        onCancel={() => setAsked(null)} onConfirm={() => { if (asked) void send(asked.file, asked.revision, true); }}
        body={asked && <Says {...asked} fresh={!channel} botName={botName} />} />
    </div>
  );
}

function Says({ conflict: { confirm, texts, otherFlow, leaving }, words, fresh, botName }: Asked & { fresh: boolean; botName: (id: string) => string }) {
  const id = useId(), phrases = confirm ? [...confirm.says, ...confirm.asks].flatMap((one) => serverText(one) ?? []) : [];
  const gone = [...new Set(leaving.flatMap(({ bots, team, name }) => (team ? [name ?? team] : (bots ?? []).map(botName))))];
  return (
    <span className="block max-h-[55vh] space-y-2 overflow-y-auto pe-1">
      {otherFlow && <span className="block break-words font-medium text-ink">{otherFlow.from.name === otherFlow.to.name ? t("eventChannels.file.otherSameName", { name: otherFlow.to.name }) : t("eventChannels.file.other", { from: otherFlow.from.name, to: otherFlow.to.name })}</span>}
      <span className="block">{t(fresh ? "eventChannels.file.new.about" : "eventChannels.file.update.about")}</span>
      {phrases.map((phrase, index) => <span key={index} className="block break-words text-ink">{phrase}</span>)}
      {gone.length > 0 && <span className="block">{t("eventChannels.file.leaving")}{gone.map((name) => <span key={name} className="block break-words text-ink">{name}</span>)}</span>}
      {texts.length > 0 && <span className="block">{t("eventChannels.file.texts")}</span>}
      {texts.map(({ node, option, text }, index) => (
        <span key={index} className="block">
          <label htmlFor={`${id}-${index}`} className="block break-words text-ink">{words ? `${words.step(node)}: ${words.option(node, option)}` : `${node}: ${option}`}</label>
          {/* A field, for the keyboard to reach and scroll a long one. */}
          <textarea id={`${id}-${index}`} readOnly dir="auto" rows={Math.min(8, text.split("\n").length + Math.ceil(text.length / 60))} value={text} className={`mt-1 block w-full resize-y rounded-lg ${FIELD_EDGE} bg-app px-2 py-1.5 text-[13px] leading-[18px] text-ink outline-none focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-focus`} />
        </span>
      ))}
    </span>
  );
}
