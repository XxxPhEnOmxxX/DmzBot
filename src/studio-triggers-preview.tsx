// Dev-only: the triggers of a channel's link with made-up data at /studio-triggers-preview.html. Nothing of the app
// imports it, and no server is asked for anything.
// ?scene=event for an entry channel's node. ?reader=admin|stopper|viewer &skin=midnight|daylight &lang=pt-br
import { createRoot } from "react-dom/client";

import type { MessengerTriggerView, MessengerView } from "../shared/messengers";
import type { StudioView } from "../shared/studio";
import { ChannelNode } from "./components/studio/channels/ChannelNode";
import { loadLocale, setLocale } from "./lib/i18n";
import { applySkinChoice, SKIN_IDS } from "./lib/skins";
import { StoreSourceContext, type StoreSource } from "./state/store-context";
import "./styles.css";

const params = new URLSearchParams(location.search), reader = params.get("reader") ?? "admin";
const admin = reader === "admin", manages = reader !== "viewer";

const one = (id: string, name: string, more: Partial<MessengerTriggerView>): MessengerTriggerView => ({
  id, kind: "word", name, perPerson: 3, perGroup: 20, groups: [{ id: "g1", name: manages ? "Condomínio Jatobá" : null }],
  ...(manages ? { words: ["vazamento", "sem água"], instructions: "Registre a ocorrência no sistema do condomínio." } : {}),
  state: "off", responsible: "Rui Prado", day: 0, dropped: 0, revision: 1, can: { change: admin, stop: manages }, ...more,
});
const triggers: MessengerTriggerView[] = [
  one("t1", "Ocorrências", { state: "on", day: 7, dropped: 2 }),
  one("t2", "Boas-vindas", { kind: "newcomer", state: "waiting", why: "group", words: undefined }),
  one("t3", "Plantão", { kind: "down", state: "paused", why: "author-lacks-access", groups: [], words: undefined }),
  one("t4", "Portaria", { words: manages ? ["encomenda"] : undefined }),
];
const channel: MessengerView = {
  id: "c1", kind: "telegram", name: "Telegram do condomínio", place: { at: "company" }, own: false, on: true, state: "on", revision: 1, manages, gaps: {}, hidden: false,
  links: [{ id: "l1", to: { bot: "zelador", name: "Zelador" }, permissions: ["reply-direct", "groups"], preset: null, strangers: false, mandate: null, mandateBy: null, start: null, startedToday: 0, startsHeld: null, default: true, idleHours: null, serves: true, triggers }],
};
const can = (op: string) => ({ op, allowed: manages });
const groups = [["g1", "Condomínio Jatobá", "active", "follows"], ["g2", "Torre B", "active", "acts"], ["g3", "Obra Ipê", "active", "called"]] as const;
const view: StudioView = {
  version: "1", root: "company", unavailable: [], places: groups.map(([id]) => ({ node: `channel-group:${id}`, parent: "channel:c1" })),
  nodes: [{ id: "channel:c1", kind: "channel", name: channel.name, state: "on", can: [] }, ...groups.map(([id, name, state]) => ({ id: `channel-group:${id}`, kind: "channel-group", name, state, can: [] }))],
  links: [{ id: "channel-link:l1", from: "channel:c1", to: "bot:zelador", kind: "channel", state: "active", can: [can("change_link"), ...(admin ? [can("add_trigger")] : [])] },
    ...groups.map(([id]) => ({ id: `channel-group-bot:${id}/zelador`, from: `channel-group:${id}`, to: "bot:zelador", kind: "channel-group", state: "active", can: [] }))],
  items: groups.map(([id, , , mode]) => ({ id: `channel-group:${id}/group-mode`, holder: `channel-group:${id}`, family: "group-mode", name: mode, state: "on", meaning: "assigned", origin: { kind: "own" }, can: [] })),
};

