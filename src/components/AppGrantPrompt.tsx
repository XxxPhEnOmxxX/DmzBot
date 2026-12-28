import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { X } from "lucide-react";

import { accountsFor, appSwitchPatch, botAppScope } from "@/lib/bot-app-access";
import { appResourceOf, saveRelease, useResourceGrants, type ReleaseChoice } from "@/lib/resource-grants";
import { companyAccounts, type ConnectorAccount, type ConnectorStatus } from "@/lib/connector-status";
import { t } from "@/lib/i18n";
import { useCan } from "@/lib/use-permission";
import { type Action, type Bot, type InstanceInfo } from "@/state/store";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { EMAIL_SLUG } from "../../shared/email";
import { AccountChoice } from "./AccountChoice";
import { ReleaseChoiceFields } from "./release/ReleaseChoice";
import { UndoToast } from "./bot-access/ShareBotButton";

let connectingFromBot: string | null = null;
let notice: { slug: string; text: string } | null = null;
let changeRequested: string | null = null;
const watchers = new Set<() => void>();

function tell() {
  for (const watch of Array.from(watchers)) watch();
}
function subscribe(watch: () => void) {
  watchers.add(watch);
  return () => {
    watchers.delete(watch);
  };
}

/** The Apps pop-up, opened from inside a bot: that bot is checked already when the app just connected asks who uses it. */
export function connectAppFromBot(dispatch: (action: Action) => void, botId: string) {
  connectingFromBot = botId;
  tell();
  dispatch({ type: "toggleSettings", open: false });
  dispatch({ type: "togglePlugins", open: true, surface: "apps" });
}

function takeConnectingBot(): string | null {
  const botId = connectingFromBot;
  connectingFromBot = null;
  return botId;
}

export function showAppGrantNotice(next: { slug: string; text: string } | null) {
  notice = next;
  tell();
}

/** "Your bots can now use Apollo · Change", for a few seconds. It outlives the Apps pop-up, which Change opens again. */
export function AppGrantNotice() {
  const dispatch = useStoreDispatch();
  const shown = useSyncExternalStore(subscribe, () => notice, () => null);
  const done = useCallback(() => showAppGrantNotice(null), []);
  if (!shown) return null;
  return (
    <UndoToast
      key={shown.text}
      text={shown.text}
      actionLabel={t("apps.usedByChange")}
      onUndo={async () => {
        changeRequested = shown.slug;
        dispatch({ type: "togglePlugins", open: true, surface: "apps" });
        tell();
      }}
      onDone={done}
    />
  );
}

/** The bots whose access an app can be given from here: a Team Cloud member's own helper is theirs alone. */
export function botsForApps(bots: Bot[], instances: InstanceInfo[]): Bot[] {
  return bots.filter((bot) =>
    !bot.hidden &&
    !bot.defaultBot?.person &&
    instances.find((instance) => instance.instanceId === bot.modelSelection.instanceId)?.capabilities?.composioMcp === true);
}

function connectedAppSlugs(status: Record<string, ConnectorStatus>, emailConnected: boolean | null): string[] {
  const slugs = Object.entries(status).filter(([, service]) => service.connected).map(([slug]) => slug);
  return emailConnected && !slugs.includes(EMAIL_SLUG) ? [...slugs, EMAIL_SLUG] : slugs;
}

/** Security: an app of the company reaches a bot only once released to it, and only who manages connections releases
 * (ADR 0025). Connecting one asks who may use it, starting at nobody. A person's own connection is theirs: it goes to
 * the bots as before, with nothing to release. */
