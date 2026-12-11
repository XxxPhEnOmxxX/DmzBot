import { describe, expect, it } from "vitest";

import { diagnoseRemoteAccess, remoteAccessDiagnosisText, type RemoteAccessFacts } from "./remote-access-diagnosis";

type Companion = NonNullable<RemoteAccessFacts["companion"]>;

const route = (on: boolean, name?: string) => ({ on, since: on ? 1 : null, ...(name ? { name } : {}) });

const companion = (overrides: Partial<Companion> = {}): Companion => ({
  enabled: true,
  port: 8810,
  devices: [],
  routes: { wifi: route(true), tailscale: route(false) },
  endpoints: [{ url: "http://192.168.1.23:8810", kind: "lan", priority: 0 }],
  e2e: { enabled: true, descriptor: null },
  ...overrides,
});

const results = (facts: RemoteAccessFacts) => Object.fromEntries(diagnoseRemoteAccess(facts).steps.map((step) => [step.id, step.result]));

describe("the remote access diagnosis", () => {
  it("passes both steps with Same Wi-Fi working and never mentions an account", () => {
    const diagnosis = diagnoseRemoteAccess({ companion: companion() });
    expect(results({ companion: companion() })).toEqual({ computer: "ok", route: "ok" });
    expect(diagnosis.failed).toBe(false);
    expect(diagnosis.headline).toBe("Your phone can reach this computer on the same Wi-Fi.");
    expect(diagnosis.steps.map((step) => step.label)).toEqual(["This computer", "Your phone's way in"]);
    expect(remoteAccessDiagnosisText(diagnosis)).not.toMatch(/account|sign/i);
  });

  it("stops at this computer when the phone link is off, and checks nothing after it", () => {
    const diagnosis = diagnoseRemoteAccess({ companion: companion({ enabled: false }) });
    expect(diagnosis.steps.map((step) => step.result)).toEqual(["failed", "unchecked"]);
    expect(diagnosis.headline).toBe("The phone link is off.");
    expect(diagnosis.next).toEqual(["Turn on Same Wi-Fi."]);
  });

  it("names the phone's way in when Wi-Fi has no address or nothing is on", () => {
    const routes = (wifi: boolean) => ({ wifi: route(wifi), tailscale: route(false) });
    expect(diagnoseRemoteAccess({ companion: companion({ endpoints: [], routes: routes(true) }) }).headline).toBe("This computer isn't on a Wi-Fi network.");
    expect(diagnoseRemoteAccess({ companion: companion({ routes: routes(false) }) }).headline).toBe("No way in is on.");
    const tailnet = { companion: companion({ endpoints: [], routes: { wifi: route(false), tailscale: route(true, "mac.tailnet.ts.net") } }) };
    expect(results(tailnet).route).toBe("ok");
  });

  it("copies the steps, what to try and the facts as one block", () => {
    const diagnosis = diagnoseRemoteAccess({ companion: companion({ enabled: false }), setupTimedOut: true, appVersion: "0.1.158" });
    const text = remoteAccessDiagnosisText(diagnosis);
    expect(text.split("\n")[0]).toBe("MausBot remote access: The phone link is off.");
    expect(text).toContain("This computer: failed · The phone link is off.");
    expect(text).toContain("- Turn on Same Wi-Fi.");
    expect(text).toContain("app: 0.1.158");
    expect(text).toContain("ways_on: wifi");
    expect(text).toContain("setup: timed_out");
  });

  it("never copies an email, address, hostname, IP, pairing code, token, key or device name", () => {
    const secrets = [
      "person@example.com", "c-0123abcd", "mausbot.si", "192.168.1.23", "100.64.0.9", "mac.tailnet.ts.net", "mac.local",
      "482913", "pairtoken_secret", "PUBKEY_secret", "hhash_secret", "eyJ2IjoxfQ", "omb_install_secret", "req_8f3a",
      "device-secret-id", "Ana's iPhone", "Bearer", "relay9.example.com", "openmausbot.com",
    ];
    const leaky = {
      ...companion(),
      addresses: ["192.168.1.23", "100.64.0.9"], lan: "192.168.1.23", tailscale: "100.64.0.9", tailnetName: "mac.tailnet.ts.net",
      hosts: ["mac.local", "mac.tailnet.ts.net"], discovery: { advertising: true, name: "mac.local" },
      endpoints: [
        { url: "http://192.168.1.23:8810", kind: "lan", priority: 0 },
        { url: "https://c-0123abcd.mausbot.si", kind: "hosted", priority: 1 },
        { url: "http://mac.tailnet.ts.net:8810", kind: "tailnet", priority: 2 },
      ],
      routes: { wifi: route(true), tailscale: route(true, "mac.tailnet.ts.net") },
      pairing: { code: "482913", token: "pairtoken_secret", expiresAt: 1 },
      devices: [{ id: "device-secret-id", name: "Ana's iPhone", createdAt: 1, lastSeenAt: 1, cloudDesktopAccess: false }],
      e2e: { enabled: true, descriptor: { v: 1, k: "PUBKEY_secret", h: "hhash_secret", r: ["relay1.openmausbot.com"] } },
      error: undefined,
    } as unknown as Companion;
    const variants: RemoteAccessFacts[] = [
      { companion: leaky, appVersion: "eyJ2IjoxfQ.c2lnbmF0dXJl" },
      { companion: { ...leaky, enabled: false } },
      { companion: { ...leaky, error: "Failed to bind 192.168.1.23:8810 for person@example.com" } },
      { companion: null },
    ];
    for (const facts of variants) {
      const text = remoteAccessDiagnosisText(diagnoseRemoteAccess(facts));
      for (const secret of secrets) expect(text, `${secret} in:\n${text}`).not.toContain(secret);
    }
  });
});
