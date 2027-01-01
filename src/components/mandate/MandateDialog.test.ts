// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ view: {} as Record<string, unknown>, features: {} as Record<string, unknown>, api: vi.fn() }));
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  api: (...args: unknown[]) => fixture.api(...args),
}));

const { askMandate, turnOnWithMandate } = await import("./MandateDialog");

const view = (more: Record<string, unknown> = {}) => ({ mandate: null, responsible: { name: "Marta", you: true }, able: { classes: true, native: true, botAsksFirst: false }, ...more });
const tick = () => new Promise((done) => setTimeout(done, 0));
const dialog = () => document.querySelector('[role="dialog"]');
const button = (label: string) => [...document.querySelectorAll("button")].find((one) => one.textContent?.trim() === label)!;
const control = (label: string) => [...document.querySelectorAll("label")].find((one) => one.textContent?.startsWith(label))!.querySelector("input")!;
const press = (element: HTMLElement) => flushSync(() => element.click());
const sent = () => fixture.api.mock.calls.filter((call) => (call[1] as RequestInit | undefined)?.method === "PUT").map((call) => [call[0], JSON.parse(String((call[1] as RequestInit).body))]);

beforeEach(() => {
  fixture.view = view();
  fixture.features = {};
  fixture.api.mockReset();
  fixture.api.mockImplementation(async (path: string) => (path === "/api/config" ? { features: fixture.features } : fixture.view));
});
afterEach(async () => { press(button("Cancel") ?? document.body); await tick(); document.body.innerHTML = ""; });

