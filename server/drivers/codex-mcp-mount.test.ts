import { describe, expect, it } from "vitest";

import { boxProxyEnvNames } from "./codex-mcp-mount.ts";

describe("the names a person's own stdio server gets from a boxed Codex", () => {
  it("carry the box's proxy and the switch that makes Node's fetch use it", () => {
    expect(boxProxyEnvNames(true)).toEqual(["HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy", "NO_PROXY", "no_proxy", "NODE_USE_ENV_PROXY"]);
  });

  it("are none with the box off", () => {
    expect(boxProxyEnvNames(false)).toEqual([]);
  });
});
