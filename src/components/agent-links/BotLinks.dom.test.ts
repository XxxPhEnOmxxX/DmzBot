// @vitest-environment happy-dom
// The count of a bot panel's links (2026-12-13-14, L6h): adding one on the panel's page reaches the row that opens it,
// which reads again on the notice the server sends to every screen.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";

import type { Bot } from "@/state/store";
import { useBotLinks } from "./AgentLinks";

const api = vi.fn();
const listeners = new Set<() => void>();
vi.mock("@/state/api", () => ({ api: (...args: unknown[]) => api(...args), ApiError: class extends Error { status = 0; } }));
vi.mock("@/identity/use-identity", () => ({ useIdentity: () => ({ status: "server" }) }));
vi.mock("@/lib/default-bot", () => ({ useViewerEmail: () => "lia@example.test", someoneElsesDefaultBot: () => false }));
vi.mock("@/lib/org-events", () => ({ useOrgChanges: (reload: () => void) => { listeners.add(reload); } }));
vi.mock("@/state/store-select", () => ({ useStoreDispatch: () => () => {} }));

const link = { id: "l1", side: "mine", from: { kind: "person", name: "Ana", mine: false }, to: { kind: "bot", name: "Billing", botId: "billing", mine: true } };

function Count() {
  return createElement("p", null, String(useBotLinks({ id: "billing" } as Bot).links.length));
}

describe("the count of a bot panel's links", () => {
  it("follows the server's notice that the links changed", async () => {
    let links: unknown[] = [];
    api.mockImplementation(async () => ({ links }));
    const host = document.createElement("div");
    const root = createRoot(host);
    flushSync(() => root.render(createElement(Count)));
    await vi.waitFor(() => expect(host.textContent).toBe("0"));
    links = [link];
    for (const reload of listeners) reload();
    await vi.waitFor(() => expect(host.textContent).toBe("1"));
    flushSync(() => root.unmount());
  });
});
