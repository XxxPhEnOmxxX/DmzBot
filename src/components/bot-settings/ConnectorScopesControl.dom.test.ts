// @vitest-environment happy-dom
// The per-account boxes in a real DOM: ticking every listed account keeps them as a limit, so an account connected
// later stays off until it is ticked too.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setLocale } from "@/lib/i18n";
import { ConnectorScopesControl } from "./ConnectorScopesControl";

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  setLocale("en");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
});

describe("ConnectorScopesControl accounts", () => {
  const accounts = { gmail: [{ id: "ca_work", alias: "work", status: "ACTIVE" }, { id: "ca_home", alias: "home", status: "ACTIVE" }] };
  const render = (scopes: Parameters<typeof ConnectorScopesControl>[0]["scopes"], onChange: (next: unknown) => void) =>
    flushSync(() => root.render(createElement(ConnectorScopesControl, { name: "Scout", connectedSlugs: ["gmail"], accounts, scopes, onChange })));
  const box = (alias: string) => [...host.querySelectorAll("label")].find((label) => label.textContent === alias)!.querySelector("input")!;

  it("keeps a limit when the last unticked account is ticked back", () => {
    const changes: unknown[] = [];
    render({ apps: { gmail: "read" }, accounts: { gmail: ["ca_work"] } }, (next) => changes.push(next));
    expect(box("work").checked).toBe(true);
    expect(box("home").checked).toBe(false);
    flushSync(() => box("home").click());
    expect(changes).toEqual([{ apps: { gmail: "read" }, accounts: { gmail: ["ca_work", "ca_home"] } }]);
  });

  it("starts a limit from every connected account when one is unticked", () => {
    const changes: unknown[] = [];
    render({ apps: { gmail: "read" } }, (next) => changes.push(next));
    flushSync(() => box("work").click());
    expect(changes).toEqual([{ apps: { gmail: "read" }, accounts: { gmail: ["ca_home"] } }]);
  });

  it("brings the accounts back with an app put on again, at the level pressed", () => {
    const changes: Parameters<typeof ConnectorScopesControl>[0]["scopes"][] = [], press = (label: string) => flushSync(() => [...host.querySelectorAll("button")].find((button) => button.textContent === label)!.click());
    render({ apps: { gmail: "read" }, accounts: { gmail: ["ca_work"] } }, (next) => changes.push(next as never));
    press("Off");
    expect(changes[0]).toEqual({ apps: {}, off: { gmail: { level: "read", accounts: ["ca_work"] } } });
    render(changes[0], (next) => changes.push(next as never));
    press("Read & write");
    expect(changes[1]).toEqual({ apps: { gmail: "write" }, accounts: { gmail: ["ca_work"] } });
  });

  it("puts on in no account an app nothing is remembered of, and asks which", () => {
    const changes: Parameters<typeof ConnectorScopesControl>[0]["scopes"][] = [], press = (label: string) => flushSync(() => [...host.querySelectorAll("button")].find((button) => button.textContent === label)!.click());
    render({ apps: {} }, (next) => changes.push(next as never));
    press("Read");
    expect(changes[0]).toEqual({ apps: { gmail: "read" }, accounts: { gmail: [] } });
    render(changes[0], (next) => changes.push(next as never));
    expect([box("work").checked, box("home").checked]).toEqual([false, false]);
    expect(host.textContent).toContain("nobody picked the accounts");
    press("Read & write");
    expect(changes[1], "another level gives no account either").toEqual({ apps: { gmail: "write" }, accounts: { gmail: [] } });
    flushSync(() => box("work").click());
    expect(changes[2]).toEqual({ apps: { gmail: "read" }, accounts: { gmail: ["ca_work"] } });
  });

  it("puts on without a limit an app that has no account of the company's to pick", () => {
    const changes: unknown[] = [];
    for (const one of [{ connectedSlugs: ["email"], accounts: {} }, { connectedSlugs: ["gmail"], eachPersons: ["gmail"] }]) {
      flushSync(() => root.render(createElement(ConnectorScopesControl, { name: "Scout", accounts, scopes: { apps: {} }, onChange: (next: unknown) => changes.push(next), ...one })));
      flushSync(() => [...host.querySelectorAll("button")].find((button) => button.textContent === "Read & write")!.click());
    }
    expect(changes).toEqual([{ apps: { email: "write" } }, { apps: { gmail: "write" } }]);
  });

  it("says why the app does not work once none of its accounts is connected any more", () => {
    const text = "can't use this app now";
    render({ apps: { gmail: "read" }, accounts: { gmail: ["ca_gone"] } }, () => {});
    expect(host.textContent).toContain(text);
    render({ apps: { gmail: "read" }, accounts: { gmail: ["ca_work"] } }, () => {});
    expect(host.textContent).not.toContain(text);
  });
});
