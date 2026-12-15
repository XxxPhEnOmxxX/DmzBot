import { describe, expect, it, vi } from "vitest";

import { detectBox, type BoxDetection } from "./detect.ts";
import { serverModeBoxEnv, serverModeBoxRefusal } from "./server-mode-box.ts";

const tools = (found: Record<string, string>) => (name: string) => found[name] ?? null;
const BOX_ON: BoxDetection = { box: "bwrap", reason: null, tools: { bwrap: "/usr/bin/bwrap", socat: "/usr/bin/socat" } };
const SERVER = { DMZ_MODE: "server" };

/** Every condition met unless the case says otherwise; the detection is injected, never the machine's. */
function options(over: Partial<Parameters<typeof serverModeBoxRefusal>[0]> = {}) {
  const close = vi.fn(async () => {});
  return {
    close,
    opts: {
      platform: "linux" as NodeJS.Platform,
      env: { ...SERVER } as NodeJS.ProcessEnv,
      argv: [] as readonly string[],
      detect: vi.fn((): BoxDetection => BOX_ON),
      selfTest: vi.fn(async () => true),
      openBroker: vi.fn(async () => ({ close })),
      ...over,
    },
  };
}

/** The real detection, on a Linux whose bwrap is found and works (or not), with the env the server hands the box. */
const realDetect = (env: NodeJS.ProcessEnv, found: Record<string, string>, probe = true) =>
  () => detectBox({ env: serverModeBoxEnv(env), platform: "linux", probe: () => probe, which: tools(found) });

