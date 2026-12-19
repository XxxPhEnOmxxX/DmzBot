// The identity of a bot's browser is on a page, a frame and a worker before the first line of the page runs, even when
// the browser is slow to answer the override. (It was proved on a real Chrome by a slow-identity case of the agent-browser
// connection; the Chrome engine has no sidecar to delay, so what it relies on is the order its own sends keep, which
// CDP runs one session at a time: Chrome holds a target paused until Runtime.runIfWaitingForDebugger.)
import { describe, expect, it } from "vitest";

import type { CdpSession } from "./connection.ts";
import { setUpDocumentSession, setUpWorkerSession, type TargetSetup } from "./targets.ts";

const IDENTITY = { userAgent: "Mozilla/5.0 identity-under-test", acceptLanguage: "en-US" } as unknown as NonNullable<TargetSetup["identity"]>;
const SETUP: TargetSetup = { identity: IDENTITY, focusEmulation: false, interceptFileChooser: false };

/** A session whose override is answered late, as on a busy machine; every send is recorded in the order it was made. */
function slowSession(lateMs: number) {
  const sent: string[] = [];
  const answered: string[] = [];
  const session = {
    send: async (method: string) => {
      sent.push(method);
      if (method === "Emulation.setUserAgentOverride") await new Promise((resolve) => setTimeout(resolve, lateMs));
      answered.push(method);
      return {};
    },
  } as unknown as CdpSession;
  return { session, sent, answered };
}

const before = (sent: string[], first: string, second: string) => sent.indexOf(first) !== -1 && sent.indexOf(first) < sent.indexOf(second);

describe("the identity of a target the Chrome engine holds paused", () => {
  it.each([["a page", true], ["a frame in another process", false]])("is sent before %s is let run, and setup ends only once it was answered", async (_name, isPage) => {
    const { session, sent, answered } = slowSession(60);
    await setUpDocumentSession(session, SETUP, { isPage });
    expect(before(sent, "Emulation.setUserAgentOverride", "Runtime.runIfWaitingForDebugger"), sent.join(", ")).toBe(true);
    expect(answered).toContain("Emulation.setUserAgentOverride");
  });

  it("is sent to a worker before it is let run", () => {
    const { session, sent } = slowSession(60);
    setUpWorkerSession(session, IDENTITY);
    expect(before(sent, "Emulation.setUserAgentOverride", "Runtime.runIfWaitingForDebugger"), sent.join(", ")).toBe(true);
    expect(before(sent, "Network.setUserAgentOverride", "Runtime.runIfWaitingForDebugger"), sent.join(", ")).toBe(true);
  });

  it("is never sent when there is none, and the target is let run all the same", async () => {
    const { session, sent } = slowSession(0);
    await setUpDocumentSession(session, { ...SETUP, identity: null }, { isPage: true });
    expect(sent).not.toContain("Emulation.setUserAgentOverride");
    expect(sent).toContain("Runtime.runIfWaitingForDebugger");
  });
});
