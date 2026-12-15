import { describe, expect, it, vi } from "vitest";

import { checkAgentConnection, decideAgentNetwork, parseDestination, type AgentNetwork, type AgentNetworkSource } from "./policy.ts";

const FREE: AgentNetwork = { mode: "free", destinations: [] };
const allowlist = (...destinations: string[]): AgentNetwork => ({ mode: "allowlist", destinations });

describe("parseDestination", () => {
  it("reads a name, a wildcard domain and a public address, each with an optional port", () => {
    expect(parseDestination("api.exemplo.com")).toEqual({ kind: "name", host: "api.exemplo.com" });
    expect(parseDestination(" API.Exemplo.com.:8443 ")).toEqual({ kind: "name", host: "api.exemplo.com", port: 8443 });
    expect(parseDestination("*.exemplo.com")).toEqual({ kind: "wildcard", host: "exemplo.com" });
    expect(parseDestination("*.exemplo.com:443")).toEqual({ kind: "wildcard", host: "exemplo.com", port: 443 });
    expect(parseDestination("203.0.113.7")).toEqual({ kind: "address", host: "203.0.113.7" });
    expect(parseDestination("203.0.113.7:80")).toEqual({ kind: "address", host: "203.0.113.7", port: 80 });
    expect(parseDestination("[2001:db8::1]:443")).toEqual({ kind: "address", host: "2001:db8::1", port: 443 });
    expect(parseDestination("2606:4700::1111")).toEqual({ kind: "address", host: "2606:4700::1111" });
  });

  it("refuses what is not a destination: a URL, a path, credentials, a bad port, a bad name or a wildcard in the middle", () => {
    for (const text of ["", "   ", "https://api.exemplo.com", "api.exemplo.com/v1", "user@api.exemplo.com", "api.exemplo.com:0", "api.exemplo.com:70000",
      "api.exemplo.com:x", "api..exemplo.com", "-api.exemplo.com", "api_exemplo.com", "a.*.exemplo.com", "*", "*.", "api.exemplo.com?x=1", "a b.com",
      "x".repeat(64) + ".com", `${"a.".repeat(127)}com`]) {
      expect(parseDestination(text), JSON.stringify(text)).toEqual({ error: "invalid" });
    }
  });

  it("refuses an address the fixed blocks close, in every spelling a resolver reads, and the localhost names", () => {
    for (const text of ["127.0.0.1", "10.0.0.5:443", "192.168.1.1", "169.254.169.254", "[::1]", "::1", "[fd00:ec2::254]:80", "0.0.0.0", "[::ffff:10.0.0.1]", "0x7f.1", "localhost", "app.localhost:3000", "*.localhost"]) {
      expect(parseDestination(text), text).toEqual({ error: "blocked" });
    }
  });
});

