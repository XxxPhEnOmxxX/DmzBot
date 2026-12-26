// Dev-only: the identity screens (sign-in, links, set-up, Settings pages) with the real components and made-up answers, served
// at /identity-preview.html; not in the packaged app. Every request is answered here, nothing leaves the page.
// ?view=sign-in|code|forgot|reset|invite|invalid|unlock|confirm|setup|setup-smtp|account|account-advanced|security|security-env|reauth
//  |people|person|profiles|profile|profile-new|audit|groups|group|group-new|group-card
//  &skin=midnight|daylight&lang=pt-br&long=1 (a 60-character email, a name in Arabic, names of 40 characters)
//  &state=loading|empty|error (people, profiles, audit) · saving|saved|conflict|readonly|dirty|noaccess (profiles)
//   · member (groups: a person who manages none) · loading|empty|error (groups)
//   · notokens (account-advanced) &many=1 (50 profiles) &who=p4 (the person opened by view=person)
import { createElement, StrictMode, useEffect, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { SettingsLook } from "./components/SettingsPrimitives";
import { AuditSettingsPage } from "./components/settings/pages/AuditSettingsPage";
import { SecurityPage } from "./components/settings/pages/SecurityPage";
import { IdentityAccount } from "./identity/IdentityAccount";
import { GroupsPage } from "./identity/GroupsPage";
import { ApprovalCard } from "./components/ApprovalCard";
import { StoreProvider } from "./state/store";
import { IdentityEntry } from "./identity/identity-root";
import { IdentityPeople } from "./identity/IdentityPeople";
import { ProfilesPage } from "./identity/ProfilesPage";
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
import { loadLocale, t } from "./lib/i18n";
import { PERMISSIONS, type Permission } from "../shared/identity/permissions";
import "./styles.css";

const params = new URLSearchParams(location.search);
const view = params.get("view") ?? "sign-in";
const long = params.get("long") === "1";
const email = long ? "a.very.long.address.for.a.person.with.a.long.name@subdomain.example.test" : "ada@example.test";
const name = long ? "أحمد بن عبد الرحمن الفاسي الأندلسي" : "Ada Lovelace";
const AT = Date.UTC(2026, 11, 12, 9, 0);

const SMTP = { configured: true, source: params.get("view") === "security-env" ? "env" : "settings", lastSentAt: AT, lastError: null,
  settings: { preset: "google", host: "smtp.gmail.com", port: 587, security: "starttls", user: "mail@example.test", from: "mail@example.test", passwordConfigured: true } };
const state = params.get("state") ?? "";
const DAY = 86_400_000;
// The names of the approved mockups, on addresses that belong to nobody.
const longProfile = "Coordenação regional de engenharia civil".slice(0, 40);
const longPerson = "Maria Fernanda de Albuquerque Nogueira S".slice(0, 40);
const longEmail = "maria.fernanda.de.albuquerque.nogueira.santos99@example.test";

const everyday: Permission[] = ["bots.create", "rooms.create", "routines.create", "connections.own"];
// Whoever looks holds all but the two that only the server's administrator has: the editor shows them locked.
const MINE = PERMISSIONS.filter((each) => each !== "server.manage" && each !== "bots.trust" && !(state === "noaccess" && each === "profiles.manage")
  && !(state === "notokens" && each === "tokens.create"));
const profile = (id: string, name: string, permissions: readonly Permission[], people: number, over: Record<string, unknown> = {}) =>
  ({ id, kind: "custom", name, requiresCode: permissions.length > everyday.length, permissions, people, updatedAt: AT, editable: true, assignable: true, ...over });
const FIN: Permission[] = ["audit.view", "usage.manage", ...everyday];
let PROFILES = [
  profile("owner", "", PERMISSIONS, 1, { kind: "owner", requiresCode: true, editable: false, assignable: false }),
  profile("admin", "", PERMISSIONS, 1, { kind: "admin", requiresCode: true, editable: false, assignable: false }),
  profile("member", "", [...everyday, "tokens.create"], 5, { kind: "member", requiresCode: false }),
  profile("ti", "Gestor de TI", MINE, 1),
  profile("fin", "Financeiro", FIN, 3, state === "readonly" ? { editable: false } : {}),
  profile("obras", long ? longProfile : "Engenharia de obras", ["rooms.create", "bots.create"], 1),
  ...(params.get("many") === "1" ? Array.from({ length: 44 }, (_, index) => profile(`x${index}`, `Equipe ${String(index + 1).padStart(2, "0")}`, everyday.slice(0, 1 + (index % 5)), index % 4)) : []),
];
const ref = (id: string, kind = "custom", named = "") => ({ id, kind, name: named });
const person = (id: string, named: string, address: string, held: ReturnType<typeof ref>, over: Record<string, unknown> = {}) =>
  ({ id, email: address, name: named, profile: held, manageable: true, state: "active", locked: false, mfaException: "follow", mustChangePassword: false, lastSignInAt: Date.now() - DAY, ...over });
const fin = ref("fin", "custom", "Financeiro");
const PEOPLE = [
  person("p0", "Roberto Meireles", "roberto@example.test", ref("owner", "owner"), { manageable: false, lastSignInAt: Date.now() - 2 * DAY }),
  person("p1", "Ana Souza", "ana.souza@example.test", ref("ti", "custom", "Gestor de TI"), { manageable: false, lastSignInAt: Date.now() }),
  person("p2", "Carla Lima", "carla.lima@example.test", fin, { lastSignInAt: Date.now() - 3 * 3_600_000 }),
  person("p4", "Diego Prado", "diego.prado@example.test", ref("member", "member"), { locked: true }),
  person("p5", long ? longPerson : "Fernanda Nogueira de Albuquerque", long ? longEmail : "fernanda.nogueira.albuquerque@example.test", ref("obras", "custom", long ? longProfile : "Engenharia de obras"), { lastSignInAt: Date.now() - 5 * DAY }),
  person("p6", "Gustavo Martins", "gustavo.martins@example.test", ref("admin", "admin"), { manageable: false }),
  person("p7", long ? name : "Helena Vaz", long ? email : "helena.vaz@example.test", ref("member", "member"), { lastSignInAt: Date.now() - 3_600_000 }),
  person("p8", "Lucas Campos", "lucas.campos@example.test", ref("member", "member"), { lastSignInAt: Date.now() - 8 * DAY }),
  person("p9", "", "marcos@example.test", ref("member", "member"), { state: "invited", lastSignInAt: null }),
  person("p10", "Paulo Teixeira", "paulo.t@example.test", ref("member", "member"), { state: "disabled", lastSignInAt: AT - 200 * DAY }),
];
const ME = { person: { id: "p1", email: long ? email : "ana.souza@example.test", name: long ? name : "Ana Souza", profile: ref("ti", "custom", "Gestor de TI") }, permissions: MINE, serverName: "MegaDmz",
  mfa: { required: true, reason: "permissions" }, passwordChangedAt: AT, mustChangePassword: false, session: { expiresAt: AT + 3_600_000, maxExpiresAt: AT + DAY, reauthUntil: null }, sensitiveBlockedUntil: null };

const line = (seq: number, hoursAgo: number, actorName: string | null, event: string, targetName: string | null, details: Record<string, unknown> = {}, ipPrefix: string | null = "198.51.100") =>
  ({ seq, at: AT - hoursAgo * 3_600_000, actor: actorName ? "p1" : "system", actorName, event, target: "p4", targetName, ipPrefix, details });
const EVENTS = [
  line(7, 0, "Ana Souza", "profile.changed", null, { name: "Financeiro", added: "audit.view,usage.manage", requiresCode: true }),
  line(6, 1, "Ana Souza", "invite.sent", long ? longEmail : "marcos@example.test"),
  line(5, 3, "Carla Lima", "password.changed", "Carla Lima", {}, "203.0.113"),
  line(4, 20, "Ana Souza", "profile.created", null, { name: long ? longProfile : "Engenharia de obras" }),
  line(3, 26, null, "account.locked", "Diego Prado", {}, null),
  line(1, 75, "Ana Souza", "thing.from.the.future", null),
];
const ACTIVITY = { total: 2, retentionDays: 180, entries: [
  { type: "admin", at: new Date(AT - 7_200_000).toISOString(), who: "Ana Souza", what: "settings", action: "config.update", changed: ["language"] },
  { type: "admin", at: new Date(AT - DAY).toISOString(), who: "Roberto Meireles", what: "bots", action: "bot.update", target: { kind: "bot", name: "Atendimento" } },
] };

const member = state === "member";
const inGroup = (id: string, named: string, role: string, active = true) => ({ id, name: named, role, active });
const unit = (id: string, parentId: string | null, named: string, label: string, over: Record<string, unknown> = {}) =>
  ({ id, parentId, name: named, label, defaultLevel: "chat", manages: !member, ...over });
const ORG = { version: 3, reach: "coordinators", structure: !member, ...(member ? {} : { candidates: PEOPLE.filter((each) => each.name).map(({ id, name: named, email: address }) => ({ id, name: named, email: address })) }),
  movable: [{ id: "b1", name: "Balcão", unitId: "u2" }, { id: "b2", name: long ? "Atendimento de cobranças e renegociações" : "Cobranças", unitId: "u2", subgroups: true as const }, { id: "b3", name: "Estoque", unitId: null }],
  units: state === "empty" ? [] : [
    unit("u1", null, long ? longProfile : "Região Sul", "Região", { people: [inGroup("p2", "Carla Lima", "responsible")] }),
    unit("u2", "u1", "Loja Centro", "Loja", { ...(member ? {} : { coordinatorId: "b1" }), room: true, people: [inGroup("p4", "Diego Prado", "responsible"), inGroup("p7", long ? name : "Helena Vaz", "member"), inGroup("p10", "Paulo Teixeira", "member", false)] }),
    unit("u3", "u1", "Loja Norte", "Loja", member ? {} : { people: [], defaultLevel: "view" }),
    unit("u4", null, "Financeiro", "Departamento", member ? {} : { people: [] }),
  ] };

let reauthNeeded = view === "reauth";
const ANSWERS: Array<[RegExp, string, unknown]> = [
  [/\/me\/devices$/, "GET", { devices: [
    { id: "d1", label: "Firefox on Windows", platform: "Windows", ipPrefix: "203.0.113.x", lastSeenAt: AT, current: true },
    { id: "d2", label: "Safari on iPhone with a rather long device label to wrap", platform: "iOS", ipPrefix: null, lastSeenAt: AT - 3 * 86_400_000, current: false } ] }],
  [/\/me\/tokens$/, "GET", { tokens: [{ id: "t1", name: "Nightly export", prefix: "dmzt_ab12", createdAt: AT, expiresAt: AT + 30 * 86_400_000, lastUsedAt: null }] }],
  [/\/api\/identity\/me$/, "GET", ME],
  [/\/api\/org$/, "GET", ORG],
  [/\/api\/org\/units\/[^/]+\/defaults$/, "GET", { own: { soul: "Atenda pelo nome e confirme o pedido antes de fechar.", capabilityProfile: "support" }, effective: { soul: "Atenda pelo nome e confirme o pedido antes de fechar.", capabilityProfile: "support", approvalMode: "ask" } }],
  [/\/api\/instances$/, "GET", { instances: [{ instanceId: "claudeAgent", displayName: "Claude", snapshot: { state: "available", authenticated: true }, models: { options: [{ id: "opus", label: "Opus" }] } }] }],
  [/\/api\/org\/units\/[^/]+\/context$/, "GET", { updatedAt: AT, previous: { version: 3, text: "A loja abre das 9h às 18h.\nDevoluções em até 7 dias." }, inheritedBytes: long ? 23_900 : 812, maxBytes: 24_000,
    text: "A loja abre das 9h às 19h e fecha aos domingos.\nDevoluções em até 30 dias, com o comprovante.\nFale em português e chame o cliente pelo nome." }],
  [/\/api\/identity\/people$/, "GET", { people: state === "empty" ? [] : PEOPLE }],
  [/\/api\/identity\/audit\/people/, "GET", { people: PEOPLE.filter((each) => each.name).map(({ id, name: named }) => ({ id, name: named })) }],
  [/\/api\/identity\/audit/, "GET", { nextBefore: state === "empty" ? null : 1, events: state === "empty" ? [] : EVENTS }],
  [/\/api\/admin-activity/, "GET", ACTIVITY],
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
  const listed = method === "GET" && /\/api\/(org|identity\/(people|profiles|audit))(\?|$)/.test(url);
  if (listed && state === "loading") return new Promise<Response>(() => {});
  if (listed && state === "error") return json(500, { error: "unavailable" });
  if (url.endsWith("/api/identity/profiles") && method === "GET") return json(200, { profiles: state === "empty" ? [] : PROFILES });
  if (url.includes("/api/identity/profiles") && method === "PATCH") {
    if (state === "saving") return new Promise<Response>(() => {});
    if (state === "conflict") return json(409, { error: "changed", code: "profile_changed" });
    const body = JSON.parse(String(init?.body)) as { permissions: Permission[] };
    PROFILES = PROFILES.map((each) => each.id === "fin" ? { ...each, ...body, updatedAt: AT + 1 } : each);
    return json(200, { profile: PROFILES.find((each) => each.id === "fin") });
  }
  const hit = ANSWERS.find(([pattern, verb]) => pattern.test(url) && verb === method);
  return json(200, hit?.[2] ?? { ok: true, status: "done" });
};

function ReauthDemo() {
  const { ask, dialog } = useReauth();
  useEffect(() => { void ask(() => identityPost("/api/identity/me/password", { currentPassword: "x", newPassword: "y" })); }, [ask]);
  return <>{dialog}</>;
}

const noop = () => {};
const page = (node: ReactNode) => <div className="min-h-screen bg-app text-ink">{node}</div>;
const settings = (node: ReactNode) => page(<div className="mx-auto flex max-w-[680px] flex-col gap-6 px-3 py-4 sm:px-8 sm:py-6"><SettingsLook.Provider value={true}>{node}</SettingsLook.Provider></div>);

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
  people: () => settings(<IdentityPeople selfId="p1" />),
  person: () => settings(<IdentityPeople selfId="p1" />),
  profiles: () => settings(<ProfilesPage />),
  profile: () => settings(<ProfilesPage />),
  "profile-new": () => settings(<ProfilesPage />),
  audit: () => settings(<AuditSettingsPage />),
  security: () => settings(createElement(SecurityPage)),
  "security-env": () => settings(createElement(SecurityPage)),
  groups: () => settings(<GroupsPage />),
  group: () => settings(<StoreProvider><GroupsPage /></StoreProvider>),
  "group-new": () => settings(<GroupsPage />),
  "group-card": () => page(<div className="mx-auto flex max-w-[680px] flex-col gap-4 p-4"><StoreProvider>{[false, true].map((done) => (
    <ApprovalCard key={String(done)} bot={{ name: "DmzBot" }} threadId="t1" message={{ id: String(done), role: "bot", kind: "options", at: AT, card: {
      title: done ? "Grupos alterados" : "Mudar os grupos?", subtitle: 'Motivo: pedido\nColocar Helena Vaz (helena.vaz@example.test) em "Loja Centro" como membro.', requestId: String(done), tool: "set_up_org", options: done ? [] : ["Confirm", "Cancel"],
      ...(done ? { answered: "allow", autoApplied: true } : {}),
      orgRequest: { requestId: String(done), botId: "b", threadId: "t1", person: "p", reason: "pedido", operations: [], ...(done ? { undo: [], version: 1 } : {}) } } }} />
  ))}</StoreProvider></div>),
  reauth: () => settings(<><IdentityAccount me={ME as never} advanced={false} /><ReauthDemo /></>),
};

