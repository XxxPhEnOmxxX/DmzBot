// @vitest-environment happy-dom
// Who operates a bot, in its settings: added and removed by who manages it, read by who only uses it, and nowhere
// while the single line is off.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Bot } from "@/state/store";
import type { BotOperatorsView, OperatorView } from "../../../shared/bot-operators";

const server = vi.hoisted(() => ({ calls: [] as Array<{ path: string; method: string; body: unknown }>, view: {} as unknown, refuse: "", singleLine: true }));
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  api: vi.fn(async (path: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) as { operators: string[]; seen: string[] } : undefined;
    server.calls.push({ path, method: init?.method ?? "GET", body: body && { operators: body.operators } });
    if (body) expect(body.seen, "what it goes over").toEqual((server.view as BotOperatorsView).operators.map(({ key }) => key));
    if (server.refuse) throw new Error(server.refuse);
    if (body) server.view = { ...server.view as BotOperatorsView, operators: body.operators.map((key) => KNOWN.find((one) => one.key === key)) };
    return server.view;
  }),
}));
vi.mock("@/state/store-select", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store-select")>(),
  useStoreSelector: (read: (state: unknown) => unknown) => read({ config: { features: { singleLine: server.singleLine } }, bots: [] }),
}));

const { setTeamPeople } = await import("@/state/team-people");
const { OperatorsSection } = await import("./OperatorsSection");

const KNOWN: OperatorView[] = [{ key: "person:p_ada", name: "Ada" }, { key: "person:p_bob", name: "Bob" }, { key: "bot:helper", name: "Helper" }];
const [ADA, BOB, HELPER] = KNOWN as [OperatorView, OperatorView, OperatorView];
const person = (key: string, name: string) => ({ key, email: `${name.toLowerCase()}@acme.test`, name, role: "member" });
const orders = (fields: Partial<Bot> = {}): Bot => ({
  id: "orders", threadId: "t", name: "Orders", title: "", description: "", notifications: true, color: "teal", unread: false,
  modelSelection: { instanceId: "claude", model: "m" }, messages: [], ...fields,
});

let host: HTMLDivElement;
let root: Root;
const settle = async () => { for (let i = 0; i < 4; i++) await new Promise((resolve) => setTimeout(resolve, 0)); };
const show = async (view: BotOperatorsView, bot = orders()) => {
  server.view = view;
  flushSync(() => root.render(createElement(OperatorsSection, { bot })));
  await settle();
};
const shown = () => [...host.querySelectorAll("[data-operator]")].map((row) => row.getAttribute("data-operator"));
const field = () => host.querySelector<HTMLInputElement>('input[role="combobox"]');
const remove = (name: string) => host.querySelector<HTMLButtonElement>(`button[aria-label="Remove ${name} from operators"]`);
const press = async (key: string) => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); await settle(); };

beforeEach(() => {
  Object.assign(server, { calls: [], refuse: "", singleLine: true });
  setTeamPeople({ people: [person("p_ada", "Ada"), person("p_bob", "Bob")], me: null, admin: true, needsYou: [], perPerson: true });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { flushSync(() => root.unmount()); host.remove(); setTeamPeople(null); });

it("adds a person and a connected bot from the keyboard, and removes one", async () => {
  await show({ operators: [ADA], mayChange: true, connectable: [{ id: "helper", name: "Helper" }] });
  field()!.focus();
  await settle();
  expect([...host.querySelectorAll('[role="option"]')].map((row) => row.getAttribute("data-share-suggestion"))).toEqual([BOB.key, HELPER.key]);
  await press("ArrowDown");
  await press("Enter");
  expect(server.calls.at(-1)).toEqual({ path: "/api/bots/orders/operators", method: "PUT", body: { operators: [ADA.key, HELPER.key] } });
  expect(shown()).toEqual([ADA.key, HELPER.key]);
  remove("Ada")!.click();
  await settle();
  expect(server.calls.at(-1)!.body).toEqual({ operators: [HELPER.key] });
  expect(shown()).toEqual([HELPER.key]);
  expect(document.activeElement).toBe(field());
});

it("adds and takes off over what someone else did while this list was open", async () => {
  await show({ operators: [ADA, BOB], mayChange: true, connectable: [{ id: "helper", name: "Helper" }] });
  server.view = { ...server.view as BotOperatorsView, operators: [ADA] };
  field()!.focus();
  await settle();
  await press("ArrowDown");
  await press("Enter");
  expect(server.calls.at(-1)!.body, "Bob was taken off by someone else").toEqual({ operators: [ADA.key, HELPER.key] });
  server.view = { ...server.view as BotOperatorsView, operators: [HELPER] };
  remove("Helper")!.click();
  await settle();
  expect(server.calls.at(-1)!.body).toEqual({ operators: [] });
  expect(shown()).toEqual([]);
});

it("shows who only uses the bot the list with nothing to change it, and says so when it is empty", async () => {
  await show({ operators: [ADA, HELPER], mayChange: false });
  expect(shown()).toEqual([ADA.key, HELPER.key]);
  expect(host.querySelectorAll("button, input")).toHaveLength(0);
  flushSync(() => root.render(null));
  await show({ operators: [], mayChange: false });
  expect(host.textContent).toContain("No operators");
  expect(host.querySelectorAll("button, input")).toHaveLength(0);
});

it("is nowhere, and asks the server nothing, while the single line is off or on a person's own bot", async () => {
  server.singleLine = false;
  await show({ operators: [ADA], mayChange: true });
  expect(host.textContent).toBe("");
  server.singleLine = true;
  await show({ operators: [ADA], mayChange: true }, orders({ defaultBot: { person: "p_ada" } } as Partial<Bot>));
  expect(host.textContent).toBe("");
  expect(server.calls).toEqual([]);
});

it("puts the list back and says why when the server refuses", async () => {
  await show({ operators: [ADA, BOB], mayChange: true, connectable: [] });
  server.refuse = "Only a person with an active account can be an operator.";
  remove("Bob")!.click();
  await settle();
  expect(shown()).toEqual([ADA.key, BOB.key]);
  expect(host.querySelector('[role="alert"]')!.textContent).toBe(server.refuse);
});

it("marks the ones that count for nothing now, and offers another try when the list cannot be read", async () => {
  await show({ operators: [{ ...ADA, inactive: true }, { ...HELPER, inactive: true }], mayChange: true, connectable: [] });
  expect([...host.querySelectorAll("[data-operator]")].map((row) => [...row.querySelectorAll("span.block")].map((line) => line.textContent))).toEqual([["Ada", "Account disabled"], ["Helper", "No longer connected"]]);
  flushSync(() => root.render(null));
  server.refuse = "down";
  await show({ operators: [ADA], mayChange: true });
  server.refuse = "";
  const again = [...host.querySelectorAll("button")].find((one) => one.textContent === "Try again")!;
  again.click();
  await settle();
  expect(shown()).toEqual([ADA.key]);
});
