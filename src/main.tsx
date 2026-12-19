import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { readSessionState, rememberTeamSignIn, type SessionState } from "./lib/session";
import { bootstrapBrand, productName } from "./lib/brand";
import { loadPageLanguage } from "./lib/language-preference";
import { applySkinChoice, readSkinChoice } from "./lib/skins";
import { applyChatWidth, readChatWidth } from "./lib/chat-width";
import { applyChatTextSize, readChatTextSize } from "./lib/chat-text-size";
import { applyFont, readFont } from "./lib/fonts";
import { applySoftwareRendering } from "./lib/software-rendering";
import { loadTheme, startTheme } from "./lib/theme/runtime";
import { settleInterfaceMode } from "./lib/new-look";
import { HomeScreen } from "./components/HomeScreen";
import { PageBoundary } from "./components/PageBoundary";
import { endedBeforeReload, forgetEndedSession } from "./lib/session-ended";
import { signInGateShown } from "./lib/sign-in-gate";
import { startDesktopLaunchMarks } from "./lib/launch-marks";
import { serverFetch } from "./lib/relay-server";
import { startFirstSnapshot } from "./state/first-snapshot";
import { startStaleChunkGuard } from "./lib/stale-chunk";
import { chooseIdentityRoot, identityLinkKind } from "./identity/identity-root";
import "./styles.css";

// Before first paint; settleInterfaceMode must run before applySkin writes dmz-skin.
settleInterfaceMode();
applySkinChoice(readSkinChoice());
applyFont(readFont());
applySoftwareRendering();
applyChatWidth(readChatWidth());
applyChatTextSize(readChatTextSize());
startTheme();
const pageLanguage = loadPageLanguage();

// The app is its own chunk, so these pages don't parse it. Everywhere else its fetch starts now, alongside the session
// read, instead of after it. A failed fetch renders as a throw, so PageBoundary offers a reload.
const PAGES_WITHOUT_THE_APP = new Set(["/home", "/pair", "/desktop-viewer", "/local-app"]);
// A chunk the server no longer serves (a redeploy mid-session) reloads the tab instead of leaving it on the error page.
startStaleChunkGuard();
const loadApp = () => import("./App").catch((error: unknown) => ({ default: (): never => { throw error; } }));
const withTheApp = !PAGES_WITHOUT_THE_APP.has(location.pathname);
// Asked before the app's scripts, so it isn't queued behind them on a browser's few connections per server.
if (withTheApp) startFirstSnapshot();
const appPage = withTheApp ? loadApp() : null;
if (appPage) startDesktopLaunchMarks();

/** The server's name as its descriptor gives it, or the product's when it can't answer. */
const serverName = () => serverFetch("/.well-known/dmzbot/environment").then((res) => res.json() as Promise<{ label?: unknown }>)
  .then((descriptor) => (typeof descriptor.label === "string" ? descriptor.label : productName()), () => productName());

async function chooseRoot(): Promise<React.ReactNode> {
  const home = window.ogb?.home;
  await pageLanguage;
  if (location.pathname === "/home" && home) return <HomeScreen bridge={home} />;
  // A mailed link's page opens before any session is read; /pair is an old bookmark and shows sign in.
  const before = identityLinkKind(location.pathname) !== null || location.pathname === "/pair";
  const session: SessionState = before ? { kind: "unauthenticated", error: "" } : await readSessionState();
  if (session.kind === "unauthenticated") {
    if (!before) signInGateShown(endedBeforeReload() ? "session_ended" : "signed_out");
    return chooseIdentityRoot({ serverName: await serverName(), pathname: location.pathname === "/pair" ? "/" : location.pathname, session });
  }
  forgetEndedSession();
  if (session.kind === "session") rememberTeamSignIn(session.teamSignIn);
  if (location.pathname === "/desktop-viewer") {
    const { DesktopViewer } = await import("./components/DesktopViewer");
    return <DesktopViewer />;
  }
  if (location.pathname === "/local-app") {
    const { LocalAppWindow } = await import("./local-app-window");
    return <LocalAppWindow id={new URLSearchParams(location.search).get("id") ?? ""} />;
  }
  const { default: App } = await (appPage ?? loadApp());
  void loadTheme();
  return <App />;
}

// The window is named before the brand file is asked for: the answer only ever renames it.
document.title = productName();
void Promise.all([bootstrapBrand(), chooseRoot(), pageLanguage]).then(([, root]) => {
  createRoot(document.getElementById("root")!).render(<StrictMode><PageBoundary>{root}</PageBoundary></StrictMode>);
});
