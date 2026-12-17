import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { reserveConnectionPage } from "@/lib/connector-oauth";
import { t } from "@/lib/i18n";
import { api } from "@/state/store";
import { AppsSection } from "./AppsSection";
import { MyServers, type MyServer } from "./MyServers";
import { ServiceIcon } from "./ServiceIcon";
import { Switch } from "./SettingsPrimitives";

/** GET /api/team/my-connections as a server answers it; a team's Cloud sends no `available`. */
interface Mine {
  available?: boolean;
  /** Not available only because the bot sandbox is still being checked. */
  checking?: boolean;
  ownApps?: "needs-key";
  apps?: Array<{ slug: string; name: string; connected: boolean; reconnect?: boolean }>;
  bots?: Array<{ id: string; name: string; own: boolean; allowed: boolean; sharedFolder: boolean }>;
  mcp?: MyServer[];
}

const ACTION = "inline-flex h-7 min-w-[64px] shrink-0 items-center justify-center gap-2 rounded-full bg-control/80 px-3 text-[13px] font-medium leading-5 text-ink transition-colors hover:bg-raised-hover disabled:opacity-40";
const NOTE = "px-2 text-[13px] leading-5 text-ink-secondary";
const PATH = "/api/team/my-connections";
const RECHECK_MS = 5_000;

/** A person's own accounts and the bots they serve. Nothing at all on a server without personal connections.
 * `onApps` hears which apps are listed here, so the company's catalog leaves them out: none while there is no section or
 * it is closed, when their tiles there say why. `standalone` is for when this is the whole screen: it then says that it is
 * loading, or that the read failed, where beside the catalog it says nothing. */
