import { useEffect, useState } from "react";
import { Check, Globe, Loader2 } from "lucide-react";
import { reserveConnectionPage } from "@/lib/connector-oauth";
import { t } from "@/lib/i18n";
import { api } from "@/state/store";

/** One of the company's MCP servers each person connects for themselves, as GET /api/team/my-connections lists it. */
export interface MyServer {
  name: string;
  host: string | null;
  connected: boolean;
  how: "sign-in" | "key" | null;
  offers: "sign-in" | "key";
  /** A server that signs in and also takes a key. */
  key?: boolean;
  signIn?: "no-public-address";
}

const ACTION = "inline-flex h-7 min-w-[64px] shrink-0 items-center justify-center gap-2 rounded-full bg-control/80 px-3 text-[13px] font-medium leading-5 text-ink transition-colors hover:bg-raised-hover disabled:opacity-40";
const NOTE = "px-2 text-[13px] leading-5 text-ink-secondary";
const FIELD = "h-8 w-full min-w-0 rounded-lg bg-inset px-2.5 text-[13px] text-ink placeholder:text-ink-secondary focus:outline-none focus:ring-1 focus:ring-accent/50";
const LINK = "self-start text-[12px] font-medium text-accent-text underline-offset-2 hover:underline";
const POLL_MS = 2_000;

interface Pending { name: string; url: string; flowId: string; pasteBack: boolean }

