// @vitest-environment happy-dom
import { flushSync } from "react-dom";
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

  it("says what refusing commands, files and the browser costs, and that waiting does not run the action yet", async () => {
    void askMandate("r1", "Digest");
    await tick();
    expect(dialog()!.textContent).toContain("opens no page and runs no skill that clicks");
    expect(dialog()!.textContent).not.toContain("not done on that run");
    press(control("Waits for my approval"));
    expect(dialog()!.textContent).toContain("not done on that run");
  });
});
