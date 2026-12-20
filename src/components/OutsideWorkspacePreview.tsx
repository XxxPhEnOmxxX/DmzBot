import { t } from "@/lib/i18n";

/** An absolute path on the computer running the server, which the person can find the file by. */
const ABSOLUTE_PATH = /^(?:\/(?!\/)|[a-zA-Z]:[\\/])/;

export function OutsideWorkspaceFile({
  filePath,
  standalone = false,
  onOpenOutside,
  openOutsideLabel,
}: {
  filePath: string;
  standalone?: boolean;
  onOpenOutside?: () => void;
  openOutsideLabel?: string;
}) {
  const pathCode = (
    <code title={t("attach.outsideWorkspacePath")} className="select-all whitespace-pre-wrap break-all text-ink">
      {filePath}
    </code>
  );
  if (!onOpenOutside) return pathCode;
  return (
    <>
      <button
        type="button"
        onClick={onOpenOutside}
        className={standalone ? "ui-button touch:min-h-10" : "inline-flex max-w-full min-w-0 items-center gap-1 text-accent underline decoration-accent/40 hover:decoration-accent"}
      >
        {openOutsideLabel ?? t("attach.openOutsideFile")}
      </button>
      {pathCode}
    </>
  );
}

export const refusedAsOutsideWorkspace = (error: unknown): boolean => (error as { code?: unknown } | null)?.code === "outside_workspace";

export const canOpenOutsideWorkspace = (error: unknown): boolean =>
  refusedAsOutsideWorkspace(error) && (error as { canOpenOutside?: unknown } | null)?.canOpenOutside === true;

export function OutsideWorkspacePreview({ filePath, onOpenOutside }: { filePath: string; onOpenOutside?: () => void }) {
  const absolute = ABSOLUTE_PATH.test(filePath) || /^(?:\\\\|\/\/)/.test(filePath);
  return (
    <div className="p-8 text-center text-sm">
      <p role="alert" className="mb-3 text-ink-secondary">{t("attach.previewOutsideWorkspace")}</p>
      {onOpenOutside && !absolute && (
        <div className="mb-2 flex justify-center">
          <button type="button" onClick={onOpenOutside} className="ui-button touch:min-h-10">{t("attach.openOutsideFile")}</button>
        </div>
      )}
      {absolute && <>
        <p className="mb-1 text-[12px] text-ink-secondary">{t("attach.outsideWorkspacePath")}</p>
        <div className="flex flex-col items-center gap-2 text-[12px]">
          <OutsideWorkspaceFile filePath={filePath} standalone onOpenOutside={onOpenOutside} />
        </div>
      </>}
    </div>
  );
}
