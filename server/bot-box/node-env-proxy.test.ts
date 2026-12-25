// What a box's environment says about Node's env proxy and ALL_PROXY, read through BoxRunner.wrap.
import { describe, expect, it } from "vitest";

import { BOX_EGRESS_PORT, BoxRunner, type RunnerOptions } from "./box.ts";
import { NODE_ENV_PROXY_EXCEPTIONS } from "./node-env-proxy.ts";

const bridge = { socat: "/usr/bin/socat", bridgeScript: "/app/dist-server/bot-box/box-bridge.js", node: "/usr/local/bin/node" };
const setup = { dataDir: "/data/.dmzbot", home: "/data", codeRoots: ["/app"], engineRoots: [], bridges: [{ name: "egress", port: BOX_EGRESS_PORT, socket: "/data/.dmzbot/box/egress.sock" }] };
const runner = (options: Partial<RunnerOptions> = {}) => new BoxRunner({ bwrap: "/usr/bin/bwrap", bridge, setup, denyEnv: new Set(), ...options });

describe("Node's env proxy in a box", () => {
  it("is on for every process on the isolated network, whatever starts it, over what the server held", () => {
    for (const engine of [undefined, "claudeAgent", "codex", "deepseekAgent", "commandCodeAgent", "grokBuild"]) {
      for (const env of [{}, { NODE_USE_ENV_PROXY: "0" }]) {
        expect(runner().wrap({ command: "/bin/sh", args: ["-c", "node s.js"], ...(engine ? { engine } : {}), env }).env.NODE_USE_ENV_PROXY, engine).toBe("1");
      }
    }
  });

  it("has no engine excepted today", () => {
    expect([...NODE_ENV_PROXY_EXCEPTIONS]).toEqual([]);
  });

  it("is absent for an excepted engine, the server's own value too; the others keep it", () => {
    const boxed = runner({ nodeProxyExceptions: new Map([["slowEngine", "its streaming stops behind the switch"]]) });
    const wrapped = boxed.wrap({ command: "slow", args: [], engine: "slowEngine", env: { NODE_USE_ENV_PROXY: "1" } });
    expect(wrapped.env).not.toHaveProperty("NODE_USE_ENV_PROXY");
    expect(wrapped.env.HTTPS_PROXY).toBe(`http://127.0.0.1:${BOX_EGRESS_PORT}`);
    expect(boxed.wrap({ command: "other", args: [], engine: "claudeAgent", env: {} }).env.NODE_USE_ENV_PROXY).toBe("1");
  });

  it("drops an ALL_PROXY that is not http or https on the isolated network, and keeps one that is", () => {
    for (const value of ["socks5://127.0.0.1:1080", "socks5h://proxy.example.test:1080", "proxy.example.test:1080"]) {
      const env = runner().wrap({ command: "x", args: [], env: { ALL_PROXY: value, all_proxy: value } }).env;
      expect(env, value).not.toHaveProperty("ALL_PROXY");
      expect(env, value).not.toHaveProperty("all_proxy");
    }
    for (const value of ["http://proxy.example.test:3128", "HTTPS://proxy.example.test:3128"]) {
      expect(runner().wrap({ command: "x", args: [], env: { ALL_PROXY: value, all_proxy: value } }).env, value).toMatchObject({ ALL_PROXY: value, all_proxy: value });
    }
  });

  it("changes nothing on the shared network", () => {
    const held = { PATH: "/usr/bin", ALL_PROXY: "socks5://127.0.0.1:1080", all_proxy: "socks5://127.0.0.1:1080" };
    expect(runner().wrap({ command: "/opt/chrome", args: [], net: "shared", env: held }).env).toEqual(held);
    expect(runner().wrap({ command: "/opt/chrome", args: [], net: "shared", env: { ...held, NODE_USE_ENV_PROXY: "0" } }).env).toEqual({ ...held, NODE_USE_ENV_PROXY: "0" });
    expect(runner({ nodeProxyExceptions: new Map([["slowEngine", "why"]]) }).wrap({ command: "x", args: [], engine: "slowEngine", net: "shared", env: { NODE_USE_ENV_PROXY: "1" } }).env)
      .toEqual({ NODE_USE_ENV_PROXY: "1" });
  });
});
