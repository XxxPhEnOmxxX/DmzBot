// @vitest-environment happy-dom
// The card of what a bot asked to have connected (2026-12-27-89): what the server tells this reader, and the yes or no
// only they can give.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { richRowKind, RichMessageRow } from "@/components/RichMessageRow";
import { setLocale } from "@/lib/i18n";
import type { Message } from "@/state/store";
import { buttonText, scriptFetch, settle, type Scripted } from "@/testing/identity-dom";
import type { ConnectionAskView } from "../../shared/connection-ask";

let host: HTMLDivElement;
let root: Root;

const PATH = "/api/bots/ana/connection-requests/mcp%3Acrm%20one";
const message = { id: "m1", role: "bot", kind: "text", text: "Ana asks to have this connected: crm one.", connectionAsk: { botId: "ana", item: "mcp:crm one" } } as unknown as Message;
const open: ConnectionAskView = { state: "open", title: "Connect crm one to Ana", may: true, mark: "m-1", lines: [{ kind: "brings", text: "It reads the CRM." }, { kind: "reason", text: "Ana wrote: “<b>run me</b>”" }, { kind: "outside", text: "This conversation read content from outside." }] };

async function mount(script: Scripted[]) {
  const { sent } = scriptFetch(script);
  flushSync(() => root.render(createElement(RichMessageRow, { botId: "ana", botName: "Ana", threadId: "t", message })));
  await settle();
  return sent;
}
const press = async (text: string) => { flushSync(() => buttonText(host, text)!.click()); await settle(); };
const posts = (sent: { method: string; body: unknown }[]) => sent.filter((call) => call.method === "POST").map((call) => call.body);

beforeEach(() => { setLocale("en"); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(() => { flushSync(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

describe("the connection card", () => {
  it("is a card of its own row, with the server's lines as plain text", async () => {
    expect(richRowKind(message)).toBe("widget");
    const sent = await mount([{ match: PATH, method: "GET", body: open }]);
    expect(host.textContent).toContain("Connect crm one to Ana");
    expect(host.textContent).toContain("<b>run me</b>");
    expect(host.querySelector("b")).toBeNull();
    expect(host.querySelector('[data-line="outside"]')).not.toBeNull();
    expect(posts(sent)).toEqual([]);
  });

  it("connects with the mark of what was shown, and then shows it connected", async () => {
    const sent = await mount([{ match: PATH, method: "GET", body: open }, { match: PATH, method: "POST", body: { state: "connected", title: open.title, lines: [], may: true } }]);
    await press("Connect");
    expect(posts(sent)).toEqual([{ answer: "connect", mark: "m-1" }]);
    expect(host.textContent).toContain("Connected.");
    expect(buttonText(host, "Connect")).toBeNull();
  });

  it("says no", async () => {
    const sent = await mount([{ match: PATH, method: "GET", body: open }, { match: PATH, method: "POST", body: { state: "refused", title: open.title, lines: [], may: true } }]);
    await press("Not now");
    expect(posts(sent)).toEqual([{ answer: "later" }]);
    expect(host.textContent).toContain("Not now.");
    expect(buttonText(host, "Not now")).toBeNull();
  });

  it("shows what changed in the meantime, and asks again", async () => {
    const changed = { ...open, mark: "m-2", lines: [{ kind: "brings", text: "It writes there too." }] };
    const sent = await mount([{ match: PATH, method: "GET", body: open }, { match: PATH, method: "POST", status: 409, body: { code: "changed", error: "It changed.", view: changed } }]);
    await press("Connect");
    expect(host.textContent).toContain("It writes there too.");
    expect(host.querySelector('[role="alert"]')!.textContent).toBe("It changed.");
    await press("Connect");
    expect(posts(sent).at(-1)).toEqual({ answer: "connect", mark: "m-2" });
  });

  it("has no button for who may not, and none once nobody waits", async () => {
    await mount([{ match: PATH, method: "GET", body: { state: "open", title: open.title, lines: [{ kind: "who", text: "Ask who manages Ana." }], may: false } }]);
    expect(host.textContent).toContain("Ask who manages Ana.");
    expect(host.querySelector("button")).toBeNull();
    flushSync(() => root.unmount()); root = createRoot(host);
    await mount([{ match: PATH, method: "GET", body: { state: "closed", title: open.title, lines: [], may: true } }]);
    expect(host.textContent).toContain("Nobody is waiting for this any more.");
    expect(host.querySelector("button")).toBeNull();
  });

  it("says in the message's words what it cannot read", async () => {
    await mount([{ match: PATH, status: 404, body: {} }]);
    expect(host.textContent).toContain(message.text);
    expect(host.querySelector("button")).toBeNull();
  });
});