/** A person's own sign-in or key for each such server. `reload` reads the list again. */
export function MyServers({ path, servers, reload }: { path: string; servers: MyServer[]; reload(): Promise<unknown> }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [keyFor, setKeyFor] = useState<string | null>(null);
  const [key, setKey] = useState("");
  const [pasted, setPasted] = useState("");
  const [error, setError] = useState<{ name: string; text: string } | null>(null);
  const signedIn = Boolean(pending && servers.find((server) => server.name === pending.name)?.connected);

  useEffect(() => {
    if (!pending) return;
    if (signedIn) { setPending(null); return; }
    // The sign-in finishes on the provider's page, which tells nobody here.
    const timer = setInterval(() => { void reload(); }, POLL_MS);
    return () => clearInterval(timer);
  }, [pending, signedIn, reload]);

  const at = (name: string, rest = "") => `${path}/mcp/${encodeURIComponent(name)}${rest}`;
  const act = async (name: string, run: () => Promise<void>) => {
    setBusy(name); setError(null);
    try { await run(); } catch (cause) { setError({ name, text: cause instanceof Error ? cause.message : String(cause) }); } finally { setBusy(null); }
  };
  const signIn = (name: string) => {
    const page = reserveConnectionPage();
    setKeyFor(null); setPasted("");
    void act(name, async () => {
      try {
        const { auth } = await api<{ auth: { authorizationUrl: string; flowId: string; pasteBack?: boolean } }>(at(name, "/sign-in"), { method: "POST" });
        setPending({ name, url: auth.authorizationUrl, flowId: auth.flowId, pasteBack: auth.pasteBack === true });
        await page.open(auth.authorizationUrl);
      } catch (cause) {
        page.cancel();
        throw cause;
      }
    });
  };
  const complete = (name: string, flowId: string) => void act(name, async () => {
    await api(at(name, `/sign-in/${flowId}`), { method: "POST", body: JSON.stringify({ callbackUrl: pasted }) });
    setPasted("");
    await reload();
  });
  const save = (name: string) => void act(name, async () => {
    await api(at(name, "/key"), { method: "PUT", body: JSON.stringify({ value: key.trim() }) });
    setKey(""); setKeyFor(null); setPending(null);
    await reload();
  });
  const disconnect = (name: string) => void act(name, async () => {
    await api(at(name), { method: "DELETE" });
    await reload();
  });
  const openKey = (name: string) => { setKeyFor(name); setKey(""); setPending(null); setError(null); };

  if (!servers.length) return null;
  return (
    <section data-my-servers aria-labelledby="my-connections-servers">
      <h3 id="my-connections-servers" className="mb-1.5 px-2 text-[14px] font-semibold leading-5 text-ink">{t("myConnections.servers")}</h3>
      <p className={`${NOTE} mb-1`}>{t("myConnections.serversNote")}</p>
      <div className="grid grid-cols-1 gap-x-4 @[560px]:grid-cols-2">
        {servers.map((server) => {
          const waiting = pending?.name === server.name && !server.connected ? pending : null;
          const signs = server.offers === "sign-in";
          const unreachable = signs && !server.connected && server.signIn === "no-public-address";
          return (
            <div key={server.name} data-my-server={server.name} className="flex min-w-0 flex-col rounded-xl px-2 py-2">
              <div className="flex items-center gap-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-[8px] bg-raised text-ink-secondary"><Globe size={19} aria-hidden="true" /></div>
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate text-[14px] font-semibold leading-5 text-ink">{server.name}</span>
                    {server.connected && <Check size={13} strokeWidth={2.5} className="shrink-0 text-success" aria-label={t("apps.connected")} />}
                  </div>
                  <p className="truncate text-[13px] leading-[18px] text-ink-secondary" title={server.host ?? undefined}>{server.host}</p>
                </div>
                {waiting ? <button type="button" className={ACTION} onClick={() => setPending(null)}>{t("mcp.auth.cancel")}</button>
                  : keyFor === server.name ? <button type="button" className={ACTION} onClick={() => setKeyFor(null)}>{t("mcp.auth.cancel")}</button>
                    : <button type="button" className={ACTION} disabled={busy !== null || unreachable}
                        onClick={() => (server.connected ? disconnect(server.name) : signs ? signIn(server.name) : openKey(server.name))}>
                        {busy === server.name ? <Loader2 size={14} className="animate-spin" />
                          : t(server.connected ? "connectors.disconnect" : signs ? "connectors.action.connect" : "myConnections.server.addKey")}
                      </button>}
              </div>
              <div className="flex flex-col gap-1.5 ps-[52px]">
                {unreachable && <p className="mt-1.5 text-[12px] leading-4 text-ink-secondary">{t("serverError.connections.noPublicAddress")}</p>}
                {server.key && !server.connected && !waiting && keyFor !== server.name
                  && <button type="button" className={`${LINK} mt-1`} disabled={busy !== null} onClick={() => openKey(server.name)}>{t("myConnections.server.useKey")}</button>}
                {waiting && (
                  <div role="status" className="mt-1.5 flex flex-col gap-1.5 text-[12px] leading-4 text-ink-secondary">
                    <span>{t("myConnections.server.waiting")}</span>
                    <a href={waiting.url} target="_blank" rel="noopener noreferrer" className={LINK}>{t("connectors.openAuthorizationPage")}</a>
                    {waiting.pasteBack && (
                      <form className="flex flex-col items-start gap-1.5" onSubmit={(event) => { event.preventDefault(); complete(server.name, waiting.flowId); }}>
                        <span className="text-ink">{t("mcp.auth.pasteBackHint")}</span>
                        <input type="text" value={pasted} onChange={(event) => setPasted(event.target.value)} autoComplete="off" spellCheck={false}
                          aria-label={t("mcp.auth.callbackUrl")} placeholder="http://127.0.0.1:…/mcp-oauth/callback?…" className={FIELD} />
                        <button type="submit" className={ACTION} disabled={busy !== null || !pasted.trim()}>{t("mcp.auth.complete")}</button>
                      </form>
                    )}
                  </div>
                )}
                {keyFor === server.name && !server.connected && (
                  <form className="mt-2 flex items-center gap-2" onSubmit={(event) => { event.preventDefault(); save(server.name); }}>
                    <input type="password" value={key} onChange={(event) => setKey(event.target.value)} autoComplete="off" spellCheck={false} autoFocus
                      aria-label={t("myConnections.server.keyLabel", { name: server.name })} className={FIELD} />
                    <button type="submit" className={ACTION} disabled={busy !== null || !key.trim()}>{t("connectors.action.connect")}</button>
                  </form>
                )}
                {error?.name === server.name && <p role="alert" className="mt-1.5 text-[12px] text-danger">{error.text}</p>}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
