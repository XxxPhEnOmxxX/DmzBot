// @vitest-environment happy-dom
// The real controller and view run against a fake preload bridge.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";
import { PhoneSetupFlowView, usePhoneSetupController, type CompanionState } from "./PhoneSetupFlow";

/** Settings' pairing panel: the flow with its own controller, as CompanionSection mounts it. */
function PhoneSetupFlow() {
  return createElement(PhoneSetupFlowView, { controller: usePhoneSetupController() });
}

function desktop(routes?: { wifi: boolean; tailscale: boolean }) {
  let companion: CompanionState = {
    enabled: false, keepAwake: false, port: 8810, devices: [], pairing: null,
    ...(routes ? {
      routes: {
        wifi: { on: routes.wifi, since: null },
        tailscale: { on: routes.tailscale, since: null, name: routes.tailscale ? "ada-mac.tail1234.ts.net" : null },
      },
    } : {}),
  };
  const bridge = {
    companion: {
      state: vi.fn(async () => companion),
      start: vi.fn(async () => {
        companion = { ...companion, enabled: true, endpoints: [], lan: "192.168.1.34" };
        return companion;
      }),
      stop: vi.fn(async () => companion),
      keepAwake: vi.fn(async () => companion),
      refreshTailscale: vi.fn(async () => companion),
      pairing: vi.fn(async (open: boolean) => {
        companion = {
          ...companion,
          pairing: open
            ? { code: "123456", token: `dmz_pair_${"a".repeat(43)}`, expiresAt: Date.now() + 120_000 }
            : null,
        };
        return companion;
      }),
      cloudDesktop: vi.fn(async () => companion),
      browserControl: vi.fn(async () => companion),
      revoke: vi.fn(async () => companion),
    },
  };
  return { bridge };
}

let host: HTMLDivElement;
let root: Root;
const text = () => host.textContent ?? "";
const button = (label: string) =>
  [...host.querySelectorAll("button")].find((candidate) => candidate.textContent?.trim() === label) ?? null;

beforeEach(() => {
  setLocale("en");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  delete (globalThis as { ogb?: unknown }).ogb;
});

async function startPairing(fake: ReturnType<typeof desktop>) {
  (globalThis as { ogb?: unknown }).ogb = fake.bridge;
  flushSync(() => root.render(createElement(PhoneSetupFlow)));
  await vi.waitFor(() => expect(button("Pair a device")?.disabled).toBe(false));
  button("Pair a device")!.click();
}

const qr = () => vi.waitFor(() => expect(host.querySelector('[aria-label="Device pairing QR code"]')).not.toBeNull());
const address = () => {
  flushSync(() => button("Reveal")!.click());
  return text();
};

describe("Pair a device with no account", () => {
  it.each([
    ["no way in saved", undefined],
    ["Same Wi-Fi on", { wifi: true, tailscale: false }],
    ["both ways on", { wifi: true, tailscale: true }],
  ])("opens the Same Wi-Fi code with %s, with no sign-in step", async (_name, routes) => {
    const fake = desktop(routes);
    await startPairing(fake);

    await qr();
    expect(fake.bridge.companion.start).toHaveBeenCalledOnce();
    expect(fake.bridge.companion.refreshTailscale).not.toHaveBeenCalled();
    expect(fake.bridge.companion.pairing).toHaveBeenCalledWith(true);
    expect(host.querySelector('input[autocomplete="email"]')).toBeNull();
    expect(address()).toContain("192.168.1.34:8810");
  });

  it("opens the Tailscale code when Tailscale is the only way in", async () => {
    const fake = desktop({ wifi: false, tailscale: true });
    await startPairing(fake);

    await qr();
    expect(fake.bridge.companion.refreshTailscale).toHaveBeenCalledOnce();
    expect(address()).toContain("ada-mac.tail1234.ts.net:8810");
  });
});
