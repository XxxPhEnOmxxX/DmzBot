// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { channelCatalog } from "../../../server/event-channels/catalog";
import { validateFlow } from "../../../server/event-channels/format";
import { FORM_CONTROLS, type FlowDocument } from "../../../shared/event-channel";
import { type ChannelContent, type ChannelEdit, editChannel } from "../../../shared/event-channel-edits";
import { channelLists } from "../../../server/event-channels/registry/index";
import { BY_BOT } from "@/lib/flow-options";
import { setLocale } from "@/lib/i18n";
import { NodePanel, type NodePanelProps } from "./NodePanel";

const FLOWS = ["alarms", "contact-form", "poll-orders", "repository", "shared-inbox", "stock", "work-orders"];
const load = (name: string) => JSON.parse(readFileSync(join(import.meta.dirname, `../../../server/testing/fixtures/event-flows/format-1/${name}.json`), "utf8")) as FlowDocument;
const catalog = channelCatalog(), bots = [{ id: "ana", name: "Ana" }, { id: "bia", name: "Bia" }, { id: "caio", name: "Caio" }], teams = [{ key: "k-sales", name: "Sales" }];

let container: HTMLDivElement, root: Root, content: ChannelContent, step: string, gestures: ChannelEdit[][];
const onOpen = vi.fn(), onClose = vi.fn();
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  gestures = []; onOpen.mockReset(); onClose.mockReset();
  container = document.body.appendChild(document.createElement("div")); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); document.body.replaceChildren(); vi.unstubAllGlobals(); });

const draw = (more: Partial<NodePanelProps> = {}) => {
  const node = content.flow.nodes.find(({ id }) => id === step);
  root.render(node ? createElement(NodePanel, { catalog, content, node, bots, teams, groups: [], problems: [], onOpen, onClose, onEdit: (...edits) => { gestures.push(edits); const next = editChannel(content, edits); expect(next.refused).toEqual([]); content = next.content; draw(more); }, ...more }) : null);
};
/** The panel over a real draft: what it asks for is applied, and it is drawn again. */
async function open(flow: string | FlowDocument, id: string, more: Partial<NodePanelProps> = {}) {
  content = { flow: typeof flow === "string" ? load(flow) : flow, slots: {}, log: true }; step = id;
  await act(async () => draw(more));
}
const now = () => content.flow.nodes.find(({ id }) => id === step)!;
const option = (path: string) => container.querySelector<HTMLElement>(`[data-option="${path}"]`)!;
const one = <Kind extends HTMLElement>(within: ParentNode, selector: string) => { const found = within.querySelector<Kind>(selector); expect(found, selector).toBeTruthy(); return found!; };
const named = (within: ParentNode, selector: string, name: string) => { const found = [...within.querySelectorAll<HTMLElement>(selector)].find((item) => (item.getAttribute("aria-label") ?? item.closest("label")?.textContent ?? item.textContent) === name || item.textContent === name); expect(found, `${selector} ${name}`).toBeTruthy(); return found!; };
const write = (input: HTMLElement, value: string) => act(async () => {
  const kind = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement : input instanceof HTMLSelectElement ? HTMLSelectElement : HTMLInputElement;
  Object.getOwnPropertyDescriptor(kind.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event(kind === HTMLSelectElement ? "change" : "input", { bubbles: true }));
});
const click = (target: HTMLElement) => act(async () => target.click());