describe("server mode starts only with the box and the broker", () => {
  it.each(["win32", "darwin"] as const)("refuses %s for its platform, before asking the box anything", async (platform) => {
    const { opts } = options({ platform });
    expect(await serverModeBoxRefusal(opts)).toMatchObject({ code: "platform" });
    expect(opts.detect).not.toHaveBeenCalled();
    expect(opts.openBroker).not.toHaveBeenCalled();
  });

  it("refuses a Linux without bwrap, or one whose kernel refuses the box, for its detection", async () => {
    const noBwrap = options({ detect: realDetect(SERVER, {}) });
    expect(await serverModeBoxRefusal(noBwrap.opts)).toMatchObject({ code: "detection" });
    const refused = options({ detect: realDetect(SERVER, { bwrap: "/usr/bin/bwrap" }, false) });
    expect(await serverModeBoxRefusal(refused.opts)).toMatchObject({ code: "detection" });
    expect(noBwrap.opts.openBroker).not.toHaveBeenCalled();
  });

  it("refuses a box whose self-check fails, or throws, for its detection", async () => {
    const failing = options({ selfTest: vi.fn(async () => false) });
    expect(await serverModeBoxRefusal(failing.opts)).toMatchObject({ code: "detection" });
    expect(failing.opts.openBroker).not.toHaveBeenCalled();
    const throwing = options({ selfTest: vi.fn(async () => { throw new Error("probe died"); }) });
    expect(await serverModeBoxRefusal(throwing.opts)).toMatchObject({ code: "detection" });
  });

  it.each(["0", "off"])("refuses DMZ_BOT_BOX=%s as not required, with the real detection and with a box that is on", async (value) => {
    const env = { ...SERVER, DMZ_BOT_BOX: value };
    const real = options({ env, detect: realDetect(env, { bwrap: "/usr/bin/bwrap" }) });
    expect(await serverModeBoxRefusal(real.opts)).toMatchObject({ code: "not-required" });
    const injected = options({ env });
    expect(await serverModeBoxRefusal(injected.opts)).toMatchObject({ code: "not-required" });
    expect(injected.opts.openBroker).not.toHaveBeenCalled();
  });

  it("refuses --no-sandbox as not required", async () => {
    const { opts } = options({ argv: ["serve", "--no-sandbox"] });
    expect(await serverModeBoxRefusal(opts)).toMatchObject({ code: "not-required" });
    expect(opts.openBroker).not.toHaveBeenCalled();
  });

  it("hands the box DMZ_BOT_BOX=required in server mode, unless the operator switched it off, and changes nothing locally", () => {
    expect(serverModeBoxEnv(SERVER)).toEqual({ ...SERVER, DMZ_BOT_BOX: "required" });
    expect(serverModeBoxEnv({ ...SERVER, DMZ_BOT_BOX: "1" }).DMZ_BOT_BOX).toBe("required");
    expect(serverModeBoxEnv({ ...SERVER, DMZ_BOT_BOX: "required" }).DMZ_BOT_BOX).toBe("required");
    expect(serverModeBoxEnv({ ...SERVER, DMZ_BOT_BOX: "0" }).DMZ_BOT_BOX).toBe("0");
    expect(serverModeBoxEnv({ ...SERVER, DMZ_BOT_BOX: " Off " }).DMZ_BOT_BOX).toBe(" Off ");
    const local = { DMZ_SERVER_IMAGE: "1" };
    expect(serverModeBoxEnv(local)).toBe(local);
    expect(serverModeBoxEnv(local)).toEqual({ DMZ_SERVER_IMAGE: "1" });
    const original = { ...SERVER };
    serverModeBoxEnv(original);
    expect(original).toEqual(SERVER);
  });

  it("refuses DMZ_BOT_BOX=1 no more than required: server mode takes it as required", async () => {
    const env = { ...SERVER, DMZ_BOT_BOX: "1" };
    const { opts } = options({ env, detect: realDetect(env, { bwrap: "/usr/bin/bwrap" }) });
    expect(await serverModeBoxRefusal(opts)).toBeNull();
  });

  it("takes server mode with no DMZ_BOT_BOX as required, so the box is looked for at all", async () => {
    const { opts, close } = options({ detect: realDetect(SERVER, { bwrap: "/usr/bin/bwrap" }) });
    expect(await serverModeBoxRefusal(opts)).toBeNull();
    expect(close).toHaveBeenCalledOnce();
  });

  it("refuses a broker that does not open", async () => {
    const { opts } = options({ openBroker: vi.fn(async () => { throw new Error("EADDRINUSE"); }) });
    expect(await serverModeBoxRefusal(opts)).toMatchObject({ code: "broker" });
  });

  it.each([
    ["Podman", { ...SERVER, container: "podman", DMZ_PODMAN_SERVICE: "/srv/dmz", DMZ_SERVER_IMAGE: "1" }],
    ["Node", { ...SERVER }],
    ["Node with DMZ_BOT_BOX=required", { ...SERVER, DMZ_BOT_BOX: "required" }],
  ])("lets %s on Linux with a working bwrap start", async (_name, env) => {
    const { opts } = options({ env, detect: realDetect(env, { bwrap: "/usr/bin/bwrap", socat: "/usr/bin/socat" }) });
    expect(await serverModeBoxRefusal(opts)).toBeNull();
  });

  it("tells the operator why and what to do, with no file path and no secret", async () => {
    const secret = "sk-ant-api03-TESTONLY0000000000000000";
    const env = { ...SERVER, ANTHROPIC_API_KEY: secret };
    const cases = [
      options({ env, platform: "win32" }),
      options({ env, detect: realDetect(env, {}) }),
      options({ env, detect: realDetect(env, { bwrap: "/usr/bin/bwrap" }, false) }),
      options({ env, selfTest: vi.fn(async () => { throw new Error(`self-check at /var/lib/dmz/box with ${secret}`); }) }),
      options({ env: { ...env, DMZ_BOT_BOX: "off" } }),
      options({ env, argv: ["--no-sandbox"] }),
      options({ env, openBroker: vi.fn(async () => { throw new Error(`listen /home/dmz/.dmzbot/box/broker.sock ${secret}`); }) }),
    ];
    const messages = new Set<string>();
    for (const { opts } of cases) {
      const refusal = await serverModeBoxRefusal(opts);
      expect(refusal).not.toBeNull();
      const message = refusal!.message;
      messages.add(message);
      expect(message).not.toContain(secret);
      expect(message).not.toMatch(/[/\\]/);
      expect(message).toMatch(/server mode/i);
      // what to do: every message ends on an instruction to the operator
      expect(message).toMatch(/\b(run|install|allow|remove|start again)\b/i);
    }
    expect(messages.size).toBe(cases.length);
  });

  it("asks nothing in local mode", async () => {
    const { opts } = options({ env: {}, platform: "win32", argv: ["--no-sandbox"] });
    expect(await serverModeBoxRefusal(opts)).toBeNull();
    expect(opts.detect).not.toHaveBeenCalled();
    expect(opts.selfTest).not.toHaveBeenCalled();
    expect(opts.openBroker).not.toHaveBeenCalled();
  });
});
