// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ agents: [] as unknown[] | Error, asked: [] as string[] }));
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  api: async (path: string) => {
    fixture.asked.push(path);
    if (path === "/api/automations/external-agents") {
      if (fixture.agents instanceof Error) throw fixture.agents;
      return { agents: fixture.agents };
    }
    return { mandate: null, responsible: { name: "Marta", you: true }, able: { classes: true, native: true, botAsksFirst: false } };
  },
}));

const { ExternalAgentsMine } = await import("./ExternalAgentsMine");

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  fixture.asked = [];
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(() => { act(() => root.unmount()); container.remove(); });
const show = async () => {
  await act(async () => root.render(createElement(ExternalAgentsMine)));
  await act(async () => { await new Promise((done) => setTimeout(done, 0)); });
};

describe("the outside agents a person answers for", () => {
  it("lists each with its mandate line", async () => {
    fixture.agents = [{ id: "xa_1", name: "Desk bridge", botId: "b1" }, { id: "xa_f_b2", name: "Gateway", botId: "b2", pausedReason: "no-access" }];
    await show();
    expect(container.textContent).toContain("Outside agents on your account");
    expect(container.textContent).toContain("Desk bridge");
    expect(container.textContent).toContain("Gateway");
    expect(container.textContent).toContain("Stopped");
    expect(container.textContent).toContain("a bot you can't chat with");
    expect(fixture.asked).toEqual(["/api/automations/external-agents", "/api/automations/xa_1/mandate", "/api/automations/xa_f_b2/mandate"]);
    expect(container.querySelectorAll("[data-mandate]")).toHaveLength(2);
  });

  it("shows nothing, not even a title, to who answers for none or where the server has no such list", async () => {
    fixture.agents = [];
    await show();
    expect(container.innerHTML).toBe("");
    fixture.agents = new Error("not found");
    await show();
    expect(container.innerHTML).toBe("");
  });
});
