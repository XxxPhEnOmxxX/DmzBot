// Dev-only: the identity screens (sign-in, links, set-up, Settings pages) with the real components and made-up answers, served
// at /identity-preview.html; not in the packaged app. Every request is answered here, nothing leaves the page.
// ?view=sign-in|code|forgot|reset|invite|invalid|unlock|confirm|setup|setup-smtp|account|account-advanced|people|audit|security|security-env|reauth
//  &skin=midnight|daylight&lang=pt-br&long=1 (a 60-character email and a name in Arabic)
import { createElement, StrictMode, useEffect, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { SettingsLook } from "./components/SettingsPrimitives";
import { SecurityPage } from "./components/settings/pages/SecurityPage";
import { IdentityAccount } from "./identity/IdentityAccount";
import { IdentityEntry } from "./identity/identity-root";
import { IdentityAudit } from "./identity/IdentityAudit";
import { IdentityPeople } from "./identity/IdentityPeople";
import { CodePage } from "./identity/CodePage";
import { ForgotPage } from "./identity/ForgotPage";
import { InvitePage } from "./identity/InvitePage";
import { LinkActionPage } from "./identity/LinkActionPage";
import { LinkInvalidPage } from "./identity/LinkInvalidPage";
import { useReauth } from "./identity/ReauthDialog";
import { ResetPage } from "./identity/ResetPage";
import { SetupPage } from "./identity/SetupPage";
import { identityPost } from "./identity/identity-api";
import { applySkinChoice, readSkinChoice, SKIN_IDS } from "./lib/skins";
import { loadLocale } from "./lib/i18n";
import "./styles.css";

const params = new URLSearchParams(location.search);
const view = params.get("view") ?? "sign-in";
const long = params.get("long") === "1";
const email = long ? "a.very.long.address.for.a.person.with.a.long.name@subdomain.example.test" : "ada@example.test";
const name = long ? "أحمد بن عبد الرحمن الفاسي الأندلسي" : "Ada Lovelace";
const AT = Date.UTC(2026, 11, 12, 9, 0);

const SMTP = { configured: true, source: params.get("view") === "security-env" ? "env" : "settings", lastSentAt: AT, lastError: null,
  settings: { preset: "google", host: "smtp.gmail.com", port: 587, security: "starttls", user: "mail@example.test", from: "mail@example.test", passwordConfigured: true } };
const PEOPLE = [
  { id: "p1", email, name, profile: { id: "owner", kind: "owner", name: "" }, manageable: false, state: "active", locked: false, mfaException: "follow", mustChangePassword: false, lastSignInAt: AT },
  { id: "p2", email: "bo@example.test", name: "Bo Tanaka", profile: { id: "admin", kind: "admin", name: "" }, manageable: true, state: "active", locked: true, mfaException: "always", mustChangePassword: false, lastSignInAt: AT - 86_400_000 },
  { id: "p3", email: "cy@example.test", name: "", profile: { id: "member", kind: "member", name: "" }, manageable: true, state: "invited", locked: false, mfaException: "follow", mustChangePassword: false, lastSignInAt: null },
  { id: "p4", email: "di@example.test", name: "Di Okafor", profile: { id: "member", kind: "member", name: "" }, manageable: true, state: "disabled", locked: false, mfaException: "never", mustChangePassword: true, lastSignInAt: AT - 9 * 86_400_000 },
];
const ME = { person: { id: "p1", email, name, profile: { id: "admin", kind: "admin", name: "" } }, permissions: [], serverName: "MegaDmz", mfa: { required: true, reason: "permissions" }, passwordChangedAt: AT, mustChangePassword: false,
  session: { expiresAt: AT + 3_600_000, maxExpiresAt: AT + 86_400_000, reauthUntil: null }, sensitiveBlockedUntil: null };

let reauthNeeded = view === "reauth";
const ANSWERS: Array<[RegExp, string, unknown]> = [
  [/\/me\/devices$/, "GET", { devices: [
    { id: "d1", label: "Firefox on Windows", platform: "Windows", ipPrefix: "203.0.113.x", lastSeenAt: AT, current: true },
    { id: "d2", label: "Safari on iPhone with a rather long device label to wrap", platform: "iOS", ipPrefix: null, lastSeenAt: AT - 3 * 86_400_000, current: false } ] }],
  [/\/me\/tokens$/, "GET", { tokens: [{ id: "t1", name: "Nightly export", prefix: "dmzt_ab12", createdAt: AT, expiresAt: AT + 30 * 86_400_000, lastUsedAt: null }] }],
  [/\/api\/identity\/people$/, "GET", { people: PEOPLE }],
  [/\/api\/identity\/audit/, "GET", { nextBefore: 2, events: [
    { seq: 4, at: AT, actor: "p1", actorName: name, event: "password.changed", target: "p1", targetName: name, ipPrefix: "203.0.113", details: {} },
    { seq: 3, at: AT - 3_600_000, actor: "p2", actorName: "Grace Synthetic", event: "invite.sent", target: "p3", targetName: email, ipPrefix: "198.51.100", details: {} },
    { seq: 2, at: AT - 86_400_000, actor: "system", actorName: null, event: "account.locked", target: "p2", targetName: "Grace Synthetic", ipPrefix: null, details: {} } ] }],
  [/\/api\/identity\/policy$/, "GET", { inviteDomain: "example.test" }],
  [/\/api\/identity\/smtp$/, "GET", SMTP],
];
const realFetch = window.fetch.bind(window);
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.pathname : input.url;
  if (!url.startsWith("/api/")) return realFetch(input, init);
  const method = init?.method ?? "GET";
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  if (url.endsWith("/me/password") && reauthNeeded) { reauthNeeded = false; return json(401, { error: "confirm", errorKey: "serverError.identity.reauthRequired", code: "reauth_required" }); }
  if (url === "/api/identity/reauth") return json(200, { status: "done", reauthUntil: AT });
  const hit = ANSWERS.find(([pattern, verb]) => pattern.test(url) && verb === method);
  return json(hit ? 200 : 200, hit?.[2] ?? { ok: true, status: "done" });
};

