// @vitest-environment happy-dom
// The group names a room needs are read once someone there is in a group, and again when the groups change (D6).
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { forgetIdentity } from "@/identity/use-identity";
import { publishLiveFrame } from "@/lib/live-events";
import { departmentChoices } from "@/lib/mentions";
import { scriptFetch, settle } from "@/testing/identity-dom";
import { useGroupNames } from "./group-names";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ME = { match: /identity\/me$/, body: { person: { id: "p1", email: "gina@acme.test", name: "Gina", profile: { id: "x", kind: "custom", name: "X" } }, permissions: [] } };
const members = [{ id: "ana", name: "Ana", unitId: "u1" }, { id: "bia", name: "Bia" }];
const Offered = () => { useGroupNames(members); return createElement("p", null, departmentChoices(members).map((one) => one.name).join(", ")); };

describe("the group names on screen", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("are read for a room with a bot in a group, and again when the groups change", async () => {
    forgetIdentity();
    const unit = { id: "u1", name: "Front desk" };
    scriptFetch([ME, { match: "/api/org", method: "GET", body: { units: [unit] } }]);
    const host = document.createElement("div");
    const root = createRoot(host);
    const wait = async () => { await act(async () => { await settle(); }); await act(async () => { await settle(); }); };
    await act(async () => { root.render(createElement(Offered)); });
    await wait();
    expect(host.textContent).toBe("General, Front desk");
    unit.name = "Lobby";
    await act(async () => { publishLiveFrame({ kind: "org" } as never); });
    await wait();
    expect(host.textContent).toBe("General, Lobby");
    act(() => root.unmount());
  });
});
