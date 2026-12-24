// @vitest-environment happy-dom
// Who is signed in, as GET /api/identity/me says it: a read that fails is asked again, never taken for an answer.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const refused = vi.hoisted(() => vi.fn());
vi.mock("@/lib/session-ended", () => ({ noteRefusedRequest: refused }));

const { currentIdentity, forgetIdentity, reloadIdentity, useIdentity } = await import("./use-identity");
const { onIdentityStreamRestart } = await import("./identity-events");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const me = { person: { id: "p1", email: "a@example.test", name: "Ada" }, permissions: ["usage.manage"] };
let root: Root | null = null;
let status = 500;
let asked = 0;

const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
async function open() {
  function Probe() { useIdentity(); return null; }
  root = createRoot(document.createElement("div"));
  act(() => root!.render(createElement(Probe)));
  await wait(0);
}
const close = () => { act(() => root?.unmount()); root = null; };

beforeEach(() => {
  forgetIdentity(); refused.mockClear(); status = 500; asked = 0;
  vi.useFakeTimers();
  vi.stubGlobal("fetch", vi.fn(async () => { asked += 1; return Response.json(status === 200 ? me : {}, { status }); }));
});
afterEach(() => { close(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("the account's language", () => {
  it("is what the screen shows once /me answers", async () => {
    localStorage.setItem("dmz-language", "en");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ...me, language: "pt-br" })));
    await open();
    expect(localStorage.getItem("dmz-language")).toBe("pt-br");
  });
});

describe("a first read of /me that fails", () => {
  it.each([500, 404, 200])("says it failed and names nobody (status %i without a person)", async (answer) => {
    status = answer;
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({}, { status: answer })));
    await open();
    expect(currentIdentity()).toEqual({ status: "loading", failed: true });
  });

  it("asks again, waiting longer each time and no longer than half a minute", async () => {
    await open();
    expect(asked).toBe(1);
    for (const [delay, total] of [[1000, 2], [2000, 3], [4000, 4], [8000, 5], [16000, 6], [30000, 7], [30000, 8]]) {
      await wait(delay! - 1);
      expect(asked).toBe(total! - 1);
      await wait(1);
      expect(asked).toBe(total);
    }
  });

  it("stops asking once it is answered, and follows the answer", async () => {
    await open();
    status = 200;
    await wait(1000);
    expect(currentIdentity().status).toBe("server");
    await wait(120_000);
    expect(asked).toBe(2);
  });

  it("asks no more while nothing on the page follows it", async () => {
    await open();
    close();
    await wait(120_000);
    expect(asked).toBe(1);
  });

  it("asks again for whoever opens later", async () => {
    await open();
    close();
    await wait(120_000);
    status = 200;
    await open();
    expect(currentIdentity().status).toBe("server");
  });

  it("is read again when the live stream starts over", async () => {
    await open();
    status = 200;
    act(() => onIdentityStreamRestart());
    await wait(60);
    expect(currentIdentity().status).toBe("server");
  });

  it("checks the session when /me answers 401", async () => {
    status = 401;
    await open();
    expect(refused).toHaveBeenCalled();
  });
});

describe("a later read that fails", () => {
  it("keeps the person as they were, and asks again", async () => {
    status = 200;
    await open();
    status = 500;
    await act(async () => { await reloadIdentity(); });
    expect(currentIdentity().status).toBe("server");
    await wait(1000);
    expect(asked).toBe(3);
  });
});
