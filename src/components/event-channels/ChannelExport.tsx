import { useRef, useState } from "react";
import { Download } from "lucide-react";

import type { FlowProblem } from "../../../shared/event-channel";
import type { ChannelDetail, ChannelView } from "../../../shared/event-channel-view";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { t } from "@/lib/i18n";
import { serverFetch } from "@/lib/relay-server";
import { saveBlob } from "@/lib/save-blob";
import { api } from "@/state/store";
import { fileWords, problemLine } from "./file-words";

interface Ready { blob: Blob; name: string; lines: string[] }

/** The saved flow of a channel as a file. It says first which rules carry values, which whoever gets the file reads. */
export function ChannelExport({ channel, onChanged }: { channel: Pick<ChannelView, "id">; onChanged: () => void }) {
  const [busy, setBusy] = useState(false), [ready, setReady] = useState<Ready | null>(null), [errors, setErrors] = useState<string[]>([]), button = useRef<HTMLButtonElement>(null);
  const path = `/api/event-channels/${channel.id}`;

  async function run() {
    if (busy) return;
    setBusy(true); setErrors([]);
    try {
      // The file first, and kept: what is downloaded is what the warning was about, of the same revision.
      const both = async () => { const response = await serverFetch(`${path}/file`); return { response, ...await api<ChannelDetail>(path) }; };
      const apart = ({ response, channel: { revision } }: Awaited<ReturnType<typeof both>>) => response.ok && response.headers.get("x-channel-revision") !== String(revision);
      let got = await both();
      if (apart(got)) got = await both();
      if (apart(got)) { setErrors([t("eventChannels.changed")]); onChanged(); return; }
      const { response, flow, fileValues } = got, words = await fileWords(flow);
      if (!response.ok) {
        const { problems } = await response.json().catch(() => ({})) as { problems?: FlowProblem[] };
        setErrors(problems?.length ? problems.map((one) => problemLine(one, words)) : [t("eventChannels.file.failed")]);
        return;
      }
      const name = /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "")?.[1] ?? "channel.json";
      const file: Ready = { blob: await response.blob(), name, lines: fileValues.map(({ node, field, count, personal }) => {
        const line = t(count === 1 ? "eventChannels.file.values.one" : "eventChannels.file.values.other", { step: words.step(node), field, count });
        return personal ? t("eventChannels.file.values.personal", { line }) : line;
      }) };
      if (file.lines.length) setReady(file); else saveBlob(file.blob, file.name);
    } catch (cause) { setErrors([(cause as Error).message || t("eventChannels.file.failed")]); }
    finally { setBusy(false); }
  }

  return (
    <div className="space-y-1.5">
      <button ref={button} type="button" aria-disabled={busy} onClick={() => void run()} className="ui-button ui-button-md"><Download size={14} aria-hidden="true" />{t("eventChannels.file.export")}</button>
      {errors.length > 0 && <div role="alert" className="text-[13px] text-danger">{errors.map((one, index) => <p key={index} className="break-words">{one}</p>)}</div>}
      <ConfirmDialog open={ready !== null} title={t("eventChannels.file.values.title")} tone="neutral" confirmLabel={t("eventChannels.file.download")} returnFocusRef={button}
        onCancel={() => setReady(null)} onConfirm={() => { if (ready) saveBlob(ready.blob, ready.name); setReady(null); }}
        body={<>
          <span className="block">{t("eventChannels.file.values.about")}</span>
          <span className="mt-2 block max-h-[40vh] overflow-y-auto text-ink">{ready?.lines.map((line, index) => <span key={index} className="block break-words">{line}</span>)}</span>
        </>} />
    </div>
  );
}
