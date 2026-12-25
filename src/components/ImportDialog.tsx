import { useEffect, useId, useRef, useState } from "react";
import { useStoreDispatch } from "@/state/store-select";
import { FolderOpen, Loader2 } from "lucide-react";

import type { TemplateDetails } from "../../shared/share-card";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { addImport, addedLine, folderFiles, previewImport, type ImportSource, type ImportTeam } from "@/lib/template-share";

import { SETTINGS_INPUT } from "./SettingsPrimitives";
import { TemplateDetailsBody, TemplateModal } from "./TemplateCard";

type Agreed = { brief: boolean; leader: boolean };
const NOTHING: Agreed = { brief: false, leader: false };

/** Where a team lands and what of it is written there: the brief whole, and nothing ticked until the person ticks it. */
function TeamChoice({ team, agreed, onChange, disabled }: { team: ImportTeam; agreed: Agreed; onChange: (next: Agreed) => void; disabled: boolean }) {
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

/** Import: paste a GitHub link or choose a folder, see what it brings, then Add. `onAdded` gets the line to show. */
export function ImportDialog({ initialUrl, onClose, onAdded }: { initialUrl?: string; onClose: () => void; onAdded: (line: string) => void }) {
  const dispatch = useStoreDispatch();
  const [url, setUrl] = useState(initialUrl ?? "");
  const [source, setSource] = useState<ImportSource | null>(null);
  const [details, setDetails] = useState<TemplateDetails | null>(null);
  const [team, setTeam] = useState<ImportTeam | null>(null);
  const [agreed, setAgreed] = useState<Agreed>(NOTHING);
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
      setAgreed(NOTHING);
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
      onAdded(addedLine(await addImport(source, dispatch, {
        ...(agreed.brief && team?.brief ? { brief: team.brief } : {}),
        ...(agreed.leader && team?.leader ? { leader: team.leader.key } : {}),
      })));
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : t("templateImport.failed"));
    } finally {
      setBusy(null);
    }
  };

  const back = () => { setDetails(null); setTeam(null); setSource(null); setError(""); };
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
