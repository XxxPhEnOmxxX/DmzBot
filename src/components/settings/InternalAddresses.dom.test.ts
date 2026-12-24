// @vitest-environment happy-dom
// Settings → Security: the released internal addresses, for whoever holds agents.network (ADR 0012, 5.5).
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SettingsLook } from "@/components/SettingsPrimitives";
import { SecurityPage } from "@/components/settings/pages/SecurityPage";
import { forgetIdentity, reloadIdentity } from "@/identity/use-identity";
import { setLocale } from "@/lib/i18n";
import { buttonText, byLabel, scriptFetch, settle, typeInto, type Scripted } from "@/testing/identity-dom";
import type { Permission } from "../../../shared/identity/permissions";
import { ADDRESS_USES, type AddressUse } from "../../../shared/internal-addresses";

let host: HTMLDivElement;
let root: Root;

const APPS = { use: "apps", address: "https://postiz.local:4007", addresses: ["10.0.0.5"] };
const SITE = { use: "browser", address: "http://intranet.local:8080", addresses: ["10.0.0.7", "10.0.0.8"] };

async function mount(permissions: Permission[], script: Scripted[]) {
  const { sent } = scriptFetch([
    { match: "/api/identity/me", body: { person: { id: "p1" }, permissions } },
    { match: "/api/identity/policy", body: { inviteDomain: null } },
    { match: "/api/identity/smtp", body: { configured: false, source: "settings", settings: null, lastSentAt: null, lastError: null } },
    ...script,
  ]);
  await reloadIdentity();
  flushSync(() => root.render(createElement(SettingsLook.Provider, { value: true }, createElement(SecurityPage))));
  await settle();
  return sent;
}