describe("decideAgentNetwork", () => {
  const to = (host: string, port = 443) => ({ host, port });

  it("Livre: every destination passes", () => {
    expect(decideAgentNetwork(to("anything.example"), { policy: FREE })).toEqual({ allow: true });
    expect(decideAgentNetwork(to("203.0.113.7", 8080), { policy: FREE })).toEqual({ allow: true });
  });

  it("Só destinos permitidos: a destination passes only by a name, a wildcard or an address on the list, and its port when it has one", () => {
    const policy = allowlist("api.exemplo.com", "*.cdn.exemplo.com", "203.0.113.7:8443", "[2001:db8::1]");
    expect(decideAgentNetwork(to("api.exemplo.com"), { policy })).toEqual({ allow: true });
    expect(decideAgentNetwork(to("API.EXEMPLO.COM."), { policy })).toEqual({ allow: true });
    expect(decideAgentNetwork(to("a.cdn.exemplo.com"), { policy })).toEqual({ allow: true });
    expect(decideAgentNetwork(to("a.b.cdn.exemplo.com", 80), { policy })).toEqual({ allow: true });
    expect(decideAgentNetwork(to("203.0.113.7", 8443), { policy })).toEqual({ allow: true });
    expect(decideAgentNetwork(to("[2001:db8:0::1]"), { policy })).toEqual({ allow: true });
    for (const target of [to("cdn.exemplo.com"), to("other.exemplo.com"), to("api.exemplo.com.evil.test"), to("203.0.113.7", 443), to("203.0.113.8", 8443), to("xapi.exemplo.com")]) {
      expect(decideAgentNetwork(target, { policy }), JSON.stringify(target)).toEqual({ allow: false, reason: "outside-policy" });
    }
  });

  it("an empty list, and an invalid or blocked entry on it, match nothing", () => {
    expect(decideAgentNetwork(to("api.exemplo.com"), { policy: allowlist() })).toEqual({ allow: false, reason: "outside-policy" });
    expect(decideAgentNetwork(to("127.0.0.1"), { policy: allowlist("127.0.0.1", "not a destination") })).toEqual({ allow: false, reason: "outside-policy" });
  });

  it("the bot's list only narrows: with it the intersection holds, without it the server's policy, and it never widens", () => {
    expect(decideAgentNetwork(to("api.exemplo.com"), { policy: FREE, botAllow: ["api.exemplo.com"] })).toEqual({ allow: true });
    expect(decideAgentNetwork(to("other.exemplo.com"), { policy: FREE, botAllow: ["api.exemplo.com"] })).toEqual({ allow: false, reason: "outside-bot-list" });
    expect(decideAgentNetwork(to("other.exemplo.com"), { policy: allowlist("api.exemplo.com"), botAllow: ["other.exemplo.com"] })).toEqual({ allow: false, reason: "outside-policy" });
    expect(decideAgentNetwork(to("a.exemplo.com"), { policy: allowlist("*.exemplo.com"), botAllow: ["a.exemplo.com"] })).toEqual({ allow: true });
    expect(decideAgentNetwork(to("b.exemplo.com"), { policy: allowlist("*.exemplo.com"), botAllow: ["a.exemplo.com"] })).toEqual({ allow: false, reason: "outside-bot-list" });
    // No list, and an empty one, leave the server's policy (decisions.md#contratos-da-trilha-b-da-05, item 5).
    expect(decideAgentNetwork(to("other.exemplo.com"), { policy: FREE })).toEqual({ allow: true });
    expect(decideAgentNetwork(to("other.exemplo.com"), { policy: FREE, botAllow: [] })).toEqual({ allow: true });
  });
});

