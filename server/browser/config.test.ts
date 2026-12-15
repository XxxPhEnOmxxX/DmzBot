import { describe, expect, it } from "vitest";

import { AGENT_BROWSER_OFF_KEY, agentBrowserServerModeRefusal, browserEngineConfigSchema, browserEngineKind, browserPaneWanted, cloudDisplayWanted } from "./config.ts";

describe("browser engine proxy configuration", () => {
  it("accepts an unauthenticated SOCKS5 endpoint", () => {
    expect(browserEngineConfigSchema.parse({ egress: { proxy: "socks5://127.0.0.1:1080" } }).egress?.proxy)
      .toBe("socks5://127.0.0.1:1080");
  });

  it("rejects credentials, other protocols, and invalid ports", () => {
    for (const proxy of ["http://127.0.0.1:8080", "socks5://user:pass@proxy.example:1080", "socks5://proxy.example:0", "socks5://proxy.example:65536", "socks5://..example:1080", "socks5://[:::]:1080"]) {
      expect(browserEngineConfigSchema.safeParse({ egress: { proxy } }).success, proxy).toBe(false);
    }
  });
});

describe("the desktop pane setting", () => {
  it("is off unless set, and needs the Chrome engine", () => {
    expect(browserPaneWanted({})).toBe(false);
    expect(browserPaneWanted({ browserEngine: { surface: "pane" } })).toBe(false);
    expect(browserPaneWanted({ browserEngine: { engine: "chrome" } })).toBe(false);
    expect(browserPaneWanted({ browserEngine: { engine: "chrome", surface: "stream" } })).toBe(false);
    expect(browserPaneWanted({ browserEngine: { engine: "chrome", surface: "pane" } })).toBe(true);
    expect(browserEngineConfigSchema.safeParse({ surface: "window" }).success).toBe(false);
    expect(browserEngineConfigSchema.parse({ paneIdentity: "cleaned" }).paneIdentity).toBe("cleaned");
    expect(browserEngineConfigSchema.parse({}).paneIdentity).toBeUndefined();
    expect(browserEngineConfigSchema.safeParse({ paneIdentity: "firefox" }).success).toBe(false);
  });
});

describe("cloud display setting", () => {
  const on = { browserEngine: { engine: "chrome" as const, cloudDisplay: true } };

  it("is off unless asked for", () => {
    expect(browserEngineConfigSchema.parse({}).cloudDisplay).toBeUndefined();
    expect(cloudDisplayWanted({}, "container", "linux")).toBe(false);
    expect(cloudDisplayWanted({ browserEngine: { engine: "chrome" } }, "container", "linux")).toBe(false);
  });

  it("needs the new engine, a server and Linux", () => {
    expect(cloudDisplayWanted(on, "container", "linux")).toBe(true);
    expect(cloudDisplayWanted(on, "server", "linux")).toBe(true);
    expect(cloudDisplayWanted({ browserEngine: { cloudDisplay: true } }, "container", "linux")).toBe(false);
    expect(cloudDisplayWanted(on, "desktop", "linux")).toBe(false);
    expect(cloudDisplayWanted(on, "server", "darwin")).toBe(false);
  });

  it("accepts only a boolean", () => {
    expect(browserEngineConfigSchema.safeParse({ cloudDisplay: "yes" }).success).toBe(false);
  });
});

describe("the engine of the bots' browsers in server mode", () => {
  const server = { DMZ_MODE: "server" };

  it("is the Chrome engine, whatever config.json asks for", () => {
    for (const cfg of [{}, { browserEngine: { engine: "agent-browser" as const } }, { browserEngine: { engine: "chrome" as const } }]) expect(browserEngineKind(cfg, server)).toBe("chrome");
  });

  it("stays as configured in local mode: agent-browser by default", () => {
    expect(browserEngineKind({}, {})).toBe("agent-browser");
    expect(browserEngineKind({ browserEngine: { engine: "agent-browser" } }, {})).toBe("agent-browser");
    expect(browserEngineKind({ browserEngine: { engine: "chrome" } }, {})).toBe("chrome");
  });

  it("refuses agent-browser wherever it is asked for, and says where", () => {
    const cfg = {
      browserEngine: { engine: "agent-browser" as const, attachCdpUrl: "9222" },
      browserProfiles: [{ id: "mine", name: "Mine", browser: "chrome" as const }, { id: "work", name: "Work" }],
    };
    const refusal = agentBrowserServerModeRefusal(cfg, { ...server, DMZ_AGENT_BROWSER_PATH: "/opt/agent-browser" })!;
    expect(refusal).toMatchObject({ code: "agent-browser-off", asked: ["config", "env", "my-chrome", "attach"], key: AGENT_BROWSER_OFF_KEY });
    expect(refusal.message).toMatch(/agent-browser is off in server mode/);
    expect(refusal.message).toMatch(/Chrome engine/);
    for (const named of ["browserEngine.engine", "DMZ_AGENT_BROWSER_PATH", "My Chrome", "browserEngine.attachCdpUrl"]) expect(refusal.message).toContain(named);
    expect(refusal.message).not.toContain("/opt/agent-browser");
  });

  it("asks one thing at a time: each source alone is refused", () => {
    expect(agentBrowserServerModeRefusal({ browserEngine: { engine: "agent-browser" } }, server)?.asked).toEqual(["config"]);
    expect(agentBrowserServerModeRefusal({}, { ...server, DMZ_AGENT_BROWSER_PATH: "/x" })?.asked).toEqual(["env"]);
    expect(agentBrowserServerModeRefusal({ browserProfiles: [{ id: "mine", name: "Mine", browser: "chrome" }] }, server)?.asked).toEqual(["my-chrome"]);
    expect(agentBrowserServerModeRefusal({ browserEngine: { attachCdpUrl: "9222" } }, server)?.asked).toEqual(["attach"]);
  });

  it("has nothing to refuse when nothing asks for agent-browser, and nothing at all in local mode", () => {
    expect(agentBrowserServerModeRefusal({ browserEngine: { engine: "chrome" }, browserProfiles: [{ id: "work", name: "Work" }] }, { ...server, DMZ_AGENT_BROWSER_PATH: " " })).toBeNull();
    expect(agentBrowserServerModeRefusal({ browserEngine: { engine: "agent-browser" } }, { DMZ_AGENT_BROWSER_PATH: "/x" })).toBeNull();
  });
});