export function useAppGrants({ status, emailConnected, inventoryReady }: { status: Record<string, ConnectorStatus>; emailConnected: boolean | null; inventoryReady: boolean }) {
  const dispatch = useStoreDispatch();
  const everyBot = useStoreSelector((state) => state.bots);
  const instances = useStoreSelector((state) => state.instances);
  const admin = useCan("connectors.manage");
  const { grants } = useResourceGrants(admin === true);
  const [startingBot, setStartingBot] = useState(takeConnectingBot);
  const handedBot = useSyncExternalStore(subscribe, () => connectingFromBot, () => null);
  const [changing, setChanging] = useState<string | null>(null);
  /** The question a first connection opened: its app, and the bot it was started from. A ref: it only rides along with
   * `changing`. */
  const asked = useRef<{ slug: string; app: string; fromBot: string | null } | null>(null);
  const requested = useSyncExternalStore(subscribe, () => changeRequested, () => null);
  const bots = botsForApps(everyBot, instances);
  const canChange = admin === true && inventoryReady;

  useEffect(() => {
    if (!handedBot) return;
    setStartingBot(takeConnectingBot());
    tell();
  }, [handedBot]);

  useEffect(() => {
    if (!requested) return;
    changeRequested = null;
    asked.current = null;
    setChanging(requested);
    tell();
  }, [requested]);

  /** Whether the bot now only reads the app. */
  const write = (bot: Bot, slug: string, accounts?: readonly string[]): boolean => {
    const patch = appSwitchPatch(bot, connectedAppSlugs(status, emailConnected), slug, true, accounts);
    if (Object.keys(patch).length > 0) dispatch({ type: "updateBot", botId: bot.id, patch });
    return botAppScope({ ...bot, ...patch }, slug) === "read";
  };
  const say = (slug: string, app: string, using: number, reading: boolean) =>
    showAppGrantNotice({ slug, text: t(!using ? "apps.noBotsUse" : reading ? "apps.botsCanRead" : "apps.botsCanUse", { app }) });
  const latest = useRef({ admin, bots, startingBot, write });
  latest.current = { admin, bots, startingBot, write };

  const appConnected = useCallback((slug: string, app: string, personal = false) => {
    const now = latest.current;
    const fromBot = now.startingBot;
    now.startingBot = null;
    setStartingBot(null);
    if (now.admin !== true) return;
    if (!personal) {
      asked.current = { slug, app, fromBot };
      setChanging(slug);
      return;
    }
    if (!now.bots.length) return;
    let using = 0, reading = false;
    for (const bot of now.bots) {
      if (botAppScope(bot, slug) !== null) using += 1;
      else if (bot.composio !== false || bot.id === fromBot) {
        // Each person's own accounts are used by that person alone: there are none here to limit the bot to.
        reading = now.write(bot, slug) || reading;
        using += 1;
      }
    }
    say(slug, app, using, reading);
  }, []);
  const dismiss = useCallback(() => {
    setChanging(null);
    asked.current = null;
  }, []);

  const accounts = changing ? companyAccounts(status[changing]) : [];
  /** Releases as chosen, then turns the app on in the bots that just got it and have it off in their own lists. */
  const done = async (choice: ReleaseChoice, picked: readonly string[] = []) => {
    if (!changing) return;
    const { through = [] } = await saveRelease(appResourceOf(changing), choice);
    const question = asked.current?.slug === changing ? asked.current : null;
    const fromBot = question?.fromBot ?? null;
    const released = choice.scope === "all" ? bots : choice.scope === "bots" ? bots.filter((bot) => choice.bots.includes(bot.id) || through.includes(bot.id)) : [];
    let using = 0, reading = false;
    for (const bot of released) {
      const { ask, use } = accountsFor(bot, changing, accounts);
      if (botAppScope(bot, changing) !== null) using += 1;
      else if (choice.scope === "bots" || bot.composio !== false || bot.id === fromBot) {
        // Nothing picked where it had to be: the app stays off in that bot.
        if (ask && !picked.length) continue;
        reading = write(bot, changing, ask ? picked : use) || reading;
        using += 1;
      }
    }
    if (question) say(changing, question.app, using, reading);
    asked.current = null;
    setChanging(null);
  };

  return {
    canChange, appConnected, change: setChanging, dismiss, done, changing: canChange ? changing : null, bots, grants,
    /** Asked with the bots, when one of them may get the app for the first time. */
    accounts: changing && bots.some((bot) => botAppScope(bot, changing) === null && accountsFor(bot, changing, accounts).ask) ? accounts : [],
    seed: asked.current && asked.current.slug === changing && asked.current.fromBot ? [asked.current.fromBot] : [],
  };
}