describe("the panel of a step", () => {
  it("opens every step of every example without changing it, each option in words", async () => {
    const seen = new Set<string>();
    for (const name of FLOWS) for (const { id } of load(name).nodes) {
      await open(name, id);
      for (const label of container.querySelectorAll("[data-option]")) seen.add(label.getAttribute("data-option")!);
      expect(container.textContent, `${name} ${id}`).not.toMatch(/eventChannels?\./);
      await act(async () => root.render(null));
    }
    expect(gestures).toEqual([]);
    expect(seen.size).toBeGreaterThan(20);
  });

  it("names no type of step in its code", () => {
    for (const file of ["NodePanel.tsx", "OptionForm.tsx", "controls/typed.tsx", "controls/picks.tsx", "controls/slots.tsx", "controls/fields.tsx", "controls/entries.tsx", "controls/cases.tsx"]) {
      const code = readFileSync(join(import.meta.dirname, file), "utf8");
      for (const { name } of catalog.lists.nodes) expect(code, `${file} ${name}`).not.toMatch(new RegExp(`["'\`]${name}["'\`]`));
    }
  });

  it("gives every control a name a screen reader says", async () => {
    for (const control of FORM_CONTROLS) {
      const grown = structuredClone(catalog);
      grown.lists.nodes.push({ ...grown.lists.nodes[0]!, name: "gate", form: [{ name: "x", control, label: "Something", ...(control === "choice" ? { choices: ["a"] } : {}), ...(["entry", "entries", "named-entries"].includes(control) ? { list: "read" as const } : {}) }] });
      await open({ ...load("contact-form"), nodes: [...load("contact-form").nodes, { id: "gate", type: "gate" }] }, "gate", { catalog: grown });
      for (const field of option("x").querySelectorAll("input, select, textarea, button")) expect(field.getAttribute("aria-label") || field.closest("label")?.textContent || field.textContent, `${control} ${field.outerHTML}`).toBeTruthy();
      expect(option("x").querySelector("input, select, textarea, button"), control).toBeTruthy();
    }
  });

  it("names the step, and an empty name gives the type's back", async () => {
    await open("work-orders", "gather");
    expect(one(container, "fieldset label").textContent).toContain("Step name");
    await write(one(container, "fieldset input"), "Wait for more");
    expect(one(container, "h2").textContent).toBe("Wait for more");
    await write(one(container, "fieldset input"), "");
    expect(now()).not.toHaveProperty("name");
  });

  it("deletes the step and closes", async () => {
    await open("work-orders", "gather");
    await click(named(container, "button", "Delete step"));
    expect(gestures).toEqual([[{ remove: "gather" }]]);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("only shows, for who may not change it", async () => {
    await open("work-orders", "call", { onEdit: undefined });
    expect(one<HTMLFieldSetElement>(container, "fieldset").disabled).toBe(true);
    expect(container.textContent).not.toContain("Delete step");
  });

  it("says what is wrong beside the option it is in, and the rest at the top", async () => {
    await open("work-orders", "call", { problems: [{ code: "unknown-field", node: "call", option: "fields", name: "ghost", message: "x" }, { code: "loose-node", node: "call", message: "x" }, { code: "dead-end", node: "other", message: "x" }] });
    expect(option("fields").textContent).toContain("The source has no field ghost.");
    expect(one(container, "ul").textContent).toContain("Nothing leads to this step.");
    expect(container.textContent).not.toContain("leads nowhere");
  });
});

describe("what is typed", () => {
  it("keeps seconds and minutes on the page and milliseconds in the flow", async () => {
    await open("work-orders", "gather");
    await write(one(option("ms"), "input"), "1,5");
    expect(now().ms).toBe(1_500);
    await write(one(option("ms"), "select"), "60000");
    expect(now().ms).toBe(90_000);
    expect(one<HTMLInputElement>(option("ms"), "input").value).toBe("1,5");
  });

  it("keeps a half-written number on the page and out of the flow", async () => {
    await open("work-orders", "call");
    const was = now().perMinute;
    await write(one(option("perMinute"), "input"), "ten");
    expect(now().perMinute).toBe(was);
    expect(one<HTMLInputElement>(option("perMinute"), "input").value).toBe("ten");
    expect(option("perMinute").textContent).toContain("Write a whole number.");
    await write(one(option("perMinute"), "input"), "12");
    expect(now().perMinute).toBe(12);
    await write(one(option("perMinute"), "input"), "");
    expect(now()).not.toHaveProperty("perMinute");
  });

  it("shows the value again when it changed elsewhere, as undoing does", async () => {
    await open("work-orders", "call");
    const before = content;
    await write(one(option("instructions"), "textarea"), "Something else.");
    content = before; await act(async () => draw());
    expect(one<HTMLTextAreaElement>(option("instructions"), "textarea").value).toBe(before.flow.nodes.find(({ id }) => id === "call")!.instructions);
  });

  it("takes one value a line, and leaves the empty line being written", async () => {
    await open("work-orders", "call");
    await write(one(option("needs"), "textarea"), "mcp:orders\n");
    expect(now().needs).toEqual(["mcp:orders"]);
    expect(one<HTMLTextAreaElement>(option("needs"), "textarea").value).toBe("mcp:orders\n");
  });

  it("turns hours into never and back to the default", async () => {
    await open("work-orders", "order");
    await click(one(option("idleHours"), "input[type=checkbox]"));
    expect(now().idleHours).toBe("never");
    await click(one(option("idleHours"), "input[type=checkbox]"));
    expect(now()).not.toHaveProperty("idleHours");
  });
});

describe("what is picked", () => {
  it("writes an entry the way the catalog says: an object with its options, or its name", async () => {
    await open("contact-form", "in");
    await write(one(option("auth"), "select"), "header-secret");
    expect(now().auth).toEqual({ kind: "header-secret" });
    await write(one(option("auth.header"), "input"), "X-Key");
    expect(now().auth).toEqual({ kind: "header-secret", header: "X-Key" });
    await write(one(option("body"), "select"), "json");
    expect(now().body).toBe("json");
    expect(validateFlow(content.flow)).toMatchObject({ ok: true });
  });

  it("changing how events arrive takes the other way's options along", async () => {
    await open("contact-form", "in");
    await write(one(option("mode"), "select"), "poll");
    expect(now()).toMatchObject({ mode: "poll" });
    for (const gone of ["auth", "body", "verify"]) expect(now()).not.toHaveProperty(gone);
    expect(now().fields).toBeTruthy();
    expect(option("poll.everyMinutes")).toBeTruthy();
    expect(gestures).toHaveLength(1);
  });

  it("changes one option of a group and keeps the others", async () => {
    await open("work-orders", "in");
    const { event } = now() as unknown as { event: Record<string, unknown> };
    await write(one(option("event.at"), "input"), "sent.at");
    expect(now().event).toEqual({ ...event, at: "sent.at" });
  });

  it("checks fields in and out, and one the source lost can still be taken out", async () => {
    const flow = load("contact-form");
    (flow.nodes[1]!.fields as string[]).push("ghost");
    await open(flow, "call");
    await click(named(option("fields"), "input", "ghost"));
    await click(named(option("fields"), "input", "phone"));
    expect(now().fields).toEqual(["topic", "words", "phone"]);
  });
});

it("says once what is wrong inside a picked entry, beside the option it is in", async () => {
  await open("contact-form", "in");
  await write(one(option("auth"), "select"), "header-secret");
  await act(async () => draw({ problems: [{ code: "secret", node: "in", option: "auth.header", message: "x" }] }));
  expect(option("auth.header").textContent).toContain("There is a password or key here.");
  expect(option("auth").textContent!.split("There is a password or key here.")).toHaveLength(2);
});

it("a group whose last option goes is gone too", async () => {
  const flow = load("contact-form");
  flow.nodes[0]!.event = { at: "sent_at" };
  await open(flow, "in");
  await write(one(option("event.at"), "input"), "");
  expect(now()).not.toHaveProperty("event");
});

it("a slot named by an option is filled in the same gesture that names it", async () => {
  await open("contact-form", "in");
  await write(one(option("mode"), "select"), "poll");
  gestures = [];
  await write(one(option("poll.as"), "select"), "bot:ana");
  expect(gestures).toHaveLength(1);
  expect(now().poll).toMatchObject({ as: "bot" });
  expect(content.slots).toEqual({ bot: { bots: ["ana"] } });
});

describe("fields, rules and destinations", () => {
  it("Enter does not add a field whose name is taken", async () => {
    await open("contact-form", "in");
    const name = one<HTMLInputElement>(option("fields"), 'input[aria-label="New field name"]');
    await write(name, "topic");
    await act(async () => void name.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(gestures).toEqual([]);
  });

  it("adds a field the server takes, and says what is wrong with a name", async () => {
    await open("contact-form", "in");
    const name = one<HTMLInputElement>(option("fields"), 'input[aria-label="New field name"]');
    await write(name, "Bad name");
    expect(option("fields").textContent).toContain("Start with a lower-case letter.");
    await write(name, "topic");
    expect(option("fields").textContent).toContain("There is already a field with this name.");
    await write(name, "city");
    await click(named(option("fields"), "button", "Add"));
    const place = one<HTMLInputElement>(container, '[data-field="city"] [role=group] input[type=text]');
    await write(place, "address.city");
    expect((now().fields as Record<string, unknown>).city).toEqual({ kind: "text", path: { "*": "address.city" } });
    expect(validateFlow(content.flow)).toMatchObject({ ok: true });
  });

  it("puts a field in a different place for one type of event", async () => {
    await open("work-orders", "in");
    const [type] = (now().event as { types: string[] }).types, [name, field] = Object.entries(now().fields as Record<string, { path: Record<string, string> }>).find(([, { path }]) => !Object.hasOwn(path, type!))!;
    await click(one(container, `[data-field="${name}"] button`));
    await write(one(container, `[data-field="${name}"] select[aria-label="Different for a type of event"]`), type!);
    await write([...container.querySelectorAll<HTMLElement>(`[data-field="${name}"] [role=group] label input[type=text]`)].at(-1)!, "other.place");
    expect((now().fields as Record<string, { path: unknown }>)[name]!.path).toEqual({ ...field.path, [type!]: "other.place" });
  });

  it("the id's places are a list until a type has its own", async () => {
    await open("contact-form", "in");
    await write(one(option("event.id"), "textarea"), "form_id");
    expect(now().event).toMatchObject({ id: ["form_id"] });
  });

  it("writes a rule by hand, with the values the field may have", async () => {
    const flow = load("contact-form");
    flow.nodes.push({ id: "rules", type: "decide" });
    flow.links = [["in", "rules"]];
    await open(flow, "rules");
    await click(named(container, "button", "Add rule"));
    await write(one(container, 'select[aria-label="Field"]'), "topic");
    await write(one(container, 'select[aria-label="Comparison"]'), "equals");
    await write(one(container, '[data-option="cases.0.when.0.value"] select'), "press");
    expect(now().cases).toEqual([{ port: "rule", when: [{ field: "topic", is: "equals", value: "press" }] }]);
    content = editChannel(content, [{ link: ["rules.rule", "call"] }]).content;
    expect(validateFlow(content.flow)).toMatchObject({ ok: true });
    await write(one(container, 'select[aria-label="Comparison"]'), "not-equals");
    expect(now().cases).toMatchObject([{ when: [{ is: "not-equals", value: "press" }] }]);
    await write(one(container, 'select[aria-label="Comparison"]'), "in");
    expect((now().cases as { when: object[] }[])[0]!.when[0]).toEqual({ field: "topic", is: "in" });
  });

  it("takes a rule out with its link, in one gesture", async () => {
    await open("work-orders", "rules");
    const first = (now().cases as { port: string }[])[0]!.port, link = content.flow.links.find(([from]) => from === `rules.${first}`)!;
    expect(link).toBeTruthy();
    await click(named(container, "button", "Remove Rule 1"));
    expect(gestures).toHaveLength(1);
    expect(content.flow.links).not.toContainEqual(link);
    expect((now().cases as { port: string }[]).map(({ port }) => port)).not.toContain(first);
  });

  it("changes the order of the rules and leaves their links", async () => {
    await open("work-orders", "rules");
    const ports = () => (now().cases as { port: string }[]).map(({ port }) => port), [one1, two, ...rest] = ports(), links = content.flow.links;
    await click(named(container, "button", "Move Rule 1 down"));
    expect(ports()).toEqual([two, one1, ...rest]);
    expect(content.flow.links).toEqual(links);
  });

  it("fills a slot with a bot, a department or several bots", async () => {
    await open("contact-form", "call");
    const who = () => one<HTMLSelectElement>(container, '[data-destination="0"] select[aria-label="Who to wake: sales"]');
    await write(who(), "bot:ana");
    expect(content.slots).toEqual({ sales: { bots: ["ana"] } });
    await write(one(container, '[data-destination="0"] select[aria-label="Add another bot"]'), "caio");
    expect(content.slots).toEqual({ sales: { bots: ["ana", "caio"] } });
    await click(named(container, "button", "Remove Ana"));
    await write(who(), "team:k-sales");
    // By the key the department keeps when it is renamed, and said by its name.
    expect(content.slots).toEqual({ sales: { team: "k-sales" } });
    expect(who().selectedOptions[0]!.textContent).toBe("Sales department");
    await write(who(), "");
    expect(content.slots).toEqual({});
  });

  it("asks for the one bot whose access is used: no second one, and no department", async () => {
    await open("poll-orders", "in");
    const who = () => one<HTMLSelectElement>(option("poll.as"), "select"), offered = () => [...who().options].map(({ value }) => value).filter(Boolean);
    expect(offered()).toEqual(bots.map(({ id }) => `bot:${id}`));
    await write(who(), "bot:ana");
    expect(content.slots).toEqual({ reader: { bots: ["ana"] } });
    expect(option("poll.as").querySelectorAll("select")).toHaveLength(1);
    await write(who(), "bot:caio");
    expect(content.slots).toEqual({ reader: { bots: ["caio"] } });
  });

  it.each([["contact-form", "call", "to", "sales"], ["poll-orders", "in", "poll.as", "reader"]])("offers no bot of one person in %s, and names one that is already there", async (flow, id, path, slot) => {
    const mine = { id: "mine", name: "DmzBot", personal: true }, who = () => one<HTMLSelectElement>(option(path), path === "to" ? 'select[aria-label^="Who to wake"]' : "select"), values = () => [...who().options].map(({ value }) => value).filter(Boolean);
    await open(flow, id, { bots: [...bots, mine], teams: [] });
    expect(values()).toEqual(bots.map((bot) => `bot:${bot.id}`));
    content = { ...content, slots: { [slot]: { bots: ["mine"] } } };
    await act(async () => draw({ bots: [...bots, mine], teams: [] }));
    expect(who().selectedOptions[0]!.textContent).toBe("DmzBot");
    expect(option(path).textContent).not.toContain("There is no bot to choose yet");
    const another = option(path).querySelector<HTMLSelectElement>('select[aria-label="Add another bot"]');
    if (another) expect([...another.options].map(({ value }) => value)).not.toContain("mine");
  });

  it.each([["en", "There is no bot to choose yet. A bot that belongs to one person can't be used here."], ["pt-br", "Ainda não há bot para escolher. O bot de uma pessoa não pode ser usado aqui."]])("says in %s why there is nobody to choose", async (locale, words) => {
    setLocale(locale);
    try {
      await open("poll-orders", "in", { bots: [{ id: "mine", name: "DmzBot", personal: true }], teams });
      expect(option("poll.as").textContent).toContain(words);
      await open("contact-form", "call", { bots: [], teams });
      expect(option("to").textContent, "a department can be chosen").not.toContain(words);
    } finally { setLocale("en"); }
  });

  it("shows several bots or a department already there, to be put right", async () => {
    await open("poll-orders", "in");
    content = { ...content, slots: { reader: { bots: ["ana", "caio"] } } };
    await act(async () => draw());
    expect(option("poll.as").querySelector("select")).toBeNull();
    await click(named(option("poll.as"), "button", "Remove Ana"));
    expect(content.slots).toEqual({ reader: { bots: ["caio"] } });
    content = { ...content, slots: { reader: { team: "k-sales" } } };
    await act(async () => draw());
    expect(one<HTMLSelectElement>(option("poll.as"), "select").selectedOptions[0]!.textContent).toBe("Sales department");
  });

  it("a new destination gets a slot of its own, with who fills it, in one gesture", async () => {
    await open("contact-form", "call");
    await write(one(container, '[data-destination="0"] select[aria-label="Who to wake: sales"]'), "bot:ana");
    await click(named(container, "button", "Add destination"));
    gestures = [];
    await write(one(container, '[data-destination="2"] select[aria-label^="Who to wake"]'), "bot:bia");
    expect(gestures).toHaveLength(1);
    expect((now().to as object[])[2]).toEqual({ slot: "bot" });
    expect(content.slots).toMatchObject({ sales: { bots: ["ana"] }, bot: { bots: ["bia"] } });
    expect(content.slots).not.toHaveProperty("press");
  });

  it("shows that a bot it may not see is there, without its id", async () => {
    await open("contact-form", "call");
    content = { ...content, slots: { sales: { bots: ["hidden-one"] } } };
    await act(async () => draw());
    expect(container.textContent).toContain("A bot you don't see");
    expect(container.textContent).not.toContain("hidden-one");
  });
});

describe("events from inside", () => {
  const fields = () => now().fields as Record<string, { path: Record<string, string>; values?: string[] }>;
  const event = (type: string) => one(container, `[data-entry="${type}"]`);
  const add = async (type: string) => { await write(one(option("internal"), 'input[aria-label="New event name"]'), type); await click(named(option("internal"), "button", "Add")); };
  const from = (type: string, kind: string) => write(one(event(type), 'select[aria-label="Where it comes from"]'), kind);
  const problems = () => { const checked = validateFlow(content.flow); return checked.ok ? [] : checked.problems; };

  it("adds one a bot returns, with the fields it gives, that the server takes", async () => {
    await open("work-orders", "in");
    await add("hand_over");
    expect(now().internal).toEqual({ hand_over: { kind: "bot" } });
    expect(gestures).toHaveLength(1);
    await click(named(event("hand_over"), "input", "region"));
    await click(named(event("hand_over"), "input", "note"));
    expect(fields().region!.path).toMatchObject({ "*": "order.region", hand_over: "region" });
    expect(fields().note!.path).toMatchObject({ hand_over: "note" });
    expect(problems()).toEqual([]);
    await click(named(event("hand_over"), "input", "region"));
    expect(fields().region!.path).not.toHaveProperty("hand_over");
  });

  it("asks how long a question waits, without a value of its own, and offers no fields for what the server makes", async () => {
    await open("work-orders", "in");
    await add("no_answer");
    await click(named(event("no_answer"), "input", "region"));
    gestures = [];
    await from("no_answer", "unanswered");
    expect(gestures, "one gesture to undo").toHaveLength(1);
    expect(now().internal).toEqual({ no_answer: { kind: "unanswered" } });
    expect(fields().region!.path).not.toHaveProperty("no_answer");
    expect(event("no_answer").querySelector("input[type=checkbox]")).toBeNull();
    const minutes = one<HTMLInputElement>(container, '[data-option="internal.no_answer.afterMinutes"] input');
    expect(minutes.value).toBe("");
    expect(problems()).not.toEqual([]);
    await write(minutes, "120");
    expect(now().internal).toEqual({ no_answer: { kind: "unanswered", afterMinutes: 120 } });
    expect(problems()).toEqual([]);
  });

  it("refuses a name that is taken, inside or outside, or that a bot could not write", async () => {
    await open("work-orders", "in");
    await add("hand_over");
    const name = one<HTMLInputElement>(option("internal"), 'input[aria-label="New event name"]');
    await write(name, "hand_over");
    expect(option("internal").textContent).toContain("There is already an event with this name.");
    expect(name.getAttribute("aria-invalid")).toBe("true");
    await write(name, "Hand over");
    expect(option("internal").textContent).toContain("Start with a lower-case letter.");
    gestures = [];
    await act(async () => void name.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(gestures).toEqual([]);
    const flow = load("work-orders");
    (flow.nodes[0]!.event as { types: string[] }).types.push("moved");
    await open(flow, "in");
    await write(one(option("internal"), 'input[aria-label="New event name"]'), "moved");
    expect(option("internal").textContent).toContain("There is already an event with this name.");
  });

  it("takes one out with its places, in one gesture, and the option goes with the last", async () => {
    await open("work-orders", "in");
    await add("hand_over");
    await click(named(event("hand_over"), "input", "region"));
    gestures = [];
    await click(named(event("hand_over"), "button", "Remove event"));
    expect(gestures).toHaveLength(1);
    expect(now()).not.toHaveProperty("internal");
    expect(fields().region!.path).not.toHaveProperty("hand_over");
    expect(problems()).toEqual([]);
  });

  it.each(["taken out", "made by the server"])("a field only that event had goes when it is %s, unless a step uses it", async (how) => {
    const flow = load("work-orders");
    Object.assign(flow.nodes[0]!.fields as object, { summary: { kind: "text", path: { hand_over: "summary" } }, team: { kind: "id", path: { hand_over: "team" } } });
    flow.nodes[0]!.internal = { hand_over: { kind: "bot" } };
    (flow.nodes.find(({ id }) => id === "call")!.fields as string[]).push("team");
    await open(flow, "in");
    await click(one(event("hand_over"), "button"));
    if (how === "taken out") await click(named(event("hand_over"), "button", "Remove event")); else await from("hand_over", "failed");
    expect(gestures).toHaveLength(1);
    expect(fields()).not.toHaveProperty("summary");
    expect(fields().team!.path).toEqual({});
    expect(problems().map(({ option }) => option), "said at the field itself").toEqual(["fields.team.path"]);
  });

  it("says which one is wrong, by its options or by its name", async () => {
    await open("work-orders", "in");
    await add("hand_over"); await add("failed");
    const wrong = (type: string) => one(event(type), "button").textContent;
    await act(async () => draw({ problems: [{ code: "type-taken", node: "in", option: "internal", name: "hand_over", message: "x" }] }));
    expect([wrong("hand_over"), wrong("failed")]).toEqual(["hand_overCheck this", "failedReturned by the bot"]);
    await act(async () => draw({ problems: [{ code: "shape", node: "in", option: "internal.failed.afterMinutes", message: "x" }] }));
    expect([wrong("hand_over"), wrong("failed")]).toEqual(["hand_overReturned by the bot", "failedCheck this"]);
  });

  it("creates the field the rules tell events apart by, and keeps its list as events come and go", async () => {
    await open("work-orders", "in");
    const create = "Create the field with the event type";
    expect(option("internal").textContent).not.toContain(create);
    await add("failed"); await from("failed", "failed");
    await click(named(option("internal"), "button", create));
    expect(fields().eventType).toEqual({ kind: "choice", values: ["OrderChanged", "NoteAdded", "failed"], path: { "*": "@type" } });
    expect(option("internal").textContent).not.toContain(create);
    expect(problems()).toEqual([]);
    gestures = [];
    await add("hand_over");
    expect(gestures).toHaveLength(1);
    expect(fields().eventType!.values).toEqual(["OrderChanged", "NoteAdded", "failed", "hand_over"]);
    expect(event("hand_over").textContent, "nobody gives the type").not.toContain("eventType");
    expect(problems()).toEqual([]);
    await click(one(event("failed"), "button"));
    await click(named(event("failed"), "button", "Remove event"));
    expect(fields().eventType!.values).toEqual(["OrderChanged", "NoteAdded", "hand_over"]);
    expect(problems()).toEqual([]);
  });

  it("creates that field also where the types from outside are not named", async () => {
    await open("contact-form", "in");
    await add("failed"); await from("failed", "failed");
    await click(named(option("internal"), "button", "Create the field with the event type"));
    expect(fields().eventType).toEqual({ kind: "choice", values: ["failed"], path: { "*": "@type" }, optional: true });
    expect(problems().filter(({ code }) => code !== "needs-subject")).toEqual([]);
  });

  it("says so while a rule still names an event that is gone", async () => {
    await open("work-orders", "in");
    await add("failed"); await from("failed", "failed");
    await click(named(option("internal"), "button", "Create the field with the event type"));
    const rules = content.flow.nodes.find(({ id }) => id === "rules")!;
    content = editChannel(content, [{ set: "rules", options: { cases: [{ port: "broke", when: [{ field: "eventType", is: "in", value: ["failed", "OrderChanged"] }] }, ...rules.cases as object[]] } }]).content;
    await act(async () => draw());
    expect(option("internal").querySelector("[role=status]")).toBeNull();
    await click(named(event("failed"), "button", "Remove event"));
    expect(one(option("internal"), "[role=status]").textContent).toBe("A rule still uses failed, which is not an event of this channel any more. Change that rule.");
  });

  it("only the entries the bot makes give fields", () => {
    expect(channelLists.signals.filter(({ by }) => by === "bot").map(({ name }) => name)).toEqual([BY_BOT]);
  });
});