const list = (use: AddressUse) => host.querySelector<HTMLElement>(`[data-address-list="${use}"]`)!;
const button = (scope: ParentNode, name: string) => scope.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`);
const click = async (element: HTMLElement | null) => { flushSync(() => element!.click()); await settle(); };
const submit = async (form: HTMLFormElement) => { flushSync(() => form.requestSubmit()); await settle(); };
const changes = (sent: { method: string; path: string; body: unknown }[]) => sent.filter((call) => call.path === "/api/agent-addresses" && call.method !== "GET");

beforeEach(() => {
  setLocale("en");
  forgetIdentity();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { flushSync(() => root.unmount()); host.remove(); document.body.innerHTML = ""; vi.unstubAllGlobals(); });

const LISTED: Scripted = { match: "/api/agent-addresses", method: "GET", body: { entries: [APPS, SITE] } };

describe("released internal addresses", () => {
  it("shows each address in its list with what it resolves to, and none of the sign-in settings to who holds only agents.network", async () => {
    const sent = await mount(["agents.network"], [LISTED]);
    expect(list("apps").textContent).toContain(APPS.address);
    expect(list("apps").textContent).toContain("Resolves to 10.0.0.5");
    expect(list("apps").textContent).not.toContain(SITE.address);
    expect(list("browser").textContent).toContain("Resolves to 10.0.0.7, 10.0.0.8");
    expect(list("browser").textContent).toContain("a bot's own list still narrows it");
    expect(list("apps").textContent).not.toContain("own list");
    expect(sent.some((call) => call.path === "/api/identity/policy" || call.path === "/api/identity/smtp")).toBe(false);
  });

  it("shows one list for each use, each saying who reaches it, with an example of what it takes", async () => {
    const sent = await mount(["agents.network"], [LISTED, { match: "/api/agent-addresses", method: "POST", body: { entries: [] } }]);
    expect([...host.querySelectorAll("[data-address-list]")].map((node) => node.getAttribute("data-address-list"))).toEqual([...ADDRESS_USES]);
    expect(list("data").textContent).toContain("Data");
    expect(list("data").textContent).toContain("postgres://");
    expect(list("mcp").textContent).toContain("MCP server");
    expect(list("mcp").textContent).toContain("person's own");
    expect(list("poll").textContent).toContain("Channel");
    expect(list("poll").textContent).not.toContain("own list");
    for (const use of ADDRESS_USES) expect(list(use).textContent, use).not.toContain("settings.addresses");
    typeInto(byLabel(list("poll"), "Exact address"), "http://erp.local:8090");
    await submit(list("poll").querySelector("form")!);
    expect(changes(sent)).toEqual([{ method: "POST", path: "/api/agent-addresses", body: { use: "poll", address: "http://erp.local:8090" } }]);
  });

  it("is not there, nor asked for, without agents.network", async () => {
    const sent = await mount(["security.manage"], [LISTED]);
    expect(host.querySelector("[data-address-list]")).toBeNull();
    expect(sent.some((call) => call.path === "/api/agent-addresses")).toBe(false);
    expect(sent.some((call) => call.path === "/api/identity/policy")).toBe(true);
  });

  it("releases an address in its list and shows the server's answer", async () => {
    const added = { use: "browser", address: "http://wiki.local:80", addresses: ["10.0.0.9"] };
    const sent = await mount(["agents.network"], [LISTED, { match: "/api/agent-addresses", method: "POST", body: { entries: [APPS, SITE, added] } }]);
    const field = byLabel(list("browser"), "Exact address");
    typeInto(field, " http://wiki.local ");
    await submit(list("browser").querySelector("form")!);
    expect(changes(sent)).toEqual([{ method: "POST", path: "/api/agent-addresses", body: { use: "browser", address: "http://wiki.local" } }]);
    expect(list("browser").textContent).toContain(added.address);
    expect(field.value).toBe("");
  });

  it("keeps what was typed and says why the server refused it", async () => {
    await mount(["agents.network"], [LISTED, { match: "/api/agent-addresses", method: "POST", status: 400, body: { error: "x", errorKey: "serverError.addresses.never" } }]);
    const field = byLabel(list("apps"), "Exact address");
    typeInto(field, "http://169.254.169.254");
    await submit(list("apps").querySelector("form")!);
    expect(list("apps").querySelector("[role=alert]")!.textContent).toContain("can never be released");
    expect(field.value).toBe("http://169.254.169.254");
    expect(list("browser").querySelector("[role=alert]")).toBeNull();
  });

  it("changes an address, checks one again and removes one", async () => {
    const sent = await mount(["agents.network"], [
      LISTED,
      { match: "/api/agent-addresses", method: "PUT", body: { entries: [APPS, SITE] } },
      { match: "/api/agent-addresses", method: "DELETE", body: { entries: [APPS] } },
    ]);
    await click(button(list("browser"), `Change ${SITE.address}`));
    const field = byLabel(list("browser"), "Exact address");
    expect(field.value).toBe(SITE.address);
    typeInto(field, "http://intranet.local:8081");
    await submit(list("browser").querySelector("form")!);
    expect(buttonText(list("browser"), "Release")).not.toBeNull();

    await click(button(list("apps"), `Check again ${APPS.address}`));
    expect(list("apps").textContent).toContain("Checked.");
    await click(button(list("browser"), `Remove ${SITE.address}`));
    expect(list("browser").textContent).toContain("No address released.");
    expect(changes(sent)).toEqual([
      { method: "PUT", path: "/api/agent-addresses", body: { use: "browser", previous: SITE.address, address: "http://intranet.local:8081" } },
      { method: "PUT", path: "/api/agent-addresses", body: { use: "apps", previous: APPS.address, address: APPS.address } },
      { method: "DELETE", path: "/api/agent-addresses", body: { use: "browser", address: SITE.address } },
    ]);
  });

  it("says why checking again failed, on that address's row", async () => {
    await mount(["agents.network"], [LISTED, { match: "/api/agent-addresses", method: "PUT", status: 400, body: { error: "x", errorKey: "serverError.addresses.unresolved" } }]);
    await click(button(list("apps"), `Check again ${APPS.address}`));
    const row = [...list("apps").querySelectorAll("li")].find((item) => item.textContent?.includes(APPS.address))!;
    expect(row.querySelector("[role=alert]")!.textContent).toContain("couldn't find that name");
  });

  it("offers to read the lists again when that fails", async () => {
    const sent = await mount(["agents.network"], [{ match: "/api/agent-addresses", status: 500, body: {} }]);
    expect(host.querySelector("[role=alert]")).not.toBeNull();
    // The agents' internet access above has its own Try again.
    await click(buttonText(host.querySelector<HTMLElement>("[data-settings-block=addresses]")!, "Try again"));
    expect(sent.filter((call) => call.path === "/api/agent-addresses")).toHaveLength(2);
  });
});
