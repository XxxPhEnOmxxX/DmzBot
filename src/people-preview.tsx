// Dev-only: real components with simulated replies at /people-preview.html.
// ?view=access|owner|conversations|mentions|presence &skin=midnight|daylight &lang=pt-br &long=1
// &state=loading|empty|error|retry|saving|saved|save-denied|owner-denied|no-manage|many &mode=narrow
import { useCallback, useEffect, useReducer, useRef, useState, type Dispatch, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { BotConversations, ThreadsPage } from "./components/bot-panel/Conversations";
import { PersonAccessSection, useShowsPersonAccess } from "./components/bot-settings/PersonAccessSection";
import { MentionMenu, teammateChoices, type MentionChoice } from "./components/MentionMenu";
import { useMenuMotion } from "./components/MenuMotion";
import { ownerMenuLabel, OwnerPicker } from "./components/TeamOwner";
import { ThreadPresenceFaces } from "./components/TeamPresence";
import { reloadIdentity } from "./identity/use-identity";
import { loadLocale, t } from "./lib/i18n";
import { applySkinChoice, SKIN_IDS, type SkinId } from "./lib/skins";
import { initialState, reducer, StoreContext, type Action, type Bot } from "./state/store";
import { applyPresenceFrame } from "./state/team-presence";
import { mayChangeOwner, ownerOf, personId, retryTeamPeople, useTeamPeople, useTeammates } from "./state/team-people";
import "./styles.css";

const params = new URLSearchParams(location.search);
const view = params.get("view") ?? "access";
const scenario = params.get("state") ?? "";
const long = params.get("long") === "1";
const skin = params.get("skin") ?? "midnight";

const NAMES = ["Ada Lovelace", "Bia Andrade", "Caio Menezes", "Dara Okonkwo", "Elis Tanaka", "Fábio Ribeiro", "Gaia Lindqvist", "Hugo Barros"];
const longName = "Maria Fernanda de Albuquerque Nogueira dos Santos Ferreira Costa";
const count = scenario === "many" ? 40 : scenario === "empty" ? 1 : NAMES.length;
const PEOPLE = Array.from({ length: count }, (_, index) => ({
  key: "p_" + String(index).padStart(2, "0") + "AbCdEfGhIjKlMnOpQrSt", name: long && index === 1 ? longName : index < NAMES.length ? NAMES[index]! : NAMES[index % NAMES.length] + " " + index,
  email: "person" + index + "@acme.test", here: index === 1 || index === 2 || index === 3, ...(index === 3 ? { managesBots: true } : {}),
}));
const MINE = {
  person: { id: "u0", email: PEOPLE[0]!.email, name: PEOPLE[0]!.name },
  permissions: scenario === "no-manage" ? ["bots.create"] : ["bots.manage", "bots.create"],
  profile: { id: "p", name: scenario === "no-manage" ? "Member" : "Manager" },
};
const now = Date.now();
const originalBot: Bot = {
  id: "payroll", name: "Payroll", title: "", description: "", notifications: true, color: "teal", unread: false,
  threadId: "main", mainThreadId: "main", messages: [], yourAccess: "edit",
  modelSelection: { instanceId: "claude", model: "claude-opus-5-5" },
  createdBy: PEOPLE[0]!.key,
  reportsTo: view === "owner" ? PEOPLE[1]?.key : undefined,
  access: { everyone: "none", people: scenario === "empty" ? {} : { [PEOPLE[1]!.key]: "chat", [PEOPLE[2]!.key]: "edit" } },
  tasks: [
    { threadId: "main", title: long ? "Planejamento das movimentações e conciliação da folha do próximo trimestre" : "Planejamento da folha", createdAt: now - 45_000 },
    { threadId: "revisao", title: "Revisão de pagamentos", createdAt: now - 90_000 },
    { threadId: "fechamento", title: "Fechamento do mês", createdAt: now - 150_000 },
  ],
};

function simulateReplies(dispatch: Dispatch<Action>) {
  const realFetch = window.fetch;
  let bot = originalBot;
  let reads = 0;
  const json = (status: number, body: unknown) => Response.json(body, { status });
  const apply = (patch: Partial<Bot>) => {
    bot = { ...bot, ...patch };
    dispatch({ type: "botPatched", bot });
    return json(200, { bot });
  };
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), location.href);
    if (url.origin !== location.origin || !url.pathname.startsWith("/api/")) return realFetch.call(window, input, init);
    const path = url.pathname;
    if (path === "/api/identity/me") return json(200, MINE);
    if (path === "/api/team/people") {
      reads += 1;
      if (scenario === "loading") return new Promise<Response>(() => {});
      if (scenario === "error" || (scenario === "retry" && reads === 1)) return json(500, { error: "unavailable" });
      return json(200, { people: PEOPLE });
    }
    if (path === "/api/bots") return json(200, { bots: [bot] });
    if (path === "/api/bots/payroll/access" && init?.method === "PUT") {
      if (scenario === "saving") return new Promise<Response>(() => {});
      if (scenario === "save-denied") return json(403, { errorKey: "serverError.identity.permission", errorParams: { permission: t("permission.bots.manage.name") } });
      const { seen: _seen, ...access } = JSON.parse(String(init.body)) as NonNullable<Bot["access"]> & { seen: unknown };
      return apply({ access });
    }
    if (path === "/api/bots/payroll/reports-to" && init?.method === "PUT") {
      if (scenario === "owner-denied") return json(403, { errorKey: "serverError.owner.inactive" });
      const { person } = JSON.parse(String(init.body)) as { person: string };
      return apply({ reportsTo: person });
    }
    return json(200, { messages: [], items: [], ok: true });
  };
}

