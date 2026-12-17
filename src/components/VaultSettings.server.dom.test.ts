// @vitest-environment happy-dom
// On a server each person keeps their own card secrets (2026-12-17-34): a member opens the Vault for theirs, and an
// admin's list says which rows are only their own.
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ api: vi.fn(), admin: false }));
vi.mock("@/state/per-person", () => ({ usePerPerson: () => true }));
vi.mock("@/lib/use-permission", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/use-permission")>(), useCan: () => fixture.admin }));
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  api: fixture.api,
  useStore: () => ({ state: { bots: [{ id: "pepper", name: "Pepper" }], config: {} }, dispatch: vi.fn() }),
  useStoreSelector: (select: (state: unknown) => unknown) => select({ config: {} }),
  useStoreDispatch: () => vi.fn(),
}));
const { VaultSettings } = await import("./VaultSettings");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const host = document.createElement("div");
let root = createRoot(host);
afterEach(() => { act(() => root.unmount()); root = createRoot(host); });

const secret = (id: string, name: string, own?: true) => ({ id, name, source: "card", bots: ["pepper"], createdAt: 1, updatedAt: 1, ...(own ? { own } : {}) });
async function render() {
  await act(async () => root.render(createElement(VaultSettings)));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}
const row = (name: string) => host.querySelector(`[data-secret-row="${name}"]`)?.textContent ?? "";

describe("the Vault on a server", () => {
  it("shows a member their own secrets, to delete and not to change", async () => {
    fixture.admin = false;
    fixture.api.mockResolvedValue({ logins: [], secrets: [secret("s1", "Stripe key", true)], onePassword: { connected: false } });
    await render();
    expect(row("Stripe key")).toContain("Only yours");
    expect([...host.querySelectorAll("button")].some((button) => button.getAttribute("aria-label")?.includes("Stripe key"))).toBe(true);
    expect(host.querySelector("[data-vault-add]")).toBeNull();
  });

  it("tells an admin which rows are only theirs", async () => {
    fixture.admin = true;
    fixture.api.mockResolvedValue({ logins: [], secrets: [secret("s1", "Stripe key", true), secret("s2", "Company key")], onePassword: { connected: false } });
    await render();
    expect(row("Stripe key")).toContain("Only yours");
    expect(row("Company key")).not.toContain("Only yours");
  });
});