function ReauthDemo() {
  const { ask, dialog } = useReauth();
  useEffect(() => { void ask(() => identityPost("/api/identity/me/password", { currentPassword: "x", newPassword: "y" })); }, [ask]);
  return <>{dialog}</>;
}

const noop = () => {};
const page = (node: ReactNode) => <div className="min-h-screen bg-app text-ink">{node}</div>;
const settings = (node: ReactNode) => page(<div className="mx-auto flex max-w-[640px] flex-col gap-6 p-6"><SettingsLook.Provider value={true}>{node}</SettingsLook.Provider></div>);

const VIEWS: Record<string, () => ReactNode> = {
  "sign-in": () => page(createElement(IdentityEntry, { serverName: "MegaDmz" })),
  code: () => page(createElement(CodePage, { challengeId: "c1", email: "a•••@example.test", onDone: noop, onBack: noop })),
  forgot: () => page(createElement(ForgotPage, { serverName: "MegaDmz", onBack: noop })),
  reset: () => page(createElement(ResetPage, { token: "t".repeat(40), email, onSignIn: noop })),
  invite: () => page(createElement(InvitePage, { token: "t".repeat(40), email, serverName: "MegaDmz", onDone: noop })),
  invalid: () => page(createElement(LinkInvalidPage, { onSignIn: noop })),
  unlock: () => page(createElement(LinkActionPage, { kind: "unlock", token: "t".repeat(40), email, onSignIn: noop })),
  confirm: () => page(createElement(LinkActionPage, { kind: "email-confirm", token: "t".repeat(40), email, onSignIn: noop })),
  setup: () => page(createElement(SetupPage, { token: "t".repeat(40), email, serverName: "MegaDmz", onDone: noop })),
  account: () => settings(createElement(IdentityAccount, { me: ME as never, advanced: false })),
  "account-advanced": () => settings(createElement(IdentityAccount, { me: ME as never, advanced: true })),
  people: () => settings(createElement(IdentityPeople, { selfId: "p1" })),
  audit: () => settings(createElement(IdentityAudit)),
  security: () => settings(createElement(SecurityPage)),
  "security-env": () => settings(createElement(SecurityPage)),
  reauth: () => settings(<><IdentityAccount me={ME as never} advanced={false} /><ReauthDemo /></>),
};

const asked = params.get("skin");
applySkinChoice((SKIN_IDS as readonly string[]).includes(asked ?? "") ? asked as never : readSkinChoice());
await loadLocale(params.get("lang") ?? "en");
createRoot(document.getElementById("root")!).render(<StrictMode>{(VIEWS[view] ?? VIEWS["sign-in"]!)()}</StrictMode>);
setTimeout(() => document.body.setAttribute("data-preview-ready", ""), 600);