describe("the step that asks what an automation may do by itself", () => {
  it("chooses nothing for the person: Confirm waits for a model or a box", async () => {
    const answer = askMandate("r1", "Digest");
    await tick();
    expect(dialog()?.textContent).toContain("Digest");
    expect((button("Confirm") as HTMLButtonElement).disabled).toBe(true);
    press(control("Operate"));
    expect([control("Send and pay").checked, control("Save and change").checked, control("Delete").checked, control("Run commands").checked]).toEqual([true, true, false, false]);
    press(button("Confirm"));
    await expect(answer).resolves.toBe(true);
    expect(sent()).toEqual([["/api/automations/r1/mandate", { classes: ["send-pay", "write"], native: "refused", outside: "refuse" }]]);
  });

  it("offers no waiting where nothing can wait, and saves a mandate that had it as refusing", async () => {
    fixture.view = view({ mandate: { classes: [], native: "refused", outside: "wait" }, able: { classes: true, native: true, botAsksFirst: false, wait: false } });
    const { chooseMandate } = await import("./MandateDialog");
    const answer = chooseMandate("xa_1", "Desk", fixture.view as never);
    await tick();
    expect(dialog()?.textContent).not.toContain("Waits for my approval");
    expect(control("Is refused").checked).toBe(true);
    press(button("Confirm"));
    await expect(answer).resolves.toBe(true);
    expect(sent()).toEqual([["/api/automations/xa_1/mandate", { classes: [], native: "refused", outside: "refuse" }]]);
  });

  it("says no when the person cancels, and gives nothing", async () => {
    const answer = askMandate("r1", "Digest");
    await tick();
    press(button("Cancel"));
    await expect(answer).resolves.toBe(false);
    expect(sent()).toEqual([]);
    expect(dialog()).toBeNull();
  });

  it("turns on only after the choice, and not at all on a cancel", async () => {
    const turnOn = vi.fn();
    const no = turnOnWithMandate("r1", "Digest", turnOn);
    await tick();
    expect(turnOn).not.toHaveBeenCalled();
    press(button("Cancel"));
    await no;
    expect(turnOn).not.toHaveBeenCalled();
    const yes = turnOnWithMandate("r1", "Digest", turnOn);
    await tick();
    press(control("Only read"));
    press(button("Confirm"));
    await yes;
    expect(turnOn).toHaveBeenCalledTimes(1);
  });

  it("asks nothing once it has one, or of who is not responsible", async () => {
    fixture.view = view({ mandate: { classes: [], native: "refused", outside: "refuse" } });
    await expect(askMandate("r1", "Digest")).resolves.toBe(true);
    fixture.view = view({ responsible: { name: "Ana", you: false } });
    await expect(askMandate("r1", "Digest")).resolves.toBe(true);
    fixture.api.mockRejectedValue(new Error("no such automation"));
    await expect(askMandate("r1", "Digest")).resolves.toBe(true);
    expect(dialog()).toBeNull();
  });

  it("marks no class for who may not, and says why", async () => {
    fixture.view = view({ able: { classes: false, native: false, botAsksFirst: false } });
    void askMandate("r1", "Digest");
    await tick();
    expect([control("Operate").disabled, control("Everything").disabled, control("Send and pay").disabled, control("Run commands").disabled]).toEqual([true, true, true, true]);
    expect(dialog()!.textContent).toContain("permission to trust bots");
    expect(control("Only read").disabled).toBe(false);
  });

  it("warns of a bot that always asks, and of the tables that go with a bot only where the server says so", async () => {
    fixture.view = view({ able: { classes: true, native: true, botAsksFirst: true } });
    void askMandate("r1", "Digest");
    await tick();
    expect(dialog()!.textContent).not.toContain("Data tables");
    press(control("Send and pay"));
    expect(dialog()!.textContent).toContain("always ask before sending");
    press(button("Cancel"));
    await tick();
    fixture.features = { dataCleanup: true };
    void askMandate("r1", "Digest");
    await tick();
    expect(dialog()!.textContent).toContain("also deletes the Data tables only it could reach");
  });

  it("keeps the step open and shows the server's reason when it refuses", async () => {
    const answer = askMandate("r1", "Digest");
    await tick();
    fixture.api.mockRejectedValueOnce(new Error("Commands, files and the browser alone need the bots.trust permission."));
    press(control("Everything"));
    press(button("Confirm"));
    await tick();
    expect(dialog()!.querySelector('[role="alert"]')!.textContent).toContain("bots.trust");
    press(button("Cancel"));
    await expect(answer).resolves.toBe(false);
  });

  it("offers the agents the bot has a link to, and saves whom it may ask", async () => {
    fixture.view = view({ able: { classes: true, native: true, botAsksFirst: false, peers: [{ id: "stock", name: "Stock" }] } });
    const answer = askMandate("r1", "Digest");
    await tick();
    press(control("Stock"));
    press(button("Confirm"));
    await expect(answer).resolves.toBe(true);
    expect(sent()[0]![1]).toMatchObject({ mayAsk: [{ kind: "bot", id: "stock" }] });
  });

  it("keeps a name whose link is gone on the screen, to take it out, and says nothing where there is none", async () => {
    fixture.view = view({ mandate: { classes: [], native: "refused", outside: "refuse", mayAsk: [{ kind: "bot", id: "old" }] }, able: { classes: true, native: true, botAsksFirst: false, peers: [{ id: "old", name: "old" }] } });
    const { chooseMandate } = await import("./MandateDialog");
    const answer = chooseMandate("r1", "Digest", fixture.view as never);
    await tick();
    press(control("old"));
    press(button("Confirm"));
    await answer;
    expect(sent()[0]![1]).not.toHaveProperty("mayAsk");
    fixture.view = view();
    void askMandate("r2", "Other");
    await tick();
    expect(dialog()!.textContent).not.toContain("May ask");
  });

  it("keeps what this screen does not show when it saves", async () => {
    const hidden = { publicPages: [{ bot: "bot", source: "site", days: 7 }], mayAsk: [{ kind: "bot", id: "other" }], overrides: [{ tool: "send", cls: "read" }] };
    fixture.view = view({ mandate: { classes: ["write"], native: "refused", outside: "refuse", ...hidden } });
    const { chooseMandate } = await import("./MandateDialog");
    const answer = chooseMandate("r1", "Digest", fixture.view as never);
    await tick();
    press(control("Everything"));
    press(button("Confirm"));
    await expect(answer).resolves.toBe(true);
    expect(sent()[0]![1]).toMatchObject(hidden);
  });

  it("says what refusing commands, files and the browser costs, and nothing that waiting leaves the action undone", async () => {
    void askMandate("r1", "Digest");
    await tick();
    expect(dialog()!.textContent).toContain("opens no page and runs no skill that clicks");
    press(control("Waits for my approval"));
    expect(dialog()!.textContent).toContain("Hours to wait");
    expect(dialog()!.textContent).not.toContain("not done on that run");
  });
});