let sendAction: Dispatch<Action> | undefined;
simulateReplies((action) => sendAction?.(action));
await loadLocale(params.get("lang") ?? "en");
applySkinChoice(SKIN_IDS.includes(skin as SkinId) ? (skin as SkinId) : "midnight");

function Frame({ children }: { children: ReactNode }) {
  return <main className="min-h-screen w-full bg-app p-6 text-ink" style={{ maxWidth: params.get("mode") === "narrow" ? 390 : 720 }}>{children}</main>;
}

function OwnerPreview({ bot, error }: { bot: Bot; error: string | null }) {
  const [open, setOpen] = useState(true);
  const trigger = useRef<HTMLButtonElement>(null);
  const team = useTeamPeople();
  const close = useCallback(() => {
    setOpen(false);
    trigger.current?.focus();
  }, []);
  const owner = ownerOf(bot, team);
  if (!team) return null;
  return <>
    {mayChangeOwner(bot, team) && <button ref={trigger} type="button" className="ui-button ui-button-md max-w-full"
      aria-haspopup="menu" aria-expanded={open} onMouseDown={(event) => event.stopPropagation()} onClick={() => setOpen(!open)}><span className="truncate">{ownerMenuLabel(bot, team)}</span></button>}
    <OwnerPicker target={open && mayChangeOwner(bot, team) ? { botId: bot.id, current: owner ? personId(owner) : null, x: 40, y: 72 } : null} onClose={close} />
    {error && <p role="alert" className={open ? "mt-96 text-[13px] text-danger" : "mt-3 text-[13px] text-danger"}>{error}</p>}
  </>;
}

function MentionsPreview({ bot }: { bot: Bot }) {
  const [draft, setDraft] = useState("@");
  const [highlight, setHighlight] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const { people } = useTeammates();
  const query = draft.startsWith("@") ? draft.slice(1) : null;
  const choices = query === null ? [] : teammateChoices(people.filter((person) => person.name.toLowerCase().includes(query.toLowerCase())));
  const active = choices[highlight];
  const motion = useMenuMotion(choices.length > 0);
  const label = t("composer.placeholder.bot", { name: bot.name });
  const pick = (choice: MentionChoice) => setDraft("@" + choice.name + " ");
  useEffect(() => { listRef.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" }); }, [highlight]);
  return <div className="relative pt-80">
    <input role="combobox" aria-label={label} aria-autocomplete="list" aria-expanded={motion.shown}
      aria-controls="preview-mentions" aria-activedescendant={active ? "composer-mention-" + active.id : undefined} value={draft} dir="auto"
      className="h-11 w-full rounded-lg border border-ink-secondary bg-composer px-3 text-ink"
      onChange={(event) => { setDraft(event.target.value); setHighlight(0); }}
      onKeyDown={(event) => {
        if (!motion.shown) return;
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          const step = event.key === "ArrowDown" ? 1 : -1;
          setHighlight((current) => (current + step + choices.length) % choices.length);
        } else if (event.key === "Enter" && active) {
          event.preventDefault();
          pick(active);
        } else if (event.key === "Escape") {
          setDraft("");
        }
      }} />
    <div id="preview-mentions" className="absolute inset-x-0 bottom-11">
      <MentionMenu listRef={listRef} motion={motion} choices={choices} highlight={highlight} onPick={pick} onHighlight={setHighlight}
        className="max-w-[calc(100%-1rem)]" />
    </div>
  </div>;
}

function Preview() {
  const [state, dispatch] = useReducer(reducer, { ...initialState, bots: [originalBot], selectedId: originalBot.id });
  const [allConversations, setAllConversations] = useState(false);
  const showsAccess = useShowsPersonAccess();
  const bot = state.bots[0]!;
  useEffect(() => {
    sendAction = dispatch;
    void reloadIdentity().then(() => retryTeamPeople());
    const timer = view === "presence" ? window.setTimeout(() => applyPresenceFrame({
      kind: "thread.presence", threadId: "main", people: PEOPLE.slice(1, 4).map((person) => person.email),
    }), 300) : undefined;
    return () => { clearTimeout(timer); sendAction = undefined; };
  }, []);
  let surface: ReactNode;
  switch (view) {
    case "owner":
      surface = <OwnerPreview bot={bot} error={state.error} />;
      break;
    case "presence":
      surface = <div className="flex items-center justify-between rounded-xl bg-card p-4"><span>{bot.name}</span><ThreadPresenceFaces threadId="main" /></div>;
      break;
    case "conversations":
      surface = allConversations ? <ThreadsPage bot={bot} /> : <BotConversations bot={bot} onOpen={() => setAllConversations(true)} />;
      break;
    case "mentions":
      surface = <MentionsPreview bot={bot} />;
      break;
    default:
      surface = showsAccess ? <PersonAccessSection bot={bot} /> : <h1 className="text-[20px] font-semibold">{bot.name}</h1>;
  }
  return <StoreContext.Provider value={{ state, dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} }}>
    <Frame>{surface}</Frame>
  </StoreContext.Provider>;
}

createRoot(document.getElementById("root")!).render(<Preview />);
