// @vitest-environment happy-dom
import { createElement } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Permission } from "../../shared/identity/permissions";
import { forgetIdentity } from "@/identity/use-identity";
import { scriptFetch, settle } from "@/testing/identity-dom";

const fixture = vi.hoisted(() => ({ api: vi.fn(), dispatch: vi.fn(), answer: vi.fn() }));
const bot = { id: "b1", name: "Ada", connectorScopes: undefined, composio: false, toolScope: undefined };
vi.mock("@/state/store", () => ({ api: fixture.api }));
vi.mock("@/state/store-select", () => ({ useStoreDispatch: () => fixture.dispatch, useStoreSelector: (select: (state: unknown) => unknown) => select({ bots: [bot] }) }));
vi.mock("@/lib/sign-in", () => ({ answerSignIn: fixture.answer }));
vi.mock("@/lib/connector-oauth", () => ({ reserveConnectionPage: () => ({ open: async () => true, cancel: () => undefined }) }));
vi.mock("@/lib/connector-poll", () => ({ pollConnector: () => () => undefined }));
vi.mock("@/lib/bot-app-access", () => ({ botAppScope: () => null, appSwitchPatch: () => ({ connectorScopes: { apps: { slack: "write" } } }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const me = (permissions: Permission[]) => [{ match: /identity\/me$/, body: { person: { id: "p1", email: "a@example.test", name: "Ada", profile: { id: "x", kind: "custom", name: "X" } }, permissions } }];
const app = { slug: "slack", label: "Slack", noAuth: false } as never;
const request = { botId: "b1", threadId: "t1", messageId: "m1", place: "browser" } as never;

let root: Root;
let host: HTMLElement;
beforeEach(() => { forgetIdentity(); fixture.api.mockReset(); fixture.dispatch.mockReset(); fixture.answer.mockReset().mockResolvedValue(undefined); host = document.createElement("div"); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); });

async function show(permissions: Permission[], status: { connected: boolean } | undefined) {
  scriptFetch(me(permissions));
  const { HandoffSuggestion } = await import("./HandoffSuggestion");
  await act(async () => { root.render(createElement(HandoffSuggestion, { app, status: status as never, request, botName: "Ada", initialPhase: "ready" })); await settle(); });
}
const connect = () => [...host.querySelectorAll("button")].find((button) => button.textContent === "Connect")!;
const click = async (button: HTMLButtonElement) => { await act(async () => { button.click(); await settle(); }); };

describe("the Connect button of a sign-in suggestion, for someone without connectors.manage", () => {
  it("ends in the failed line: the server refuses the authorize call, and nothing else opens (so the button is not hidden: see the report)", async () => {
    fixture.api.mockRejectedValue(Object.assign(new Error("forbidden"), { status: 403 }));
    await show(["bots.manage"], { connected: false });
    await click(connect());
    expect(fixture.api).toHaveBeenCalledWith("/api/connectors/slack/authorize", { method: "POST" });
    expect(host.querySelector("[data-handoff-suggestion]")?.getAttribute("data-handoff-suggestion")).toBe("failed");
    expect(host.textContent).toContain("Couldn't connect Slack");
  });

  it("is useful when the app is already connected: it links the app to the bot and answers the request", async () => {
    await show(["bots.manage"], { connected: true });
    await click(connect());
    expect(fixture.api).not.toHaveBeenCalled();
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "updateBot", botId: "b1", patch: { connectorScopes: { apps: { slack: "write" } } } });
    expect(fixture.answer).toHaveBeenCalled();
  });

  it("does not link the app to the bot for someone who does not manage bots", async () => {
    await show(["connectors.manage"], { connected: true });
    await click(connect());
    expect(fixture.dispatch).not.toHaveBeenCalled();
    expect(fixture.answer).toHaveBeenCalled();
  });
});
