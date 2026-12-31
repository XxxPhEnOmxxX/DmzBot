import { useEffect, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, Check, Copy, Download, ExternalLink, KeyRound, Loader2, LogIn, X } from "lucide-react";
import { api, ApiError, type InstanceInfo } from "@/state/store";
import { useStoreActions, useStoreDispatch } from "@/state/store-select";
import { cn } from "@/lib/cn";
import { useSignInStarted } from "@/lib/connect-ai-events";
import { intlLocale, t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { localizedEngineCliReason } from "@/lib/engine-cli-reason";
import { engineDisplayName } from "@/lib/engine-name";
import { copyText } from "@/lib/copy-text";
import { DEVICE_SIGN_IN_COPY, DeviceSignIn, deviceSignInProvider } from "./DeviceSignIn";
import { EngineBrowserSignIn } from "./EngineBrowserSignIn";
import { ClaudeSignIn, useClaudeSignInWay } from "./ClaudeSignIn";
import { claudeSignInOffered, claudeWayFor } from "@/lib/claude-sign-in";
import { CopySignInLink, opensLinkLater, SignInPlaceNote, useRemoteSignInPlace } from "./SignInPlace";
import { RefreshEngines } from "./EngineLibrary";
import { AppCopyNotice, AppCopySetup } from "./EngineAppCopy";
import { installCommandFor, noteAppCopySwitch } from "@/state/engine-install";

export { installCommandFor };
import { keyEntry, keyForInstance, type KeyId } from "./keys/key-catalog";
import { openKeySettings } from "./keys/key-focus";
import { KeyRow, SavedKeyLine } from "./keys/KeyRow";
import { OllamaStatusLine } from "./OllamaStatusLine";
import { PaidPlanNotice } from "./PaidPlanNotice";
import { keyOnlyEngine } from "../../shared/engine-sign-in";

function localizedEngineReason(snapshot: InstanceInfo["snapshot"] | undefined): string | undefined {
  return snapshot?.reason ? localizedEngineCliReason(snapshot.reason, snapshot.reasonCode) : undefined;
}

export function needsSignIn(instance: InstanceInfo | undefined): boolean {
  return instance?.snapshot.state === "available" && instance.snapshot.authenticated === false;
}

export function offersSignIn(instance: InstanceInfo | undefined): boolean {
  return Boolean(instance && needsSignIn(instance) && instance.install
    && !instance.snapshot.authenticationUnavailableReason && !instance.snapshot.paidPlanRequired && !apiKeySetup(instance));
}

export function needsCli(instance: InstanceInfo | undefined): boolean {
  return instance?.snapshot.state !== "available";
}

export function CommandRow({ command, compact = false }: { command: string; compact?: boolean }) {
  const [status, setStatus] = useState<"copied" | "failed" | null>(null);

  const copy = async () => {
    const result = await copyText(command);
    if (result === "empty") return;
    setStatus(result);
    window.setTimeout(() => setStatus(null), 2200);
  };
  const copyIcon = (size: number) => status === "copied" ? <Check size={size} className="text-success" />
    : status === "failed" ? <X size={size} className="text-danger" /> : <Copy size={size} />;

  if (compact) {
    return (
      <div className="mt-2 flex min-w-0 items-center gap-1.5 rounded-lg border border-hairline/50 bg-app px-2 py-1.5">
        <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-ink-secondary" title={command}>
          {command}
        </code>
        <button
          type="button"
          onClick={() => void copy()}
          aria-label={t("engineSetup.copyCommand")}
          title={t("engineSetup.copyCommand")}
          className="flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-medium text-ink-secondary hover:bg-control hover:text-ink"
        >
          {copyIcon(12)}
          {t(status === "copied" ? "engineSetup.copied" : status === "failed" ? "common.copyFailed" : "engineSetup.copy")}
        </button>
      </div>
    );
  }

  return (
    <div className="mt-3">
      <div className="flex min-w-0 items-center gap-2 rounded-lg border border-hairline/50 bg-app px-2.5 py-2">
        <code className="min-w-0 flex-1 truncate font-mono text-[12px] text-ink-secondary" title={command}>
          {command}
        </code>
      </div>

      <button
        type="button"
        onClick={() => void copy()}
        className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg bg-control px-3 py-2 text-[13px] font-semibold text-ink hover:bg-raised-hover"
      >
        {copyIcon(14)}
        {t(status === "copied" ? "engineSetup.commandCopied" : status === "failed" ? "common.copyFailed" : "engineSetup.copyCommand")}
      </button>
    </div>
  );
}

function ServerEngineInstall({ instance, mode, command, quiet = false }: { instance: InstanceInfo; mode: "install" | "update"; command: string | null; quiet?: boolean }) {
  const dispatch = useStoreDispatch();
  const { refreshModels } = useStoreActions();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const standalone = instance.install?.server?.standalone;
  // The app installs its own build without npm; the npm command only helps when the server has npm.
  const terminalCommand = standalone && !instance.install?.server?.package ? null : command;

  const run = async () => {
    if (busy) return;
    setBusy(true);
    setDone(false);
    setError(null);
    try {
      const { instances, usingAppCopy } = await api(`/api/instances/${encodeURIComponent(instance.instanceId)}/install`, { method: "POST" });
      noteAppCopySwitch(instance.instanceId, usingAppCopy === true);
      const installed = (instances as InstanceInfo[] | undefined)?.find((candidate) => candidate.instanceId === instance.instanceId);
      if (instances) dispatch({ type: "instances", instances });
      if (installed?.snapshot.state !== "available") {
        throw new Error(t("engineSetup.installNotVerified", {
          reason: localizedEngineReason(installed?.snapshot) ?? t("engineSetup.noReason"),
        }));
      }
      setDone(true);
      await refreshModels(instance.instanceId).catch(() => {});
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-3 space-y-2">
      <button
        type="button"
        disabled={busy}
        onClick={() => void run()}
        className={cn("flex w-full items-center justify-center gap-2",
          quiet ? "rounded-lg bg-control px-3 py-2 text-[13px] font-semibold text-ink hover:bg-raised-hover disabled:cursor-wait disabled:opacity-70" : "ui-button ui-button-primary")}
      >
        {busy ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
        {busy
          ? t("engineSetup.serverInstalling")
          : t(mode === "update" ? "engineSetup.serverUpdate" : "engineSetup.serverInstall", { name: engineDisplayName(instance) })}
      </button>
      {standalone && mode === "install" && !busy && !done && (
        <p className="text-center text-[11px] text-ink-tertiary">
          {/* Decimal megabytes, as macOS and Windows show file sizes. */}
          {t("engineSetup.standaloneDownloadNote", { mb: Math.max(1, Math.round(standalone.downloadBytes / 1_000_000)) })}
        </p>
      )}
      {done && !busy && <p role="status" className="text-center text-[11px] text-success">{t("engineSetup.installVerified")}</p>}
      {!busy && <AppCopyNotice instance={instance} />}
      {error && <p role="alert" className="whitespace-pre-wrap text-[12px] leading-relaxed text-danger">{error}</p>}
      {terminalCommand && (
        <details className="rounded-lg border border-hairline/50 bg-app px-2.5 py-2 text-[12px] text-ink-secondary">
          <summary className="cursor-pointer select-none">{t("engineSetup.preferTerminal")}</summary>
          <CommandRow command={terminalCommand} compact />
        </details>
      )}
    </div>
  );
}

/** `quiet` keeps an optional update from competing with a card's main action (Sign in). */
export function EngineUpdateNotice({
  update,
  instance,
  className,
  quiet = false,
}: {
  update: NonNullable<InstanceInfo["snapshot"]["update"]>;
  instance?: InstanceInfo;
  className?: string;
  quiet?: boolean;
}) {
  return (
    <div
      data-engine-update-notice
      className={cn("rounded-xl border border-warning/25 bg-warning/5 p-2.5", className)}
    >
      <div className="flex items-start gap-2">
        <AlertTriangle size={14} className="mt-0.5 shrink-0 text-warning" aria-hidden="true" />
        <div className="min-w-0">
          <div className="text-[13px] font-semibold text-ink">{update.title}</div>
          <p className="mt-0.5 text-[12px] leading-relaxed text-ink-secondary">{update.message}</p>
        </div>
      </div>
      {update.command && (instance?.install?.server && update.serverInstall !== false
        ? <ServerEngineInstall instance={instance} mode="update" command={update.command} quiet={quiet} />
        : <CommandRow command={update.command} compact />)}
    </div>
  );
}

export function EngineWarningNotice({
  warning,
  className,
}: {
  warning: NonNullable<InstanceInfo["snapshot"]["warning"]>;
  className?: string;
}) {
  return (
    <div
      data-engine-warning-notice
      className={cn("rounded-xl border border-warning/25 bg-warning/5 p-2.5", className)}
    >
      <div className="flex items-start gap-2">
        <AlertTriangle size={14} className="mt-0.5 shrink-0 text-warning" aria-hidden="true" />
        <div className="min-w-0">
          <div className="text-[13px] font-semibold text-ink">{warning.title}</div>
          <p className="mt-0.5 text-[12px] leading-relaxed text-ink-secondary">{warning.message}</p>
        </div>
      </div>
    </div>
  );
}

type Unerased = Pick<InstanceInfo, "unerasedConversations" | "unerasedBlocked">;

/** Deleted conversations whose words are still on this server: those still being tried, and those a person has to erase. */
export function CodexUnerasedNotice({ unerased, className }: { unerased: Unerased; className?: string }) {
  const blocked = unerased.unerasedBlocked ?? 0, trying = (unerased.unerasedConversations ?? 0) - blocked;
  const line = (count: number, one: LocaleKey, other: LocaleKey, extra?: ReactNode) => count > 0 && (
    <div data-codex-unerased className={cn("flex items-start gap-2 rounded-xl border border-warning/25 bg-warning/5 p-2.5", className)}>
      <AlertTriangle size={14} className="mt-0.5 shrink-0 text-warning" aria-hidden="true" />
      <div className="min-w-0">
        <p className="text-[12px] leading-relaxed text-ink-secondary">{t(count === 1 ? one : other, { count })}</p>
        {extra}
      </div>
    </div>
  );
  return <>
    {line(trying, "engines.codexUnerased.one", "engines.codexUnerased.other")}
    {line(blocked, "engines.codexUnerasedBlocked.one", "engines.codexUnerasedBlocked.other", <CodexUnerasedPlaces />)}
  </>;
}

/** Where to look, as text to copy. The server sends it only to who may configure providers. */
function CodexUnerasedPlaces() {
  const [places, setPlaces] = useState<{ unerasedFolders?: string[]; unerasedLinks?: Array<{ link: string; target: string }> }>({});
  useEffect(() => {
    let live = true;
    void api<typeof places>("/api/instances").then((answer) => { if (live) setPlaces(answer); }, () => {});
    return () => { live = false; };
  }, []);
  const folders = places.unerasedFolders ?? [], links = places.unerasedLinks ?? [];
  if (!folders.length) return null;
  const text = "block select-all font-mono text-[11px] [overflow-wrap:anywhere]";
  return (
    <div data-codex-unerased-places className="mt-1.5 text-[12px] leading-relaxed text-ink-secondary">
      {links.map(({ link, target }) => <code key={link} className={text}>{t("engines.codexUnerasedLink", { link, target })}</code>)}
      {links.length > 0 && <p className="mb-1.5">{t("engines.codexUnerasedLinkCheck")}</p>}
      <p>{t(folders.length === 1 ? "engines.codexUnerasedFolders.one" : "engines.codexUnerasedFolders.other")}</p>
      {folders.map((folder) => <code key={folder} className={text}>{folder}</code>)}
    </div>
  );
}

/** The one line a closed provider card says, before anything is opened. */
export function CodexUnerasedShort({ count }: { count: number }) {
  return (
    <span data-codex-unerased-short className="flex items-start gap-1.5 text-[12px] leading-[18px] text-ink-secondary">
      <AlertTriangle size={13} className="mt-0.5 shrink-0 text-warning" aria-hidden="true" />
      {t(count === 1 ? "engines.codexUnerasedShort.one" : "engines.codexUnerasedShort.other", { count })}
    </span>
  );
}

/** The same notice where no Codex engine is listed to carry it. */
export function UnlistedCodexUnerased() {
  const [unerased, setUnerased] = useState<Unerased>({});
  useEffect(() => {
    let live = true;
    void api<Unerased>("/api/instances").then((answer) => { if (live) setUnerased(answer); }, () => {});
    return () => { live = false; };
  }, []);
  return unerased.unerasedConversations ? <div className="space-y-2 px-4"><CodexUnerasedNotice unerased={unerased} /></div> : null;
}

/** An Antigravity account on Google's native CLI: the one it runs, or, while it runs none, the one its path names. */
export function runsAntigravityCli(instance: InstanceInfo): boolean {
  if (instance.driverKind !== "antigravityAgent") return false;
  if (instance.snapshot.state === "available") return instance.snapshot.nativeCli === true;
  return /(?:^|[\\/])antigravity(?:\.exe)?$/iu.test(instance.cli?.trim() ?? "");
}

export function AntigravitySignIn({ instance, onDone }: { instance: InstanceInfo; onDone: () => void }) {
  return instance.install?.managed ? <ManagedEngineSetup instance={instance} signInOnly autoStart onDone={onDone} /> : <EngineSetup instance={instance} unframed />;
}

type InstallStep = { phase: "downloading"; bytes: number; total: number | null } | { phase: "checking" };
const megabytes = (bytes: number) => String(Math.round(bytes / 1_000_000));

/** Where the server's install of this engine is, read every second while it runs. */
function useInstallStep(instance: InstanceInfo, installing: boolean): InstallStep | null {
  const [step, setStep] = useState<InstallStep | null>(null);
  useEffect(() => {
    if (!installing || instance.driverKind !== "antigravityAgent") { setStep(null); return; }
    let live = true;
    const read = () => void api<{ step?: InstallStep }>(`/api/instances/${encodeURIComponent(instance.instanceId)}/install`)
      .then((answer) => { if (live) setStep(answer.step ?? null); }, () => {});
    read();
    const timer = window.setInterval(read, 1_000);
    return () => { live = false; window.clearInterval(timer); };
  }, [installing, instance.instanceId, instance.driverKind]);
  return step;
}

type GoogleStart = { auth: { phase: string; flowId?: string; authorizationUrl?: string; kind?: string; expiresAt?: string | null } };
type GoogleFlow = { flowId: string; authorizationUrl: string; pastedCode: boolean; expiresAt: string | null };
const googleFlow = (auth: GoogleStart["auth"]): GoogleFlow | null =>
  auth.flowId && auth.authorizationUrl ? { flowId: auth.flowId, authorizationUrl: auth.authorizationUrl, pastedCode: auth.kind === "pasted-code", expiresAt: auth.expiresAt ?? null } : null;
const expiryTime = (expiresAt: string | null) => expiresAt && Number.isFinite(Date.parse(expiresAt))
  ? new Date(expiresAt).toLocaleTimeString(intlLocale(), { hour: "2-digit", minute: "2-digit" }) : null;

function ManagedEngineSetup({ instance, signInOnly, autoStart = false, onDone }: {
  instance: InstanceInfo;
  signInOnly: boolean;
  autoStart?: boolean;
  onDone?: () => void;
}) {
  const { refreshInstances, refreshModels } = useStoreActions();
  const signInStarted = useSignInStarted(instance.instanceId);
  const [busy, setBusy] = useState<"install" | "signin" | "complete" | "check" | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flow, setFlow] = useState<GoogleFlow | null>(null);
  const [callbackUrl, setCallbackUrl] = useState("");
  const managed = instance.install!.managed!;
  const remotePlace = useRemoteSignInPlace();
  const done = useRef(onDone);
  useEffect(() => { done.current = onDone; }, [onDone]);
  const step = useInstallStep(instance, !signInOnly && (busy === "install" || instance.snapshot.installing === true));

  const flowId = flow?.flowId;
  useEffect(() => {
    if (!flowId || instance.snapshot.authenticated) return;
    let live = true;
    const ended = (line: string | null) => {
      if (!live) return;
      setFlow((current) => current?.flowId === flowId ? null : current);
      if (line) setError(line);
    };
    const check = async () => {
      try {
        const { auth } = await api(`/api/instances/${encodeURIComponent(instance.instanceId)}/auth/status?flowId=${encodeURIComponent(flowId)}`);
        if (!live || auth.phase === "waiting" || auth.phase === "verifying") return;
        if (auth.phase !== "succeeded") return ended(auth.phase === "expired" ? t("engineSetup.googleExpired") : auth.message ?? t("engineSetup.googleFailed"));
        if (done.current) {
          await refreshInstances().catch(() => {});
          ended(null);
          done.current?.();
          void refreshModels(instance.instanceId).catch(() => {});
          return;
        }
        await refreshInstances();
        await refreshModels(instance.instanceId);
        ended(null);
      } catch (cause) {
        // 404: this sign-in is gone on the server (finished through the pasted redirect, or its session ended).
        if (cause instanceof ApiError && cause.status === 404) {
          await refreshInstances().catch(() => {});
          ended(null);
        }
      }
    };
    const timer = window.setInterval(() => void check(), 2_000);
    return () => { live = false; window.clearInterval(timer); };
  }, [flowId, instance.instanceId, instance.snapshot.authenticated, refreshInstances, refreshModels]);

  const run = async (kind: NonNullable<typeof busy>, action: () => Promise<void>) => {
    setBusy(kind);
    setError(null);
    try { await action(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setBusy(null); }
  };

  const install = () => run("install", async () => {
    try {
      await api(`/api/instances/${encodeURIComponent(instance.instanceId)}/install`, { method: "POST" });
    } finally {
      await refreshInstances().catch(() => {});
    }
  });

  const openLink = async (link: string) => {
    window.open(link, "_blank", "noopener,noreferrer");
  };

  const signedIn = async () => {
    if (!done.current) {
      await refreshInstances();
      await refreshModels(instance.instanceId);
      return;
    }
    await refreshInstances().catch(() => {});
    done.current?.();
    void refreshModels(instance.instanceId).catch(() => {});
  };

  const starting = useRef<Promise<GoogleStart> | null>(null);
  const cancelledStart = useRef<Promise<GoogleStart> | null>(null);
  const cancelFlow = (id: string) => api(`/api/instances/${encodeURIComponent(instance.instanceId)}/auth/cancel`, { method: "POST", body: JSON.stringify({ flowId: id }) });
  const cancel = async () => {
    setCancelling(true);
    setError(null);
    cancelledStart.current = starting.current;
    const started = flow ?? await cancelledStart.current?.then(({ auth }) => googleFlow(auth), () => null) ?? null;
    try {
      if (started) await cancelFlow(started.flowId);
    } catch (cause) {
      setFlow(started);
      setCancelling(false);
      setError(cause instanceof Error ? cause.message : String(cause));
      return;
    }
    done.current?.();
  };

  const signIn = () => run("signin", async () => {
    if (flow) return openLink(flow.authorizationUrl);
    signInStarted();
    const start: Promise<GoogleStart> = api(`/api/instances/${encodeURIComponent(instance.instanceId)}/auth/start`, { method: "POST" });
    starting.current = start;
    const { auth } = await start.finally(() => { starting.current = null; });
    if (cancelledStart.current === start) return;
    if (auth.phase === "succeeded") return signedIn();
    const started = googleFlow(auth);
    if (!started) throw new Error(t("engineSetup.googleNoLink"));
    setFlow(started);
    if (opensLinkLater()) await openLink(started.authorizationUrl);
  });

  const complete = () => run("complete", async () => {
    if (!flow) return;
    await api(`/api/instances/${encodeURIComponent(instance.instanceId)}/auth/complete`, {
      method: "POST",
      body: JSON.stringify({ flowId: flow.flowId, callbackUrl }),
    });
    setCallbackUrl("");
    await signedIn();
  });

  const check = () => run("check", async () => {
    await refreshInstances();
    await refreshModels(instance.instanceId);
  });

  const autoStarted = useRef(false);
  useEffect(() => {
    if (!autoStart || !signInOnly || autoStarted.current) return;
    autoStarted.current = true;
    void signIn();
  }, [autoStart, signInOnly, signIn]);

  if (!signInOnly) {
    // The server installs it on its own too (the engine updater): the card says so and waits for it.
    const installing = busy === "install" || instance.snapshot.installing === true;
    const installLine = !installing ? null
      : step?.phase === "checking" ? t("engineSetup.installChecking")
      : step?.phase === "downloading" && step.total ? t("engineSetup.installDownloading", { done: megabytes(step.bytes), total: megabytes(step.total) })
      : t("engineSetup.installing");
    return (
      <div className="mt-3">
        <button
          type="button"
          disabled={busy !== null || installing}
          aria-busy={installing}
          onClick={() => void install()}
          className="ui-button ui-button-primary flex w-full items-center justify-center gap-2"
        >
          {installing ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
          {installing ? installLine : instance.driverKind === "antigravityAgent"
            ? t("engineSetup.installAntigravityCli")
            : managed.label}
        </button>
        {!managed.sizeUnknown && !installing && <p className="mt-1.5 text-center text-[11px] text-ink-tertiary">
          {t("engineSetup.downloadNote", { mb: Math.ceil(managed.downloadBytes / 1024 / 1024) })}
        </p>}
        {error && !installing && error !== instance.snapshot.reason && <p role="alert" className="mt-2 text-[12px] text-danger">{error}</p>}
      </div>
    );
  }

  const pasteFirst = remotePlace !== null;
  const waiting = busy !== null || cancelling;
  return (
    <div className="mt-3 space-y-2">
      <SignInPlaceNote />
      {pasteFirst && !flow && <p className="text-[12px] leading-relaxed text-ink-secondary">{t(instance.snapshot.nativeCli ? "engineSetup.pasteCodeHint" : "engineSetup.cloudPasteHint")}</p>}
      {pasteFirst && flow && !flow.pastedCode && <p className="text-[12px] leading-relaxed text-ink-secondary">{t("engineSetup.cloudPasteHint")}</p>}
      <button
        type="button"
        disabled={waiting}
        onClick={() => void signIn()}
        className="ui-button ui-button-primary flex w-full items-center justify-center gap-2"
      >
        {busy === "signin" ? <Loader2 size={14} className="animate-spin" /> : <LogIn size={14} />}
        {busy === "signin"
          ? t("engineSetup.startingGoogle")
          : flow
            ? t(remotePlace ? "engineSetup.openGoogle" : "engineSetup.openGoogleAgain")
            : t("engineSetup.signInGoogle")}
      </button>
      {flow && remotePlace && <CopySignInLink link={flow.authorizationUrl} />}
      {busy === "signin" && <p role="status" className="text-[12px] text-ink-secondary">{t(remotePlace ? "engineSetup.antigravitySlowLink" : "engineSetup.antigravitySlow")}</p>}
      {flow?.pastedCode && (
        <div data-code-paste className="rounded-lg border border-hairline/50 bg-app px-2.5 py-2 text-[12px] text-ink-secondary">
          <p className="leading-relaxed">{t("engineSetup.pasteCodeHint")}</p>
          <input
            value={callbackUrl}
            onChange={(event) => setCallbackUrl(event.target.value)}
            disabled={cancelling}
            aria-label={t("engineSetup.pasteCodeLabel")}
            placeholder={t("engineSetup.pasteCodePlaceholder")}
            autoComplete="off"
            spellCheck={false}
            className="mt-2 w-full rounded-md border border-hairline bg-inset px-2 py-1.5 text-[11px] text-ink outline-none focus:border-accent disabled:opacity-50"
          />
          <button
            type="button"
            disabled={!callbackUrl.trim() || waiting}
            onClick={() => void complete()}
            className="mt-2 w-full rounded-md bg-control px-2 py-1.5 font-medium text-ink disabled:opacity-50"
          >
            {busy === "complete" ? t("engineSetup.sending") : t("engineSetup.sendCode")}
          </button>
        </div>
      )}
      {flow && !flow.pastedCode && (
        <>
          <button type="button" disabled={waiting} onClick={() => void check()} className="w-full rounded-lg bg-control px-3 py-2 text-[12px] font-semibold text-ink hover:bg-raised-hover disabled:opacity-50">
            {busy === "check" ? t("common.checking") : t("engineSetup.finishedSignIn")}
          </button>
          <div data-redirect-paste className="rounded-lg border border-hairline/50 bg-app px-2.5 py-2 text-[12px] text-ink-secondary">
            <p>{t(pasteFirst ? "engineSetup.cloudPasteSummary" : "engineSetup.otherComputer")}</p>
            <p className="mt-2 leading-relaxed">{t("engineSetup.otherComputerHint")}</p>
            <input
              value={callbackUrl}
              onChange={(event) => setCallbackUrl(event.target.value)}
              disabled={cancelling}
              aria-label={t("engineSetup.otherComputerUrl")}
              placeholder="http://127.0.0.1:…/?code=…"
              className="mt-2 w-full rounded-md border border-hairline bg-inset px-2 py-1.5 text-[11px] text-ink outline-none focus:border-accent disabled:opacity-50"
            />
            <button
              type="button"
              disabled={!callbackUrl.trim() || waiting}
              onClick={() => void complete()}
              className="mt-2 w-full rounded-md bg-control px-2 py-1.5 font-medium text-ink disabled:opacity-50"
            >
              {busy === "complete" ? t("engineSetup.sending") : t("engineSetup.sendRedirect")}
            </button>
          </div>
        </>
      )}
      {flow && expiryTime(flow.expiresAt) && <p className="text-[11px] text-ink-secondary">{t("engineSetup.chatgpt.expires", { time: expiryTime(flow.expiresAt)! })}</p>}
      {error && <p role="alert" className="text-[12px] text-danger">{error}</p>}
      {onDone && <button type="button" aria-disabled={busy === "complete" || cancelling || undefined} aria-busy={cancelling || undefined}
        onClick={busy === "complete" || cancelling ? undefined : () => void cancel()}
        className="ui-button ui-button-md aria-disabled:opacity-50">{t("common.cancel")}</button>}
    </div>
  );
}

export function isApiKeyEngine(instance: InstanceInfo | undefined): boolean {
  return Boolean(instance && keyOnlyEngine(instance));
}

export function hasSavedApiKey(instance: InstanceInfo): boolean {
  return isApiKeyEngine(instance) && instance.serverKind !== "ollama" && instance.snapshot.authenticated === true;
}

function apiKeySetup(instance: InstanceInfo): boolean {
  if (!(isApiKeyEngine(instance) || instance.install?.settings === "connections") || instance.snapshot.authenticationUnavailableReason || instance.serverKind === "ollama") return false;
  // A key engine with its own CLI (DeepSeek Harness) is installed first, then given the key.
  if (instance.snapshot.state !== "available") return !installCommandFor(instance.install);
  return instance.snapshot.authenticated === false;
}

function inlineKey(instance: InstanceInfo): KeyId | undefined {
  const key = keyForInstance(instance.instanceId);
  return key && keyEntry(key).kind === "key" && key !== "openaiCompat" ? key : undefined;
}

export const openKeysFor = (instance?: InstanceInfo) =>
  openKeySettings(instance ? keyForInstance(instance.instanceId) ?? (instance.driverKind === "openai-compat" ? "openaiCompat" : undefined) : undefined);

export function ApiKeyHint({ instance }: { instance: InstanceInfo }) {
  const key = inlineKey(instance);
  return (
    <>
      <div className="mt-0.5 text-[12px] leading-4 text-ink-tertiary">{t("model.apiKeyHint")}</div>
      {key && <SavedKeyLine id={key} />}
    </>
  );
}

const UNREADABLE_NOTE = { failed: "model.unreadable.failed", signedOut: "model.unreadable.signedOut", timedOut: "model.unreadable.timedOut" } as const;

export function InstanceAccountNotes({ instance, listsModels }: { instance: InstanceInfo; listsModels: boolean }) {
  const account = instance.snapshot.authenticated && instance.snapshot.account
    ? [instance.snapshot.account.email, instance.snapshot.account.organization].filter(Boolean).join(" · ")
    : null;
  return (
    <>
      {account !== null && <p className="mt-1 truncate text-[12px] leading-4 text-ink-tertiary" title={account}>{account}</p>}
      {instance.modelsUnconfirmed && listsModels && (
        <p data-models-unconfirmed className="mt-1 text-[12px] leading-4 text-ink-tertiary">
          {t(instance.modelsUnreadable ? UNREADABLE_NOTE[instance.modelsUnreadable] : "model.unconfirmed", { name: instance.displayName })}
        </p>
      )}
    </>
  );
}

function ApiKeyEngineSetup({ instance, className, unframed, configured = false }: { instance: InstanceInfo; className?: string; unframed: boolean; configured?: boolean }) {
  const dispatch = useStoreDispatch();
  const inline = inlineKey(instance);
  const copy = configured
    ? { title: "engineSetup.apiKey.configuredTitle", description: inline ? null : "engineSetup.apiKey.configuredDescription", action: "engineSetup.apiKey.change" } as const
    : { title: "engineSetup.apiKey.title", description: inline ? "engineSetup.apiKey.inline" : "engineSetup.apiKey.description", action: "engineSetup.apiKey.open" } as const;
  return (
    <div data-engine-setup-api-key={configured ? "configured" : ""} className={cn(!unframed && "rounded-xl border border-hairline/40 bg-control/30 p-3", className)}>
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-inset text-ink-secondary">
          <KeyRound size={14} />
        </span>
        <div className="min-w-0">
          <div className="text-[13px] font-semibold text-ink">{t(copy.title, { name: engineDisplayName(instance) })}</div>
          {copy.description && <p className="mt-0.5 text-[12px] leading-relaxed text-ink-secondary">{t(copy.description)}</p>}
        </div>
      </div>
      {/* An API-only engine is available only with a saved key, so unauthenticated means rejected.
          A key engine with its own CLI (DeepSeek Harness) is unauthenticated simply when no key is saved yet. */}
      {!inline && isApiKeyEngine(instance) && needsSignIn(instance) && (
        <p role="alert" className="mt-2 text-[12px] leading-relaxed text-danger">{t("engineSetup.apiKey.rejected")}</p>
      )}
      {inline ? <KeyRow id={inline} bare via="model_picker" rejected={isApiKeyEngine(instance) && needsSignIn(instance)} className="mt-2 px-0 pb-0" /> : (
        <button
          type="button"
          onClick={() => dispatch(openKeysFor(instance))}
          className="mt-3 flex items-center gap-1.5 rounded-lg bg-raised px-3 py-1.5 text-[13px] font-medium text-ink hover:bg-raised-hover"
        >
          <KeyRound size={13} aria-hidden="true" />
          {t(copy.action)}
        </button>
      )}
    </div>
  );
}

function CheckEnginesAgain() {
  const { refreshInstances } = useStoreActions();
  const [busy, setBusy] = useState(false);
  return (
    <button type="button" disabled={busy} className="ui-button" onClick={() => { setBusy(true); void refreshInstances().finally(() => setBusy(false)); }}>
      {busy && <Loader2 size={12} className="animate-spin" aria-hidden="true" />}
      {t("common.checkAgain")}
    </button>
  );
}

export function ApiKeyEngineManage({ instance, className }: { instance: InstanceInfo; className?: string }) {
  if (!hasSavedApiKey(instance)) return null;
  return <ApiKeyEngineSetup instance={instance} className={className} unframed={false} configured />;
}

export function EngineSetup({
  instance,
  className,
  intent = "cloud",
  unframed = false,
  description: descriptionOverride,
  quiet = false,
  onHost = false,
  inAccount = false,
}: {
  instance: InstanceInfo;
  className?: string;
  intent?: "cloud" | "inject";
  unframed?: boolean;
  description?: string;
  quiet?: boolean;
  /** A paired desktop: sign-in and setup happen on the host, whose AIs it uses. */
  onHost?: boolean;
  /** Under an account row, which already names the engine. */
  inAccount?: boolean;
}) {
  const signInStarted = useSignInStarted(instance.instanceId);
  const claudeWay = claudeWayFor(instance, useClaudeSignInWay());
  const install = instance.install;
  const installCommand = installCommandFor(install);
  const signInCommand = install?.signInCommand;
  const signInOnly = intent === "cloud" && needsSignIn(instance);
  const deviceSignIn = signInOnly && instance.authentication?.method === "device-code";
  const engineBrowserSignIn = signInOnly && instance.authentication?.method === "browser";
  const browserSignIn = signInOnly && instance.authentication?.method === "browser-pkce";
  const claudeSignIn = signInOnly && claudeSignInOffered(instance, claudeWay);
  const provider = deviceSignInProvider(instance.driverKind);
  const command = signInOnly ? signInCommand : installCommand;
  const title = signInOnly
    ? t("engineSetup.signInTitle", { name: engineDisplayName(instance) })
    : t("engineSetup.setupTitle", { name: engineDisplayName(instance) });
  const description = descriptionOverride ?? (signInOnly
    ? engineBrowserSignIn
      ? t("engineSetup.engineBrowser.description", { name: engineDisplayName(instance) })
      : browserSignIn
      ? t("engineSetup.chatgpt.description")
      : deviceSignIn
      ? t(DEVICE_SIGN_IN_COPY[provider].description)
      : claudeSignIn
      ? t(claudeWay === "terminal" ? "claudeSignIn.terminal.description" : "claudeSignIn.inApp.description")
      : install?.managed
      ? t("engineSetup.managedSignIn")
      : t("engineSetup.terminalSignInCheck")
    : intent === "inject"
      ? t("engineSetup.injectDesc")
      : install?.server
        ? t("engineSetup.serverInstallDesc")
      : install?.managed
        ? t("engineSetup.managedDescCli")
      : signInCommand
        ? t("engineSetup.installDescSignIn")
        : t("engineSetup.installDesc"));

  // The host does not open its sign-in and setup calls to a paired desktop, so point the person there instead.
  if (onHost) {
    return (
      <div data-engine-setup-on-host className={cn(!unframed && "rounded-xl border border-hairline/40 bg-control/30 p-3", className)}>
        <div className="text-[13px] font-semibold text-ink">{title}</div>
        <p className="mt-1 text-[12px] leading-relaxed text-ink-secondary">{t("remote.client.setUpOnHost", { name: instance.displayName })}</p>
      </div>
    );
  }

  if (apiKeySetup(instance)) {
    return <ApiKeyEngineSetup instance={instance} className={className} unframed={unframed} />;
  }

  if (!install || instance.snapshot.authenticationUnavailableReason || instance.snapshot.paidPlanRequired || instance.serverKind === "ollama") {
    return (
      <div className={cn(!unframed && "rounded-xl border border-hairline/40 bg-control/30 p-3", className)}>
        <div className="text-[13px] font-semibold text-ink">{t("engineSetup.notReady", { name: engineDisplayName(instance) })}</div>
        {instance.snapshot.ollama
          ? <div className="mt-1 flex flex-col items-start gap-2"><OllamaStatusLine status={instance.snapshot.ollama} /><CheckEnginesAgain /></div>
          : instance.snapshot.paidPlanRequired ? <PaidPlanNotice method={instance.snapshot.paidPlanRequired} />
          : <p className="mt-1 text-[12px] leading-relaxed text-ink-secondary">
              {instance.snapshot.authenticationUnavailableReason ?? localizedEngineReason(instance.snapshot) ?? t("engineSetup.noReason")}
            </p>}
      </div>
    );
  }

  // The app's own copy is out of reach of the person's terminal, so its sign-in is finished here.
  if (signInOnly && install.appCopy && !deviceSignIn && !browserSignIn && !engineBrowserSignIn && !claudeSignIn) {
    return <AppCopySetup instance={instance} className={className} unframed={unframed} />;
  }

  return (
    <div className={cn(!unframed && "rounded-xl border border-hairline/40 bg-control/30 p-3", className)}>
      {inAccount ? <p className="mt-1 text-[12px] leading-relaxed text-ink-secondary">{description}</p> : (
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-inset text-ink-secondary">
            {signInOnly ? <LogIn size={14} /> : <Download size={14} />}
          </span>
          <div className="min-w-0">
            <div className="text-[13px] font-semibold text-ink">{title}</div>
            <p className="mt-0.5 text-[12px] leading-relaxed text-ink-secondary">{description}</p>
          </div>
        </div>
      )}

      {instance.snapshot.state === "unavailable" && instance.snapshot.reason && !instance.snapshot.missing && !instance.snapshot.installing && (quiet ? (
        <details data-engine-setup-reason className="mt-2 text-[12px] leading-4 text-ink-tertiary">
          <summary className="cursor-pointer select-none hover:text-ink-secondary">{t("engineSetup.details")}</summary>
          <p className="mt-1 whitespace-pre-wrap">{localizedEngineReason(instance.snapshot)}</p>
        </details>
      ) : (
        <p role="alert" className="mt-2 text-[12px] leading-relaxed text-danger">
          {localizedEngineReason(instance.snapshot)}
        </p>
      ))}

      {instance.snapshot.oldCli && !instance.snapshot.installing && (
        <p data-antigravity-old-cli className="mt-2 break-words text-[12px] leading-relaxed text-ink-secondary">
          {t("engineSetup.antigravity.oldCli", { version: instance.snapshot.oldCli.version, path: instance.snapshot.oldCli.path })}
        </p>
      )}

      {engineBrowserSignIn ? (
        <EngineBrowserSignIn key={instance.instanceId} instanceId={instance.instanceId} name={engineDisplayName(instance)} onStart={signInStarted} />
      ) : deviceSignIn || browserSignIn ? (
        <>
          <DeviceSignIn key={instance.instanceId} instanceId={instance.instanceId} browserPkce={browserSignIn} provider={provider} onStart={signInStarted} />
        </>
      ) : claudeSignIn ? (
        <ClaudeSignIn key={instance.instanceId} instance={instance} own={instance.ownSignIn === true} onStart={signInStarted} />
      ) : install.server && !signInOnly ? (
        <ServerEngineInstall instance={instance} mode="install" command={installCommand} />
      ) : install.managed ? (
        <ManagedEngineSetup instance={instance} signInOnly={signInOnly} />
      ) : command ? (
        <CommandRow command={command} />
      ) : (
        <p className="mt-3 rounded-lg bg-inset px-2.5 py-2 text-[12px] leading-relaxed text-ink-secondary">
          {t("engineSetup.noInstaller")}
        </p>
      )}

      {!signInOnly && install.needsNode && !install.server && (
        <p className="mt-2 text-[11px] leading-relaxed text-ink-tertiary">
          {t("engineSetup.needsNode").split("{npm}").flatMap((part, index) =>
            index === 0
              ? [part]
              : [<code key="npm" className="font-mono">npm</code>, part],
          )}
        </p>
      )}

      {(install.command || signInCommand) && !deviceSignIn && !browserSignIn && !claudeSignIn && !install.managed && (
        <div className="mt-3 border-t border-hairline/40 pt-2">
          <p className="mb-1 text-[12px] leading-relaxed text-ink-secondary">{t("engineSetup.sameMachine")}</p>
          {needsCli(instance) && <p className="mb-1 text-[12px] leading-relaxed text-ink-secondary">{t("engineSetup.pathHint")}</p>}
          <RefreshEngines key={instance.instanceId} />
        </div>
      )}

      {install.docsUrl && (
        <a
          href={install.docsUrl}
          target="_blank"
          rel="noreferrer"
          className="mt-2.5 inline-flex items-center gap-1.5 text-[12px] font-medium text-accent hover:underline"
        >
          <ExternalLink size={12} /> {t("engineSetup.viewGuide")}
        </a>
      )}
    </div>
  );
}
