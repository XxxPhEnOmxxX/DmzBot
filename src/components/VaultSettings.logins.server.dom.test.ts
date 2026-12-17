// @vitest-environment happy-dom
// On a server each person keeps their own saved logins (2026-12-17-38): a member sees theirs marked, and deleting one
// takes the route that needs no permission over the company's.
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
afterEach(() => { act(() => root.unmount()); root = createRoot(host); fixture.api.mockReset(); });

const login = (id: string, site: string, own?: true) => ({ id, site, hosts: [site], exactHost: false, username: `${id}@acme.test`, hasTotp: false, source: own ? "card" : "settings", bots: ["pepper"], createdAt: 1, ...(own ? { own } : {}) });
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
async function render(logins: object[]) {
  fixture.api.mockResolvedValue({ logins, secrets: [], onePassword: { connected: false } });
  await act(async () => root.render(createElement(VaultSettings)));
  await settle();
}
const row = (site: string) => host.querySelector(`[data-login-row="${site}"]`)!;
const remove = async (site: string) => {
  const press = () => act(async () => { [...row(site).querySelectorAll("button")].at(-1)!.click(); });
  await press();
  await press();
  await settle();
};
const deleted = () => fixture.api.mock.calls.filter(([, init]) => (init as RequestInit | undefined)?.method === "DELETE").map(([path]) => path);

describe("saved logins on a server", () => {
  it("shows a member their own, to delete through their own route and not to change", async () => {
    fixture.admin = false;
    await render([login("l1", "portal.acme.test", true)]);
    expect(row("portal.acme.test").textContent).toContain("Only yours");
    expect(row("portal.acme.test").querySelectorAll("button")).toHaveLength(1);
    await remove("portal.acme.test");
    expect(deleted()).toEqual(["/api/vault/logins/l1"]);
  });

  it("marks only her own for an admin, who deletes the company's as before", async () => {
    fixture.admin = true;
    await render([login("l1", "portal.acme.test", true), login("l2", "company.acme.test")]);
    expect(row("portal.acme.test").textContent).toContain("Only yours");
    expect(row("company.acme.test").textContent).not.toContain("Only yours");
    await remove("company.acme.test");
    expect(deleted()).toEqual(["/api/logins/l2"]);
  });
});