describe("the public pages of a mandate", () => {
  const PAGE = { bot: "bot", source: "status", days: 7 };
  const given = { classes: ["write"], native: "refused", outside: "refuse", publicPages: [PAGE] };
  const withPages = (mandate: unknown, pages = true) => view({ mandate, bot: "bot", able: { classes: true, native: true, botAsksFirst: false, pages } });
  const open = async () => {
    const { chooseMandate } = await import("./MandateDialog");
    const answer = chooseMandate("r1", "Digest", fixture.view as never);
    await tick();
    return answer;
  };
  const type = (label: string, value: string) => {
    const input = document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!;
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")!.set!.call(input, value);
    flushSync(() => input.dispatchEvent(new Event("input", { bubbles: true })));
  };
  const saved = () => (sent()[0]![1] as { publicPages?: unknown }).publicPages;

  it("lists each page with its date, says what goes public, and keeps them on an unrelated save", async () => {
    fixture.view = withPages(given);
    void open();
    await tick();
    expect(dialog()?.textContent).toContain("status");
    expect(dialog()?.textContent).toContain("7 days");
    expect(dialog()?.textContent).toContain("including text read from outside");
    press(control("Delete"));
    press(button("Confirm"));
    await tick();
    expect(saved()).toEqual([PAGE]);
  });

  it("adds a page of the automation's bot, with or without a date", async () => {
    fixture.view = withPages(null);
    void open();
    await tick();
    type("File or folder", "site");
    press(button("Add page"));
    type("File or folder", "report.html");
    type("Days (empty: no date)", "30");
    press(button("Confirm"));
    await tick();
    expect(saved()).toEqual([{ bot: "bot", source: "site", days: null }, { bot: "bot", source: "report.html", days: 30 }]);
  });

  it("removes a page, and sends no list once none is left", async () => {
    fixture.view = withPages(given);
    void open();
    await tick();
    press(document.querySelector<HTMLButtonElement>('button[aria-label="Remove status"]')!);
    press(button("Confirm"));
    await tick();
    expect(sent()).toHaveLength(1);
    expect(saved()).toBeUndefined();
  });

  it("offers no page to whoever may not publish one", async () => {
    fixture.view = withPages(null, false);
    void open();
    await tick();
    expect(document.querySelector('input[aria-label="File or folder"]')).toBeNull();
  });
});

describe("the line that shows an automation's mandate", () => {
  const draw = async () => {
    const { MandateLine } = await import("./MandateDialog");
    const host = document.body.appendChild(document.createElement("div"));
    const root = createRoot(host);
    flushSync(() => root.render(createElement(MandateLine, { id: "r1", name: "Digest" })));
    await tick();
    return { host, root };
  };

  // 2027-01-01-15: given from "Turn on", it stayed as not chosen until the page was loaded again.
  it("says what was just given on turning the automation on, and only for that automation", async () => {
    const { host, root } = await draw();
    expect(host.querySelector("[data-mandate]")?.getAttribute("data-mandate")).toBe("none");
    const given = async (id: string) => {
      fixture.view = view();
      const answer = askMandate(id, "Digest");
      await tick();
      press(control("Operate"));
      fixture.view = view({ mandate: { classes: ["write"], native: "refused", outside: "refuse" } });
      press(button("Confirm"));
      await answer;
      await tick();
      return host.querySelector("[data-mandate]")?.getAttribute("data-mandate");
    };
    expect(await given("another")).toBe("none");
    expect(await given("r1")).toBe("given");
    root.unmount();
  });

  it("says it could not be loaded instead of disappearing, and reads it again on Try again", async () => {
    fixture.api.mockRejectedValueOnce(Object.assign(new Error("boom"), { status: 500 }));
    const { host, root } = await draw();
    expect(host.querySelector("[role='alert']")?.textContent).toContain("Couldn't load this.");
    press(button("Try again"));
    await tick();
    expect(host.querySelector("[data-mandate]")).not.toBeNull();
    expect(host.querySelector("[role='alert']")).toBeNull();
    root.unmount();
  });

  it("stays out where the server has no mandate to show", async () => {
    fixture.api.mockRejectedValueOnce(Object.assign(new Error("no such automation"), { status: 404 }));
    const { host, root } = await draw();
    expect(host.textContent).toBe("");
    root.unmount();
  });
});