// The one thing the node asks of the app's state: the bots that may be linked.
const state = { bots: [{ id: "zelador", name: "Zelador" }] } as unknown as ReturnType<StoreSource["getState"]>;
const source = { getState: () => state, subscribe: () => () => {} } as unknown as StoreSource;

// An entry channel: two slots filled, one by a rule.
const entry = params.get("scene") === "event";
const own = (holder: string, family: string, name: string, more = {}) => ({ id: `${holder}/${family}/${name}`, holder, family, name, meaning: "assigned" as const, origin: { kind: "own" as const }, can: [], ...more });
const eventView: StudioView = {
  version: "1", root: "company", unavailable: [], places: [],
  nodes: [{ id: "event-channel:e1", kind: "event-channel", name: "Pedidos da loja", state: "on", can: [can("link_event_channel"), can("turn_event_channel")] },
    ...[["estoque", "Assistente de estoque"], ["vendedor", "Vendedor"]].map(([id, name]) => ({ id: `bot:${id}`, kind: "bot", name: name!, can: [] }))],
  links: [["novo", "vendedor"], ["pago", "estoque"]].map(([slot, bot]) => ({ id: `event-channel-link:e1/${slot}/bot:${bot}`, from: "event-channel:e1", to: `bot:${bot}`, kind: "event-channel", state: "active", can: [can("unlink_event_channel")] })),
  items: [own("event-channel:e1", "event-address", "webhook"), ...(manages ? [own("event-channel:e1", "event-secret", "address", { state: "kept" }), own("event-channel:e1", "event-mandate", "Rui Prado", { state: "operate" })] : []),
    own("event-channel-link:e1/novo/bot:vendedor", "event-filter", "novo", { filter: "all" }),
    own("event-channel-link:e1/pago/bot:estoque", "event-filter", "pago", { filter: [[{ field: "situacao", is: "equals", value: "pago" }]] })],
};
const detail = {
  channel: { id: "e1", name: "Pedidos da loja", revision: 1, state: "on", canChange: manages, collecting: false, source: { mode: "webhook" }, slots: [{ slot: "novo", bots: ["vendedor"] }, { slot: "pago", bots: ["estoque"] }] },
  flow: { name: "Pedidos da loja", nodes: [{ id: "a", type: "wake", name: "Pedido novo", to: "novo" }, { id: "b", type: "wake", name: "Pedido pago", to: "pago" }] },
};
const catalog = { lists: { operators: [{ name: "equals", label: "eventChannels.state.on" }], nodes: [{ name: "wake", label: "eventChannels.state.on", form: [{ name: "to", control: "slot" }] }] } };

const answer = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
window.fetch = async (input) => {
  const path = String(input);
  if (path === "/api/messengers") return answer({ channels: [channel], policy: "allow" });
  if (path === "/api/messengers/kinds") return answer({ kinds: [{ kind: "telegram", can: { tellsNewcomers: true } }] });
  if (path === "/api/event-channels/e1") return answer(detail);
  if (path === "/api/event-channels/catalog") return answer(catalog);
  return answer({});
};

const host = document.getElementById("root");
if (host) {
  const lang = params.get("lang") ?? "pt-br";
  applySkinChoice(SKIN_IDS.find((value) => value === params.get("skin")) ?? "midnight");
  void loadLocale(lang as "pt-br").then(() => {
    setLocale(lang as "pt-br");
    createRoot(host).render(<main className="flex min-h-dvh justify-center bg-app p-4 text-ink max-sm:p-0">
      <section className="w-[320px] self-start overflow-hidden rounded-xl border border-hairline bg-menu shadow-lg max-sm:w-full max-sm:rounded-none max-sm:border-0">
        <StoreSourceContext.Provider value={source}><ChannelNode node={entry ? "event-channel:e1" : "channel:c1"} view={entry ? eventView : view} hold={() => () => {}} reload={() => {}} /></StoreSourceContext.Provider>
      </section>
    </main>);
  });
}
