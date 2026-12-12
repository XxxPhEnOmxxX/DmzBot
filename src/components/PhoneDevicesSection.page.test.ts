import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { CompanionState, PhoneSetupController } from "./PhoneSetupFlow";

const f = vi.hoisted(() => ({ state: null as object | null, bridge: {} as object }));
vi.mock("@/state/store", () => ({ useStore: () => ({ state: { config: {} } }) }));
vi.mock("./PhoneSetupFlow", () => ({
  companionBridge: () => f.bridge,
  usePhoneSetupController: () => ({ state: f.state, busy: false, act: vi.fn(), error: null, useLocal: vi.fn(), start: vi.fn(), cancel: vi.fn(), refreshTailscale: vi.fn() }),
  PhoneSetupFlowView: () => "PAIRING_CODE_VIEW",
}));
import { OpenCodeRow, PairPhoneSteps, ReachSection, reachLine, routeStateText } from "./PhoneDevicesSection";

const off = { on: false, since: null };
const NOV_7 = new Date(2026, 10, 7).getTime();
const routes = (on: Partial<Record<"wifi" | "tailscale", boolean>> = {}) => ({
  wifi: on.wifi ? { on: true, since: NOV_7 } : off,
  tailscale: on.tailscale ? { on: true, since: NOV_7, name: "mac.tail1.ts.net" } : off,
});
const phone = { id: "p1", name: "Ada's iPhone", createdAt: 1, lastSeenAt: Date.now() - 60_000, cloudDesktopAccess: false, routes: "any" as const };
const state = (overrides: Partial<CompanionState> = {}): CompanionState => ({ enabled: false, keepAwake: false, port: 8810, devices: [], pairing: null, routes: routes(), notices: [], ...overrides });
const c = () => ({ busy: false, act: vi.fn(), useLocal: vi.fn(), start: vi.fn(), cancel: vi.fn(), refreshTailscale: vi.fn() }) as unknown as PhoneSetupController;
const page = () =>
  renderToStaticMarkup(createElement(ReachSection, { c: c(), state: f.state as CompanionState, managedBy: null })).replaceAll("&#x27;", "'");

beforeEach(() => {
  f.bridge = {};
  f.state = state();
});

describe("How your phone reaches this computer", () => {
  it("with nothing paired and no way in on, keeps its heading over one row that says they are off and adding a phone turns them on", () => {
    const html = page();
    expect(html).toMatch(/<h3[^>]*>How your phone reaches this computer<\/h3>[\s\S]*data-reach-fold/);
    expect(html).toMatch(/data-reach-fold[^>]*>[\s\S]*Off · Adding a phone turns these on/);
    expect(html).not.toContain("You can change them here");
    expect(html).not.toContain('data-route-row="wifi"');
  });

  it("with a way on, shows the ways in, no HTTPS address and no Tailscale switch: the private network row has it", () => {
    f.state = state({ routes: routes({ wifi: true }) });
    const html = page();
    expect(html).toMatch(/data-route-row="wifi"[\s\S]*?Keep this computer awake/);
    expect(html).not.toContain("HTTPS address");
    expect(html).not.toContain('data-route-row="tailscale"');
    expect(html).not.toContain("More ways in");
  });

  it("shows each route on as a switch, open once a phone is paired", () => {
    f.state = state({ routes: routes({ wifi: true, tailscale: true }) });
    let html = page();
    expect(html).toMatch(/Same Wi-Fi[\s\S]*?data-route-row="wifi"[\s\S]*?aria-checked="true"[\s\S]*?On · waiting for a paired device/);
    expect(html).not.toContain('data-route-row="tailscale"');
    f.state = state({ enabled: true, routes: routes({ wifi: true }), devices: [phone] });
    html = page();
    expect(html, "a switch that is on needs no line saying so").not.toContain("On · since");
    expect(html).not.toContain("data-reach-fold");
  });
});


describe("Keep this computer awake", () => {
  const awake = (html: string) => html.match(/<div role="group"[^>]*>(?:(?!<div role="group").)*?Keep this computer awake[\s\S]*?<button[^>]*role="switch"[^>]*>/)![0];

  it("can be turned on when Your other computers is the only way in that is on", () => {
    f.state = state({ routes: { ...routes({ tailscale: true }), tailscale: { on: true, since: NOV_7, name: "mac.tail1.ts.net", computers: true } } });
    const row = awake(page());
    expect(row).not.toContain("data-settings-inert");
    expect(row).not.toContain('disabled=""');
    f.state = state();
    expect(page()).not.toContain("Keep this computer awake");
  });
});

describe("Add a phone's steps", () => {
  const steps = (overrides: Partial<CompanionState> = {}) =>
    renderToStaticMarkup(createElement(PairPhoneSteps, { c: c(), state: state(overrides), codeView: "PAIRING_CODE_VIEW" })).replaceAll("&#x27;", "'");

  it("asks before anything listens, with Same Wi-Fi picked", () => {
    const html = steps();
    expect(html).toContain("How will your phone reach this computer?");
    expect(html.match(/type="checkbox"/g)).toHaveLength(1);
    expect(html.match(/<input[^>]*value="wifi"[^>]*>/)![0]).toContain('checked=""');
    expect(html).not.toContain('type="radio"');
    expect(html).toContain(">Turn on and show code<");
    expect(html).toContain("You can turn these off any time in Devices.");
    expect(html).not.toContain(">Cancel<");
    expect(html).not.toContain("PAIRING_CODE_VIEW");
  });

  it("goes straight to the code when a way in is already on", () => {
    expect(steps({ routes: routes({ wifi: true }) })).toBe("PAIRING_CODE_VIEW");
  });
});

describe("route words", () => {
  it("reads a route's state and the reach line in plain words", () => {
    expect(routeStateText(off, 0)).toBe("Off");
    expect(routeStateText({ on: true, since: NOV_7 }, 0)).toBe("On · waiting for a paired device");
    expect(reachLine({ routes: routes() })).toBe("No way in is on yet.");
    expect(reachLine({ routes: routes({ tailscale: true, wifi: true }) })).toBe("Reaches this computer on the same Wi-Fi and on your private network.");
    expect(reachLine({ routes: routes({ wifi: true }) })).toBe("Reaches this computer on the same Wi-Fi.");
  });
});

describe("open pairing codes", () => {
  it("lists a code still open, until when it works, with Revoke", () => {
    const expiresAt = new Date(2026, 10, 7, 11, 14).getTime();
    const html = renderToStaticMarkup(createElement(OpenCodeRow, { c: c(), state: state({ pairing: { code: "123456", token: "dmz_pair_x", expiresAt } }) }));
    expect(html).toMatch(/Pairing code open · works until 11:14/);
    expect(html).toContain(">Revoke<");
    expect(html).not.toContain("123456");
    expect(renderToStaticMarkup(createElement(OpenCodeRow, { c: c(), state: state() }))).toBe("");
  });
});