describe("writing first to people outside", () => {
  const able = (more: Record<string, unknown> = {}) => ({ classes: true, native: true, botAsksFirst: false, writeOutside: ["event", "tool"], ...more });
  const field = (label: string) => [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")].find((one) => one.labels?.[0]?.textContent === label)!;
  const type = (label: string, value: string) => flushSync(() => {
    const input = field(label);
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const confirm = () => button("Confirm") as HTMLButtonElement;
  const ALLOW = "Let this automation write first";
  const filled = { to: "Patients", reason: "They booked", source: { kind: "event", field: "phone" }, perDay: 20 };

  it("is offered only where the server names a source", async () => {
    fixture.view = view({ able: able({ writeOutside: [] }) });
    void askMandate("r1", "Digest");
    await tick();
    expect(dialog()?.textContent).not.toContain(ALLOW);
  });

  const apps = [{ app: "Google Sheets", tools: [{ slug: "GOOGLESHEETS_BATCH_GET", name: "Read rows" }] }];

  it("saves a connected app's tool where no event starts the automation", async () => {
    fixture.view = view({ able: able({ writeOutside: ["tool"], sourceTools: apps }) });
    const answer = askMandate("r1", "Reminders");
    await tick();
    press(control(ALLOW));
    type("Who it writes to", "Patients");
    type("Why they expect the message", "They booked");
    type("People a day", "20");
    expect(confirm().disabled).toBe(true);
    flushSync(() => field("Tool name").focus());
    press(document.querySelector<HTMLElement>('[role="option"]')!);
    press(confirm());
    await expect(answer).resolves.toBe(true);
    expect(sent()[0]![1].writeOutside).toEqual({ ...filled, source: { kind: "tool", server: "composio", tool: "GOOGLESHEETS_BATCH_GET" } });
  });

  it("opens a saved source and country and keeps them on an unrelated save", async () => {
    const { chooseMandate } = await import("./MandateDialog");
    const app = { ...filled, source: { kind: "tool", server: "composio", tool: "GOOGLESHEETS_BATCH_GET" } };
    for (const had of [app, { ...filled, defaultCountry: "55" }]) {
      fixture.view = view({ mandate: { classes: [], native: "refused", outside: "refuse", writeOutside: had }, able: able({ sourceTools: apps }) });
      const answer = chooseMandate("ch1", "Reminders", fixture.view as never);
      await tick();
      press(control("Operate"));
      press(confirm());
      await answer;
    }
    expect(sent().map(([, body]) => body.writeOutside)).toEqual([app, { ...filled, defaultCountry: "55" }]);
  });

  it("asks for whom, why, the field and the people a day, and saves only with all of them", async () => {
    fixture.view = view({ able: able() });
    const answer = askMandate("ch1", "Reminders");
    await tick();
    press(control(ALLOW));
    expect(confirm().disabled).toBe(true);
    type("Who it writes to", "Patients");
    type("Why they expect the message", "They booked");
    type("Event field with the phone number", "phone");
    for (const wrong of ["", "0", "1001", "2.5", "ten"]) {
      type("People a day", wrong);
      expect(confirm().disabled, wrong).toBe(true);
    }
    type("People a day", "20");
    expect(dialog()?.textContent).toContain("From 1 to 1,000.");
    press(confirm());
    await expect(answer).resolves.toBe(true);
    expect(sent()).toEqual([["/api/automations/ch1/mandate", { classes: [], native: "refused", outside: "refuse", writeOutside: filled }]]);
  });

  it("says what the field is, and shows how long the reason may be in a box of three lines", async () => {
    fixture.view = view({ able: able() });
    void askMandate("ch1", "Reminders");
    await tick();
    press(control(ALLOW));
    expect(dialog()?.textContent).toContain("The name of the field, in what the service sends, that carries the recipient's number.");
    const reason = field("Why they expect the message");
    expect([reason.tagName, reason.getAttribute("rows"), reason.maxLength]).toEqual(["TEXTAREA", "3", 300]);
    expect(dialog()?.textContent).toContain("Up to 300 characters.");
  });

  it("keeps it on an unrelated save, and sends none once unticked", async () => {
    const { chooseMandate } = await import("./MandateDialog");
    const had = { classes: [], native: "refused", outside: "refuse", writeOutside: filled };
    for (const untick of [false, true]) {
      fixture.view = view({ mandate: had, able: able() });
      const answer = chooseMandate("ch1", "Reminders", fixture.view as never);
      await tick();
      expect(field("Event field with the phone number").value).toBe("phone");
      if (untick) press(control(ALLOW)); else press(control("Operate"));
      press(confirm());
      await answer;
    }
    expect(sent().map(([, body]) => body.writeOutside)).toEqual([filled, undefined]);
  });

  it("reads the tools again when they could not be loaded", async () => {
    fixture.view = view({ able: able({ sourceTools: [], sourceToolsFailed: true }) });
    void askMandate("ch1", "Reminders");
    await tick();
    press(control(ALLOW));
    expect(control("A lookup in a connected app").disabled).toBe(true);
    fixture.view = view({ able: able({ sourceTools: apps }) });
    press(button("Try again"));
    await tick();
    expect(control("A lookup in a connected app").disabled).toBe(false);
    expect(dialog()?.textContent).not.toContain("Couldn't load the tools");
  });

  it("asks for the declaration where the channel takes approved templates, and confirms only with it", async () => {
    fixture.view = view({ able: able({ writeOutsideDeclares: true }) });
    const answer = askMandate("ch1", "Reminders");
    await tick();
    press(control(ALLOW));
    type("Who it writes to", "Patients");
    type("Why they expect the message", "They booked");
    type("Event field with the phone number", "phone");
    type("People a day", "20");
    expect(confirm().disabled).toBe(true);
    press(control("I declare that the people"));
    press(confirm());
    await expect(answer).resolves.toBe(true);
    expect(sent()[0]![1].writeOutside).toEqual({ ...filled, agreed: true });
  });

  const WHY = "Can't save: the source of the number isn't available.";
  const byTool = { ...filled, source: { kind: "tool", tool: "GOOGLESHEETS_BATCH_GET", server: "composio" } };
  const had = (writeOutside: unknown) => ({ classes: [], native: "refused", outside: "refuse", writeOutside });

  it("says why it cannot save while the source of the number is not available", async () => {
    const { chooseMandate } = await import("./MandateDialog");
    const gone = [{ sourceTools: [], sourceToolsFailed: true }, { sourceTools: [] }, { sourceTools: [{ app: "HubSpot", tools: [{ slug: "HUBSPOT_SEARCH_CONTACTS", name: "Search contacts" }] }] }];
    for (const more of [...gone, { sourceTools: [], writeOutsideDeclares: true }]) {
      fixture.view = view({ mandate: had(byTool), able: able(more) });
      const answer = chooseMandate("ch1", "Reminders", fixture.view as never);
      await tick();
      type("People a day", "21");
      expect(confirm().disabled).toBe(true);
      expect(dialog()!.querySelector('[role="status"]')?.textContent).toContain(WHY);
      press(button("Cancel"));
      await answer;
      await tick();
    }
  });

  const TICK = "To save, check the declaration.";
  const described = () => document.getElementById(confirm().getAttribute("aria-describedby") ?? "")?.textContent;

  it("says the declaration is what is missing, only when nothing else is, and ties the reason to Confirm", async () => {
    const { chooseMandate } = await import("./MandateDialog");
    fixture.view = view({ mandate: had(filled), able: able({ writeOutsideDeclares: true }) });
    void chooseMandate("ch1", "Reminders", fixture.view as never);
    await tick();
    expect(described()).toBe(TICK);
    type("People a day", "");
    expect(described()).toBeUndefined();
    expect(dialog()!.textContent).not.toContain(TICK);
    type("People a day", "20");
    press(control("I declare that the people"));
    expect(described()).toBeUndefined();
    expect(dialog()!.textContent).not.toContain(TICK);
  });

  it("asks for the declaration, not the source, where ticking it is all it takes to save what only narrows", async () => {
    const { chooseMandate } = await import("./MandateDialog");
    const declared = { ...byTool, agreed: true };
    fixture.view = view({ mandate: had(declared), able: able({ sourceTools: [], writeOutsideDeclares: true }) });
    const answer = chooseMandate("ch1", "Reminders", fixture.view as never);
    await tick();
    press(control("I declare that the people"));
    expect(described()).toBe(TICK);
    press(control("I declare that the people"));
    press(confirm());
    await expect(answer).resolves.toBe(true);
    expect(sent()[0]![1].writeOutside).toEqual(declared);
  });

  it("puts the unavailable source before the declaration", async () => {
    const { chooseMandate } = await import("./MandateDialog");
    fixture.view = view({ mandate: had(byTool), able: able({ sourceTools: [], writeOutsideDeclares: true }) });
    void chooseMandate("ch1", "Reminders", fixture.view as never);
    await tick();
    expect(described()).toBe(WHY);
    expect(dialog()!.textContent).not.toContain(TICK);
  });

  it("does not blame the source for a field still to be filled", async () => {
    fixture.view = view({ able: able({ writeOutside: ["tool"], sourceTools: apps }) });
    void askMandate("r1", "Reminders");
    await tick();
    press(control(ALLOW));
    expect(confirm().disabled).toBe(true);
    expect(dialog()!.textContent).not.toContain(WHY);
  });

  it("saves the rest once writing first is turned off, whatever the source", async () => {
    const { chooseMandate } = await import("./MandateDialog");
    fixture.view = view({ mandate: had(byTool), able: able({ sourceTools: [], sourceToolsFailed: true, writeOutsideDeclares: true }) });
    const answer = chooseMandate("ch1", "Reminders", fixture.view as never);
    await tick();
    press(control(ALLOW));
    expect(dialog()!.textContent).not.toContain(WHY);
    press(confirm());
    await expect(answer).resolves.toBe(true);
    expect(sent()[0]![1]).toEqual({ classes: [], native: "refused", outside: "refuse" });
  });

  it("saves the source already given when it is out of the list and the rest only narrows", async () => {
    const { chooseMandate } = await import("./MandateDialog");
    const had = { ...filled, source: { kind: "tool", tool: "GOOGLESHEETS_BATCH_GET", server: "composio" } };
    for (const more of [{ sourceTools: [], sourceToolsFailed: true }, { sourceTools: [] }, { sourceTools: [{ app: "HubSpot", tools: [{ slug: "HUBSPOT_SEARCH_CONTACTS", name: "Search contacts" }] }] }]) {
      fixture.api.mockClear();
      fixture.view = view({ mandate: { classes: [], native: "refused", outside: "refuse", writeOutside: had }, able: able({ ...more }) });
      const answer = chooseMandate("ch1", "Reminders", fixture.view as never);
      await tick();
      type("People a day", "21");
      expect(confirm().disabled, "wider").toBe(true);
      type("People a day", "20");
      type("Who it writes to", "Everyone");
      expect(confirm().disabled, "another to").toBe(true);
      type("Who it writes to", "Patients");
      type("People a day", "5");
      press(confirm());
      await expect(answer).resolves.toBe(true);
      expect(sent()[0]![1].writeOutside).toEqual({ ...had, perDay: 5 });
    }
  });

  it("is part of what the line says the automation may do", async () => {
    const { mandateWords } = await import("./MandateDialog");
    expect(mandateWords({ classes: [], native: "refused", outside: "refuse", writeOutside: filled } as never)).toBe("write first to people outside");
  });
});