export function MyConnections({ onApps, standalone }: { onApps?: (slugs: string[]) => void; standalone?: boolean }) {
  const [mine, setMine] = useState<Mine | null>(null);
  const [unread, setUnread] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [signIn, setSignIn] = useState<{ slug: string; url: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reads = useRef(0);
  const said = (cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause));
  const load = useCallback(() => {
    const read = ++reads.current;
    return api<Mine>(PATH).then((answer) => {
      if (read !== reads.current) return;
      setMine(answer);
      setUnread(false);
    }, () => {
      // Refused or absent: this server or this session has none, which is not this person's error to read.
      if (read === reads.current) setUnread(true);
    });
  }, []);
  useEffect(() => {
    void load();
    // An app's sign-in finishes in another tab: coming back to this one reads what it connected.
    const refresh = () => { void load(); };
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [load]);

  useEffect(() => {
    if (!mine?.checking) return;
    const timer = setTimeout(() => { void load(); }, RECHECK_MS);
    return () => clearTimeout(timer);
  }, [mine, load]);

  const act = async (key: string, run: () => Promise<void>) => {
    setBusy(key); setError(null); setSignIn(null);
    try { await run(); } catch (cause) { said(cause); } finally { setBusy(null); }
  };
  const connect = (slug: string) => {
    const page = reserveConnectionPage();
    void act(slug, async () => {
      try {
        const { url } = await api<{ url: string }>(`${PATH}/apps/${encodeURIComponent(slug)}/connect`, { method: "POST" });
        if (!await page.open(url)) setSignIn({ slug, url });
      } catch (cause) {
        page.cancel();
        throw cause;
      }
    });
  };
  const disconnect = (slug: string) => void act(slug, async () => {
    await api(`${PATH}/apps/${encodeURIComponent(slug)}`, { method: "DELETE" });
    await load();
  });
  const allow = (botId: string, allowed: boolean) => void act(botId, async () => {
    await api(`${PATH}/bots/${encodeURIComponent(botId)}`, { method: "PUT", body: JSON.stringify({ allowed }) });
    await load();
  });

  const listed = mine?.available ? (mine.apps ?? []).map((app) => app.slug).join(",") : "";
  useEffect(() => { onApps?.(listed ? listed.split(",") : []); }, [listed, onApps]);

  if (standalone && !mine) {
    return unread ? (
      <div role="alert" className="flex flex-col items-start gap-3 px-2">
        <p className="text-[13px] leading-5 text-ink-secondary">{t("connectors.empty.errorTitle")}</p>
        <button type="button" className={ACTION} onClick={() => { setUnread(false); void load(); }}>{t("connectors.action.retry")}</button>
      </div>
    ) : (
      <div className="flex items-center justify-center gap-2 py-24 text-[13px] text-ink-secondary">
        <Loader2 size={14} className="animate-spin" /> {t("connectors.loadingCatalog")}
      </div>
    );
  }
  if (!mine || mine.available === undefined) return null;
  const blocked = mine.checking ? t("serverError.connections.checking") : !mine.available ? t("serverError.connections.unavailable") : null;
  // With no Composio key there is no app to connect, but which bots her own sign-ins serve is still hers to choose.
  const needsKey = mine.ownApps === "needs-key";
  return (
    <div data-my-connections className="@container mb-5 flex flex-col gap-4">
      {error && <div role="alert" className="rounded-xl bg-danger/10 px-3 py-2 text-[12px] text-danger">{error}</div>}
      {blocked ? (
        <section>
          <h3 className="mb-1.5 px-2 text-[14px] font-semibold leading-5 text-ink">{t("myConnections.title")}</h3>
          <p className={NOTE}>{blocked}</p>
        </section>
      ) : (
        <>
          {needsKey ? (
            <section>
              <h3 className="mb-1.5 px-2 text-[14px] font-semibold leading-5 text-ink">{t("myConnections.title")}</h3>
              <p className={NOTE}>{t("myConnections.needsKey")}</p>
            </section>
          ) : (
            <AppsSection id="my-connections-apps" title={t("myConnections.title")} after={<p className={`${NOTE} mt-1.5`}>{t("myConnections.companyAccount")}</p>}>
              <p className={`${NOTE} col-span-full`}>{t("myConnections.yours")}</p>
              {(mine.apps ?? []).map((app) => (
                <div key={app.slug} data-app-tile={app.slug} className="flex min-w-0 flex-col rounded-xl px-2 py-2">
                  <div className="flex items-center gap-3">
                    <ServiceIcon card={{ logo: null, domain: null, label: app.name }} className="size-10 shrink-0 rounded-[8px]" />
                    <div className="flex min-w-0 flex-1 items-center gap-1.5">
                      <span className="truncate text-[14px] font-semibold leading-5 text-ink">{app.name}</span>
                      {app.connected && !app.reconnect && <Check size={13} strokeWidth={2.5} className="shrink-0 text-success" aria-label={t("apps.connected")} />}
                    </div>
                    <button type="button" disabled={busy !== null} className={ACTION}
                      onClick={() => (app.connected && !app.reconnect ? disconnect(app.slug) : connect(app.slug))}>
                      {busy === app.slug ? <Loader2 size={14} className="animate-spin" />
                        : app.reconnect ? t("connectors.action.reconnect") : app.connected ? t("connectors.disconnect") : t("connectors.action.connect")}
                    </button>
                  </div>
                  {signIn?.slug === app.slug && <a href={signIn.url} target="_blank" rel="noopener noreferrer" className="ms-[52px] mt-1.5 inline-block text-[12px] text-accent-text underline underline-offset-2">
                    {t("connectors.openAuthorizationPage")}
                  </a>}
                </div>
              ))}
            </AppsSection>
          )}
          <MyServers path={PATH} servers={mine.mcp ?? []} reload={load} />
          <section aria-labelledby="my-connections-bots">
            <h3 id="my-connections-bots" className="mb-1.5 px-2 text-[14px] font-semibold leading-5 text-ink">{t("myConnections.bots")}</h3>
            {(mine.bots ?? []).map((bot) => (
              <div key={bot.id} data-connection-bot={bot.id} className="flex items-start gap-3 rounded-xl px-2 py-2">
                <div className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] leading-5 text-ink">{bot.name}</span>
                  {!bot.own && <span className="block text-[12px] leading-4 text-ink-secondary">{t("myConnections.ownerConfigures")}</span>}
                  {bot.sharedFolder && <span className="block text-[12px] leading-4 text-ink-secondary">{t("myConnections.sharedFolder")}</span>}
                </div>
                <Switch checked={bot.allowed} disabled={busy !== null} aria-label={t("myConnections.allow", { bot: bot.name })} onClick={() => allow(bot.id, !bot.allowed)} />
              </div>
            ))}
          </section>
        </>
      )}
    </div>
  );
}