export function AppGrantPrompt({ app, slug, bots, accounts = [], initial, seed, onDone, onDismiss }: {
  app: string;
  slug: string;
  bots: Bot[];
  /** Those to pick from for the bots that never had the app; none when there is nothing to pick. */
  accounts?: readonly ConnectorAccount[];
  /** Null while the releases are being read. */
  initial: ReleaseChoice | null;
  seed: string[];
  onDone: (choice: ReleaseChoice, accounts: readonly string[]) => Promise<void>;
  onDismiss: () => void;
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<ReleaseChoice | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const value = draft ?? initial;
  const [picked, setPicked] = useState<string[]>([]);
  const asks = accounts.length > 0 && value !== null && value.scope !== "none";

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    cardRef.current?.focus();
    // In the capture phase, so the Apps pop-up behind this neither closes on Escape nor pulls Tab back to itself.
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onDismiss();
      } else if (event.key === "Tab") {
        event.stopPropagation();
        const controls = cardRef.current?.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled])");
        const first = controls?.[0], last = controls?.[controls.length - 1];
        if (!first || !last) return;
        if (event.shiftKey && (document.activeElement === first || document.activeElement === cardRef.current)) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      opener?.focus();
    };
  }, [onDismiss]);

  const save = async () => {
    if (!value) return;
    setSaving(true);
    setError(null);
    try {
      await onDone(value, picked);
    } catch (cause) {
      setError(t("release.saveError", { reason: cause instanceof Error ? cause.message : String(cause) }));
      setSaving(false);
    }
  };

  return (
    <div
      data-app-grant-prompt={slug}
      className="absolute inset-0 z-10 flex items-center justify-center bg-black/55 p-4 sm:p-6"
      onMouseDown={(event) => event.target === event.currentTarget && onDismiss()}
    >
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="app-grant-title"
        tabIndex={-1}
        className="flex max-h-full w-full max-w-[360px] flex-col rounded-2xl border border-hairline/50 bg-panel p-5 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <h3 id="app-grant-title" className="min-w-0 text-[15px] font-semibold text-ink">{t("apps.whichBots", { app })}</h3>
          <button type="button" aria-label={t("common.close")} onClick={onDismiss} className="-mt-1 -me-1 flex size-7 shrink-0 items-center justify-center rounded-full text-ink-secondary hover:bg-raised hover:text-ink">
            <X size={16} />
          </button>
        </div>
        <div className="mt-3 min-h-0 flex-1 overflow-y-auto">
          {value
            ? <ReleaseChoiceFields value={value} onChange={setDraft} bots={bots} seed={seed} disabled={saving} />
            : <p role="status" className="text-[13px] text-ink-secondary">{t("common.checking")}</p>}
          {asks && <div className="mt-3"><AccountChoice app={app} accounts={accounts} value={picked} onChange={setPicked} disabled={saving} /></div>}
          <p className="mt-2 text-[12px] leading-relaxed text-ink-secondary">{t("release.turnsOn")}</p>
          {error && <p role="alert" className="mt-2 text-[12px] text-danger">{error}</p>}
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onDismiss} disabled={saving} className="ui-button ui-button-sm ui-button-ghost">{t("release.cancel")}</button>
          <button type="button" onClick={() => void save()} disabled={saving || !value || (asks && !picked.length)} className="ui-button ui-button-sm ui-button-primary">{t("release.save")}</button>
        </div>
      </div>
    </div>
  );
}
