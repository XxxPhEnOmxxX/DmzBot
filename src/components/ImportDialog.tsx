import { useEffect, useId, useRef, useState } from "react";
import { useStoreDispatch } from "@/state/store-select";
import { FolderOpen, Loader2 } from "lucide-react";

import type { TemplateDetails } from "../../shared/share-card";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { addImport, addedLine, agreedOf, folderFiles, NOTHING_AGREED, previewImport, type Agreed, type ImportNeed, type ImportSource, type ImportTeam } from "@/lib/template-share";
import { CONNECTION_WORDS } from "@/lib/studio/in-words";
import { ApiError } from "@/state/api";

import { SETTINGS_INPUT } from "./SettingsPrimitives";
import { TemplateDetailsBody, TemplateModal } from "./TemplateCard";

/** Where a team lands and what of it is written there: the brief whole, and nothing ticked until the person ticks it. */
export function TeamChoice({ team, agreed, onChange, disabled }: { team: ImportTeam; agreed: Agreed; onChange: (next: Agreed) => void; disabled: boolean }) {
  const tick = (key: keyof Agreed, label: string) => (
    <label className="mt-2 flex items-start gap-2 text-[13px] leading-snug text-ink">
      <input type="checkbox" className="mt-0.5 shrink-0 accent-accent" checked={agreed[key]} disabled={disabled} onChange={(event) => onChange({ ...agreed, [key]: event.target.checked })} />
      <span dir="auto" className="min-w-0">{label}</span>
    </label>
  );
  return (
    <div data-import-team className="mb-4 border-b border-hairline/60 pb-4">
      <p className="text-[13px] leading-relaxed text-ink-secondary">{t(team.creates ? "templateImport.newGroup" : "templateImport.noGroup")}</p>
      {team.brief && <>
        <h3 className="mt-3 text-[13px] font-medium text-ink">{t("templateImport.brief")}</h3>
        <div data-import-brief dir="auto" tabIndex={0} className="mt-1.5 max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-xl border border-hairline/60 bg-inset px-3 py-2 text-[13px] leading-relaxed text-ink">{team.brief}</div>
        {team.creates ? tick("brief", t("templateImport.useBrief")) : <p className="mt-2 text-[12px] leading-4 text-ink-secondary">{t("templateImport.briefLeftOut")}</p>}
      </>}
      {team.creates && team.leader && tick("leader", t("templateImport.makeCoordinator", { name: team.leader.name }))}
    </div>
  );
}

/** What the file's bots ask to have connected, by our names, with one yes for the whole list, unticked. */
export function NeedsChoice({ needs, agreed, onChange, disabled }: { needs: ImportNeed[]; agreed: Agreed; onChange: (next: Agreed) => void; disabled: boolean }) {
  const title = useId(), note = useId();
  return (
    <div data-import-needs className="mb-4 border-b border-hairline/60 pb-4">
      <h3 id={title} className="text-[13px] font-medium text-ink">{t("templateImport.needs.title")}</h3>
      <ul aria-labelledby={title} className="mt-1.5 space-y-2">
        {needs.map((bot) => <li key={bot.agent} className="text-[13px] leading-snug">
          <span dir="auto" className="block break-words text-ink">{t("templateImport.needs.named", { name: bot.name.slice(0, 80) })}</span>
          <ul className="pl-3 text-ink-secondary">{bot.needs.map((item) => <li key={item}>{t(CONNECTION_WORDS[item])}</li>)}</ul>
        </li>)}
      </ul>
      <label className="mt-2 flex items-start gap-2 text-[13px] leading-snug text-ink">
        <input type="checkbox" className="mt-0.5 shrink-0 accent-accent" checked={agreed.needs} disabled={disabled} aria-describedby={note} onChange={(event) => onChange({ ...agreed, needs: event.target.checked })} />
        <span className="min-w-0">{t("templateImport.needs.connect")}</span>
      </label>
      <p id={note} className="mt-1.5 text-[12px] leading-4 text-ink-secondary">{t("templateImport.needs.note")}</p>
    </div>
  );
}