describe("checkAgentConnection: the one decision both gates ask at each new connection", () => {
  function source(policy: () => AgentNetwork, botAllow: Record<string, string[]> = {}) {
    const recorded: unknown[] = [], denied: unknown[] = [];
    const value: AgentNetworkSource = { policy, botAllow: (bot) => botAllow[bot], record: (entry) => recorded.push(entry), denied: (entry) => denied.push(entry) };
    return { value, recorded, denied };
  }
  const who = { bot: "bot-a", person: "p_ana" };
  const target = { host: "api.exemplo.com", port: 443 };

  it("Livre: passes and records the destination once it is reached, with host, port, bot and who asked only", () => {
    const { value, recorded } = source(() => FREE);
    const verdict = checkAgentConnection(target, who, value);
    expect(verdict.allow).toBe(true);
    expect(recorded).toEqual([]);
    if (verdict.allow) verdict.reached();
    expect(recorded).toEqual([{ host: "api.exemplo.com", port: 443, bot: "bot-a", person: "p_ana" }]);
  });

  it("Só destinos permitidos records nothing, and a denial is reported with its reason", () => {
    const { value, recorded, denied } = source(() => allowlist("api.exemplo.com"), { "bot-a": ["api.exemplo.com"] });
    const passed = checkAgentConnection(target, who, value);
    if (passed.allow) passed.reached();
    expect(recorded).toEqual([]);
    expect(checkAgentConnection({ host: "other.exemplo.com", port: 443 }, who, value)).toEqual({ allow: false, reason: "outside-policy" });
    expect(denied).toEqual([{ host: "other.exemplo.com", port: 443, bot: "bot-a", person: "p_ana", reason: "outside-policy" }]);
  });

  it("reads the policy at each new connection: a change holds from the next one", () => {
    let policy: AgentNetwork = FREE;
    const { value } = source(() => policy);
    expect(checkAgentConnection(target, who, value).allow).toBe(true);
    policy = allowlist("elsewhere.exemplo.com");
    expect(checkAgentConnection(target, who, value)).toEqual({ allow: false, reason: "outside-policy" });
    policy = allowlist("api.exemplo.com");
    expect(checkAgentConnection(target, who, value).allow).toBe(true);
  });

  it("denies when it does not know who connects, when it has no policy to read, and when reading it fails", () => {
    const { value } = source(() => FREE);
    expect(checkAgentConnection(target, null, value)).toEqual({ allow: false, reason: "no-identity" });
    expect(checkAgentConnection(target, who, null)).toEqual({ allow: false, reason: "no-policy" });
    const broken = source(() => { throw new Error("config.json unreadable"); });
    expect(checkAgentConnection(target, who, broken.value)).toEqual({ allow: false, reason: "no-policy" });
  });

  it("a source that fails to record or to report a denial changes nothing, and says so in one log line a minute", () => {
    const lines: string[] = [];
    vi.spyOn(console, "warn").mockImplementation((...args: unknown[]) => { lines.push(args.map(String).join(" ")); });
    // An hour past any earlier warning of this module, so the minute starts here.
    let now = Date.now() + 3_600_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const token = `dmz_t0_${"a1".repeat(24)}`;
    let policy: AgentNetwork = FREE;
    const fail = () => { throw Object.assign(new Error(`ENOSPC: no space left on device, write '/data/api.exemplo.com ${token}'`), { code: "ENOSPC" }); };
    const value: AgentNetworkSource = { policy: () => policy, botAllow: () => undefined, record: fail, denied: fail };
    const reachTwice = () => {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const verdict = checkAgentConnection(target, who, value);
        expect(verdict.allow).toBe(true);
        if (verdict.allow) expect(() => verdict.reached()).not.toThrow();
      }
    };
    const denyTwice = () => {
      for (let attempt = 0; attempt < 2; attempt += 1) expect(checkAgentConnection(target, who, value)).toEqual({ allow: false, reason: "outside-policy" });
    };
    try {
      reachTwice();
      policy = allowlist("elsewhere.exemplo.com");
      denyTwice();
      const RECORD = "[agent-network] the destinations log failed [ENOSPC]; connections go on as decided";
      const DENIAL = "[agent-network] a denial report failed [ENOSPC]; connections go on as decided";
      expect(lines, "one line for each origin in the same minute, never two of one").toEqual([RECORD, DENIAL]);
      now += 59_999;
      denyTwice();
      policy = FREE;
      reachTwice();
      expect(lines).toHaveLength(2);
      now += 1;
      reachTwice();
      expect(lines, "a minute on, the destinations log says so again, alone").toEqual([RECORD, DENIAL, RECORD]);
      for (const line of lines) for (const secret of ["api.exemplo.com", token, "bot-a", "p_ana"]) expect(line).not.toContain(secret);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("a process with no conversation is recorded with no person, and still under the policy and the bot's list", () => {
    const { value, recorded } = source(() => FREE, { "bot-a": ["api.exemplo.com"] });
    const verdict = checkAgentConnection(target, { bot: "bot-a", person: null }, value);
    if (verdict.allow) verdict.reached();
    expect(recorded).toEqual([{ host: "api.exemplo.com", port: 443, bot: "bot-a", person: null }]);
    expect(checkAgentConnection({ host: "other.exemplo.com", port: 443 }, { bot: "bot-a", person: null }, value)).toEqual({ allow: false, reason: "outside-bot-list" });
  });
});
