// Settings → Import & export → From your AI apps, in server mode (2026-12-17-17): the person's files are not on the
// server, so they upload a .zip, see what it holds and bring what they tick into their own bots.
import { Loader2 } from "lucide-react";
import { useState, type ReactNode } from "react";

import { t } from "@/lib/i18n";
import { importOutcome, setupUploadApi, sourceNames, type SetupUploadClient } from "@/lib/setup-import";
import type { LocaleKey } from "@/locales";
import type { SetupImportResult, SetupUploadPreview } from "../../shared/setup-import";

/** The server's own limit on an archive (server/setup-import-upload.ts), checked before it is read. */
const MAX_ZIP_BYTES = 24 * 1024 * 1024;

async function base64Of(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let text = "";
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(text);
}

type Tool = SetupUploadPreview["tools"][number];
const selectable = (tool: Tool) => tool.status === "new" && !tool.blocked;

/** Why a server cannot be brought in, or what to fill in again after. */
function toolNote(tool: Tool): string {
  if (tool.status !== "new") return t(`settings.importUpload.tool.${tool.status}` as LocaleKey);
  if (tool.blocked) return t(tool.blocked === "connectors" ? "settings.importUpload.blockedConnectors" : "settings.importUpload.blockedTrust");
  return tool.values.length ? t("settings.importUpload.refill", { names: tool.values.join(", ") }) : "";
}

function Tick({ label, note, checked, disabled, onChange }: { label: string; note?: string; checked: boolean; disabled: boolean; onChange: () => void }) {
  return (
    <label className={`flex items-start gap-2 py-1 ${disabled ? "cursor-default" : "cursor-pointer"}`}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={onChange} className="mt-0.5 size-4 shrink-0 cursor-[inherit] accent-[var(--color-accent)]" />
      <span className="flex min-w-0 flex-col">
        <span className="text-[13px] leading-5 break-words text-ink">{label}</span>
        {note && <span className="text-[12px] leading-4 break-words text-ink-secondary">{note}</span>}
      </span>
    </label>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="flex min-w-0 flex-col">
      <legend className="mb-1 text-[12px] font-medium text-ink-secondary">{title}</legend>
      {children}
    </fieldset>
  );
}

interface Found {
  zip: string;
  preview: SetupUploadPreview;
}

