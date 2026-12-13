// @vitest-environment happy-dom
// Settings → Activity in server mode: the identity events, newest first, a page at a time.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SettingsLook } from "@/components/SettingsPrimitives";
import { setLocale } from "@/lib/i18n";
import { buttonText, scriptFetch, settle } from "@/testing/identity-dom";
import type { AuditEvent } from "../../shared/identity/types";
import { IdentityAudit } from "./IdentityAudit";

let host: HTMLDivElement;
let root: Root;
const line = (seq: number, over: Partial<AuditEvent> = {}): AuditEvent => ({
  seq, at: Date.parse("2026-03-04T05:06:07Z"), actor: "p1", actorName: "Ada Synthetic", event: "password.changed", target: "p1", targetName: "Ada Synthetic", ipPrefix: "203.0.113", details: {}, ...over,
});
const mount = async () => { flushSync(() => root.render(createElement(SettingsLook.Provider, { value: true }, createElement(IdentityAudit)))); await settle(); };

beforeEach(() => { setLocale("en"); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(() => { flushSync(() => root.unmount()); host.remove(); document.body.innerHTML = ""; vi.unstubAllGlobals(); });

describe("identity events in the activity page", () => {
  it("lists the events with names, the event code and the address prefix", async () => {
    scriptFetch([{ match: /\/api\/identity\/audit/, body: { events: [line(2), line(1, { actor: "system", actorName: null, event: "session.created", target: null, targetName: null, ipPrefix: null })], nextBefore: null } }]);
    await mount();
    expect(host.textContent).toContain("Ada Synthetic");
    expect(host.textContent).toContain("password.changed");
    expect(host.textContent).toContain("203.0.113");
    expect(host.textContent).toContain("system");
    expect(buttonText(host, "Show older")).toBeNull();
  });

  it("asks for the next page with the cursor only while there is one", async () => {
    const { sent } = scriptFetch([
      { match: /before=2/, body: { events: [line(1)], nextBefore: null } },
      { match: /\/api\/identity\/audit/, body: { events: [line(3), line(2)], nextBefore: 2 } },
    ]);
    await mount();
    flushSync(() => buttonText(host, "Show older")!.click());
    await settle();
    expect(sent.map((one) => one.path)).toEqual(["/api/identity/audit?limit=50", "/api/identity/audit?limit=50&before=2"]);
    expect(host.querySelectorAll("li").length).toBe(3);
    expect(buttonText(host, "Show older")).toBeNull();
  });

  it("says so when there is nothing yet", async () => {
    scriptFetch([{ match: /\/api\/identity\/audit/, body: { events: [], nextBefore: null } }]);
    await mount();
    expect(host.textContent).toContain("No identity events yet.");
  });
});