const asked = params.get("skin");
applySkinChoice((SKIN_IDS as readonly string[]).includes(asked ?? "") ? asked as never : readSkinChoice());
await loadLocale(params.get("lang") ?? "en");
createRoot(document.getElementById("root")!).render(<StrictMode>{(VIEWS[view] ?? VIEWS["sign-in"]!)()}</StrictMode>);

/** Clicks what a state needs clicked, waiting for each thing to be on screen. */
async function click(find: () => HTMLElement | null | undefined) {
  for (let tries = 0; tries < 100; tries += 1) {
    const found = find();
    if (found) { found.click(); return; }
    await new Promise((done) => setTimeout(done, 100));
  }
}
const row = (title: string) => () => [...document.querySelectorAll("li")].find((each) => each.querySelector("[data-data-list-title]")?.textContent === title)?.querySelector<HTMLElement>("[data-data-list-open]");
const button = (label: string) => () => [...document.querySelectorAll<HTMLElement>("button")].find((each) => each.textContent === label);
if (view === "person") await click(row(PEOPLE.find((each) => each.id === (params.get("who") ?? "p4"))!.name));
if (view === "group") await click(row(params.get("who") ?? "Loja Centro"));
if (view === "group-new") await click(button(t("org.new")));
if (view === "profile-new") await click(button(t("identity.profiles.new")));
if (view === "profile") {
  await click(row("Financeiro"));
  if (["dirty", "saving", "saved", "conflict"].includes(state)) {
    await click(() => [...document.querySelectorAll<HTMLElement>("[role=switch]")].find((each) => document.getElementById(each.getAttribute("aria-labelledby") ?? "")?.textContent === t("permission.tokens.create.name")));
    if (state !== "dirty") await click(button(t("common.save")));
  }
}
setTimeout(() => document.body.setAttribute("data-preview-ready", ""), 600);