export function ServerAppsImport({ client = setupUploadApi }: { client?: SetupUploadClient }) {
  const [found, setFound] = useState<Found | null>(null);
  const [busy, setBusy] = useState<"reading" | "bringing" | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [result, setResult] = useState<SetupImportResult | null>(null);
  // What the person unticked: everything starts ticked, their bots included.
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const on = (key: string) => !off.has(key);
  const toggle = (key: string) => setOff((was) => {
    const next = new Set(was);
    if (!next.delete(key)) next.add(key);
    return next;
  });
  const failed = (cause: unknown) => setFailure(cause instanceof Error ? cause.message : t("onboarding.import.error"));

  const read = async (file: File) => {
    setFound(null);
    setResult(null);
    setFailure(null);
    setOff(new Set());
    if (file.size > MAX_ZIP_BYTES) return setFailure(t("serverError.setupImport.large"));
    setBusy("reading");
    try {
      const zip = await base64Of(file);
      setFound({ zip, preview: await client.preview(zip) });
    } catch (cause) {
      failed(cause);
    } finally {
      setBusy(null);
    }
  };

  const preview = found?.preview;
  const chosen = preview && {
    skills: preview.skills.map((skill) => skill.name).filter((name) => on(`skill:${name}`)),
    botIds: preview.bots.map((bot) => bot.id).filter((id) => on(`bot:${id}`)),
    tools: preview.tools.filter((tool) => selectable(tool) && on(`tool:${tool.name}`)).map((tool) => tool.name),
  };
  const nothing = preview && !preview.skills.length && !preview.tools.length && !preview.secret.length;
  const ready = Boolean(chosen && ((chosen.skills.length && chosen.botIds.length) || chosen.tools.length));

  const bring = async () => {
    if (!found || !chosen || !ready) return;
    setBusy("bringing");
    setFailure(null);
    try {
      setResult(await client.apply(found.zip, chosen));
      setFound(null);
    } catch (cause) {
      failed(cause);
    } finally {
      setBusy(null);
    }
  };

  const outcome = result && importOutcome(result);
  return (
    <div data-import-section="apps" className="flex flex-col gap-3 px-4 py-3">
      <div className="flex flex-col gap-0.5">
        <span className="text-[14px] leading-5 text-ink">{t("settings.import.appsTitle")}</span>
        <span className="text-[13px] leading-[18px] text-ink-secondary">{t("settings.importUpload.subtitle")}</span>
      </div>
      <label className="ui-button cursor-pointer self-start focus-within:ring-2 focus-within:ring-accent">
        {t("settings.importUpload.choose")}
        <input type="file" accept=".zip,application/zip" className="sr-only" disabled={busy !== null}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void read(file);
          }} />
      </label>
      {busy === "reading" && <p className="flex items-center gap-2 text-[13px] text-ink-secondary"><Loader2 size={14} className="animate-spin" />{t("settings.importUpload.reading")}</p>}
      {failure && <p role="alert" className="text-[13px] text-danger">{failure}</p>}
      {nothing && <p className="text-[13px] text-ink-secondary">{t("settings.import.appsNothing")}</p>}
      {preview && !nothing && (
        <>
          {preview.skills.length > 0 && (
            <Group title={t("onboarding.import.skills")}>
              {preview.skills.map((skill) => (
                <Tick key={skill.name} label={skill.name} checked={on(`skill:${skill.name}`)} disabled={busy !== null} onChange={() => toggle(`skill:${skill.name}`)}
                  note={[sourceNames([skill.source]), ...(skill.warnings.length ? [t("settings.importUpload.warnings")] : [])].join(" · ")} />
              ))}
            </Group>
          )}
          {preview.secret.length > 0 && <p className="text-[12px] text-ink-secondary">{t("settings.importUpload.secret", { names: preview.secret.join(", ") })}</p>}
          {preview.filesLeftOut > 0 && <p className="text-[12px] text-ink-secondary">{t("onboarding.import.filesLeftOut")}</p>}
          {preview.skills.length > 0 && (preview.bots.length ? (
            <Group title={t("settings.importUpload.bots")}>
              {preview.bots.map((bot) => (
                <Tick key={bot.id} label={bot.name} checked={on(`bot:${bot.id}`)} disabled={busy !== null} onChange={() => toggle(`bot:${bot.id}`)} />
              ))}
            </Group>
          ) : <p className="text-[13px] text-ink-secondary">{t("settings.importUpload.noBots")}</p>)}
          {preview.tools.length > 0 && (
            <Group title={t("onboarding.import.tools")}>
              {preview.tools.map((tool) => (
                <Tick key={tool.name} label={tool.name} note={toolNote(tool)} checked={selectable(tool) && on(`tool:${tool.name}`)}
                  disabled={busy !== null || !selectable(tool)} onChange={() => toggle(`tool:${tool.name}`)} />
              ))}
            </Group>
          )}
          <button type="button" className="ui-button gap-1.5 self-end" disabled={busy !== null || !ready} onClick={() => void bring()}>
            {busy === "bringing" && <Loader2 size={14} className="animate-spin" />}
            {busy === "bringing" ? t("onboarding.import.bringing") : t("onboarding.import.bring")}
          </button>
        </>
      )}
      {outcome && (
        <div role="status">
          <p className="text-[13px] font-medium text-ink">{outcome.line}</p>
          {outcome.notes.map((note) => <p key={note} className="mt-1 text-[12px] leading-relaxed text-ink-secondary">{note}</p>)}
        </div>
      )}
    </div>
  );
}