/** Import: paste a GitHub link or choose a folder, see what it brings, then Add. `onAdded` gets the line to show. */
export function ImportDialog({ initialUrl, onClose, onAdded }: { initialUrl?: string; onClose: () => void; onAdded: (line: string) => void }) {
  const dispatch = useStoreDispatch();
  const [url, setUrl] = useState(initialUrl ?? "");
  const [source, setSource] = useState<ImportSource | null>(null);
  const [details, setDetails] = useState<TemplateDetails | null>(null);
  const [team, setTeam] = useState<ImportTeam | null>(null);
  const [needs, setNeeds] = useState<ImportNeed[]>([]);
  const [agreed, setAgreed] = useState<Agreed>(NOTHING_AGREED);
  const [busy, setBusy] = useState<"preview" | "add" | null>(null);
  const [error, setError] = useState("");
  const folderInput = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const fieldId = useId();

  const preview = async (next: ImportSource) => {
    setBusy("preview");
    setError("");
    try {
      const read = await previewImport(next);
      setDetails(read.details);
      setTeam(read.team ?? null);
      setNeeds(read.needs ?? []);
      setAgreed(NOTHING_AGREED);
      setSource(next);
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : t("templateImport.failed"));
    } finally {
      setBusy(null);
    }
  };

  const previewRef = useRef(preview);
  previewRef.current = preview;
  useEffect(() => {
    if (initialUrl?.trim()) void previewRef.current({ url: initialUrl.trim() });
  }, [initialUrl]);

  const chooseFolder = () => folderInput.current?.click();

  const add = async () => {
    if (!source || busy) return;
    setBusy("add");
    setError("");
    try {
      onAdded(addedLine(await addImport(source, dispatch, agreedOf(team, agreed, needs))));
    } catch (cause) {
      // What was read is no longer what would be written: it is read again, with nothing ticked.
      if (cause instanceof ApiError && cause.status === 409) await preview(source);
      setError(cause instanceof Error && cause.message ? cause.message : t("templateImport.failed"));
    } finally {
      setBusy(null);
    }
  };

  const back = () => { setDetails(null); setTeam(null); setNeeds([]); setSource(null); setError(""); };
  const spinner = <Loader2 size={14} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />;

  return (
    <TemplateModal title={details ? details.name : t("templateImport.title")} labelledBy={titleId} onClose={() => { if (busy !== "add") onClose(); }}
      footer={details ? <>
        <button type="button" className="ui-button ui-button-md" onClick={back} disabled={busy !== null}>{t("templateImport.back")}</button>
        <button type="button" data-import-add className="ui-button ui-button-md ui-button-primary" onClick={() => void add()} disabled={busy !== null}>
          {busy === "add" && spinner}{t(busy === "add" ? "templateImport.adding" : "templateImport.add")}
        </button>
      </> : <button type="button" className="ui-button ui-button-md" onClick={onClose}>{t("common.cancel")}</button>}>
      {details ? <>
        {team && <TeamChoice team={team} agreed={agreed} onChange={setAgreed} disabled={busy !== null} />}
        {needs.length > 0 && <NeedsChoice needs={needs} agreed={agreed} onChange={setAgreed} disabled={busy !== null} />}
        <TemplateDetailsBody details={details} />
      </> : (
        <form data-import-form onSubmit={(event) => { event.preventDefault(); if (url.trim()) void preview({ url: url.trim() }); }}>
          <label htmlFor={fieldId} className="text-[13px] font-medium text-ink">{t("templateImport.linkLabel")}</label>
          <div className="mt-1.5 flex gap-2">
            <input id={fieldId} dir="auto" autoFocus value={url} onChange={(event) => setUrl(event.target.value)} inputMode="url" spellCheck={false}
              className={cn(SETTINGS_INPUT, "min-w-0 flex-1")} />
            <button type="submit" className="ui-button ui-button-md" disabled={!url.trim() || busy !== null}>
              {busy === "preview" && spinner}{t("templateImport.open")}
            </button>
          </div>
          <div className="mt-3 flex items-center gap-2 text-[13px] text-ink-secondary">
            <span>{t("templateImport.or")}</span>
            <button type="button" data-import-folder className="ui-button ui-button-md" onClick={() => void chooseFolder()} disabled={busy !== null}>
              <FolderOpen size={14} aria-hidden="true" />{t("templateImport.chooseFolder")}
            </button>
          </div>
          <input ref={folderInput} type="file" hidden multiple {...{ webkitdirectory: "" }} onChange={(event) => {
            const files = event.currentTarget.files;
            if (!files?.length) return;
            void folderFiles(files).then((read) => preview({ files: read }), (cause: unknown) => setError(cause instanceof Error ? cause.message : t("templateImport.failed")));
            event.currentTarget.value = "";
          }} />
        </form>
      )}
      {error && <p role="alert" dir="auto" className="mt-3 text-[13px] text-danger">{error}</p>}
    </TemplateModal>
  );
}
