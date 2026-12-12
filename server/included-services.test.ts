import { afterEach, describe, expect, it, vi } from "vitest";

import { jevEndpoint } from "./decider/jev.ts";
import { applyIncludedXMessage, boatCredential, deciderCredential, researchCredential, trialCreditCredential, voiceCredential, xCredential, xResearchStatus } from "./included-services.ts";

const RELAY_BOAT = "https://cloud.example.test/api/cloud/services/boat/api/box/v1";
const RELAY_VOICE = "https://cloud.example.test/api/cloud/services/voice/v1";
// A Jev base URL: the relay's one route is <this>/v1/systemone.
const RELAY_DECIDER = "https://cloud.example.test/api/cloud/services/decider";
const cloud = {
  DMZ_CLOUD_BOAT_URL: RELAY_BOAT,
  DMZ_CLOUD_BOAT_TOKEN: "box_dmz_included",
  DMZ_CLOUD_VOICE_URL: RELAY_VOICE,
  DMZ_CLOUD_VOICE_TOKEN: "dmz_voice_included",
  DMZ_CLOUD_DECIDER_URL: RELAY_DECIDER,
  DMZ_CLOUD_DECIDER_TOKEN: "dmz_decide_included",
};

describe("Boat credential", () => {
  it("falls back to the included token, sent only to the relay, when there is no own key", () => {
    expect(boatCredential(undefined, cloud)).toEqual({ token: "box_dmz_included", api: RELAY_BOAT, included: true });
    expect(boatCredential("", cloud)).toEqual({ token: "box_dmz_included", api: RELAY_BOAT, included: true });
  });

  it("uses the person's own key, sent only to Boat, whenever there is one", () => {
    expect(boatCredential("box_own", cloud)).toEqual({ token: "box_own", api: "https://boat.dev/api/v1", included: false });
    // DMZ_BOAT_API points own keys at a stub for dev and tests.
    expect(boatCredential("box_own", { ...cloud, DMZ_BOAT_API: "http://127.0.0.1:9/api/v1" }))
      .toEqual({ token: "box_own", api: "http://127.0.0.1:9/api/v1", included: false });
  });

  it("sends the included token only to the relay even when it comes back as a plain token", () => {
    expect(boatCredential("box_dmz_included", { ...cloud, DMZ_BOAT_API: "http://127.0.0.1:9/api/v1" }))
      .toEqual({ token: "box_dmz_included", api: RELAY_BOAT, included: true });
  });

  it("is included only when both the relay URL and the token are set", () => {
    expect(boatCredential(undefined, {})).toBeNull();
    expect(boatCredential(undefined, { DMZ_CLOUD_BOAT_TOKEN: "box_dmz_included" })).toBeNull();
    expect(boatCredential(undefined, { DMZ_CLOUD_BOAT_URL: RELAY_BOAT })).toBeNull();
    expect(boatCredential(undefined, { DMZ_CLOUD_BOAT_URL: `${RELAY_BOAT}/`, DMZ_CLOUD_BOAT_TOKEN: " box_dmz_included " }))
      .toEqual({ token: "box_dmz_included", api: RELAY_BOAT, included: true });
  });
});

describe("ElevenLabs credential", () => {
  it("falls back to the included token, sent only to the relay, when there is no own key", () => {
    expect(voiceCredential(undefined, cloud)).toEqual({ token: "dmz_voice_included", api: RELAY_VOICE, included: true });
    expect(voiceCredential(undefined, { DMZ_CLOUD_VOICE_TOKEN: "dmz_voice_included" })).toBeNull();
  });

  it("uses the person's own key, sent only to ElevenLabs", () => {
    expect(voiceCredential("sk-own", cloud)).toEqual({ token: "sk-own", api: "https://api.elevenlabs.io/v1", included: false });
    expect(voiceCredential("sk-own", { ...cloud, DMZ_ELEVENLABS_API: "http://127.0.0.1:9/v1" }))
      .toEqual({ token: "sk-own", api: "http://127.0.0.1:9/v1", included: false });
  });

  it("never mixes the two services' tokens", () => {
    expect(voiceCredential("box_dmz_included", cloud)).toMatchObject({ api: "https://api.elevenlabs.io/v1", included: false });
    expect(boatCredential(undefined, { DMZ_CLOUD_VOICE_URL: RELAY_VOICE, DMZ_CLOUD_VOICE_TOKEN: "dmz_voice_included" })).toBeNull();
  });
});

describe("Jev credential", () => {
  // `api` is a Jev base URL: the backend adds /v1/systemone.
  const endpoint = (credential: ReturnType<typeof deciderCredential>) => String(jevEndpoint(credential?.api));

  it("falls back to the included token, sent only to the relay's one route, when there is no own key", () => {
    for (const own of [undefined, "", "   "]) {
      const credential = deciderCredential(own, undefined, cloud);
      expect(credential).toEqual({ token: "dmz_decide_included", api: RELAY_DECIDER, included: true });
      expect(endpoint(credential)).toBe(`${RELAY_DECIDER}/v1/systemone`);
    }
  });

  it("uses the person's own key, sent only to Jev or their own base URL", () => {
    const own = deciderCredential(" tsk_own ", undefined, cloud);
    expect(own).toEqual({ token: "tsk_own", api: "https://api.typesafe.ai", included: false });
    expect(endpoint(own)).toBe("https://api.typesafe.ai/v1/systemone");
    const local = deciderCredential("tsk_own", "http://127.0.0.1:9", cloud);
    expect(local).toEqual({ token: "tsk_own", api: "http://127.0.0.1:9", included: false });
    expect(endpoint(local)).toBe("http://127.0.0.1:9/v1/systemone");
  });

  it("sends the included token only to the relay, whatever base URL is set for own keys", () => {
    expect(deciderCredential(undefined, "http://127.0.0.1:9", cloud)).toMatchObject({ token: "dmz_decide_included", included: true });
    expect(endpoint(deciderCredential(undefined, "http://127.0.0.1:9", cloud))).toBe(`${RELAY_DECIDER}/v1/systemone`);
    expect(endpoint(deciderCredential("dmz_decide_included", undefined, cloud))).toBe(`${RELAY_DECIDER}/v1/systemone`);
  });

  it("is included only when both the relay URL and the token are set", () => {
    expect(deciderCredential(undefined, undefined, {})).toBeNull();
    expect(deciderCredential(undefined, undefined, { DMZ_CLOUD_DECIDER_TOKEN: "dmz_decide_included" })).toBeNull();
    expect(deciderCredential(undefined, undefined, { DMZ_CLOUD_DECIDER_URL: RELAY_DECIDER })).toBeNull();
    expect(deciderCredential(undefined, undefined, { DMZ_CLOUD_DECIDER_URL: RELAY_DECIDER, DMZ_CLOUD_DECIDER_TOKEN: "  " })).toBeNull();
    const slashed = deciderCredential(undefined, undefined, { DMZ_CLOUD_DECIDER_URL: `${RELAY_DECIDER}/`, DMZ_CLOUD_DECIDER_TOKEN: " dmz_decide_included " });
    expect(slashed).toEqual({ token: "dmz_decide_included", api: RELAY_DECIDER, included: true });
  });

  it("uses the relay URL as it is: the final URL is exactly <DMZ_CLOUD_DECIDER_URL>/v1/systemone", () => {
    for (const url of [RELAY_DECIDER, "https://relay.example.test/v1", "https://relay.example.test/a/v1/b"]) {
      const credential = deciderCredential(undefined, undefined, { DMZ_CLOUD_DECIDER_URL: url, DMZ_CLOUD_DECIDER_TOKEN: "dmz_decide_included" });
      expect(credential?.api).toBe(url);
      expect(endpoint(credential)).toBe(`${url}/v1/systemone`);
    }
  });

  it("never takes another service's relay token", () => {
    const { DMZ_CLOUD_DECIDER_URL: _url, DMZ_CLOUD_DECIDER_TOKEN: _token, ...others } = cloud;
    expect(deciderCredential(undefined, undefined, others)).toBeNull();
    expect(boatCredential(undefined, { DMZ_CLOUD_DECIDER_URL: RELAY_DECIDER, DMZ_CLOUD_DECIDER_TOKEN: "dmz_decide_included" })).toBeNull();
  });
});

describe("the trial's AI credit", () => {
  const AI = "https://cloud.example.test/api/cloud/services/ai", TOKEN = `dmz_ai_${"a".repeat(43)}`;
  it("is the relay and this machine's token, only when both are set, HTTPS (loopback for tests) and the Admin's own token shape", () => {
    expect(trialCreditCredential({ DMZ_CLOUD_AI_URL: AI, DMZ_CLOUD_AI_TOKEN: TOKEN })).toEqual({ token: TOKEN, api: AI, included: true });
    expect(trialCreditCredential({ DMZ_CLOUD_AI_URL: `${AI}/`, DMZ_CLOUD_AI_TOKEN: ` ${TOKEN} ` })).toEqual({ token: TOKEN, api: AI, included: true });
    expect(trialCreditCredential({ DMZ_CLOUD_AI_URL: "http://127.0.0.1:9/ai", DMZ_CLOUD_AI_TOKEN: TOKEN })?.api).toBe("http://127.0.0.1:9/ai");
    for (const env of [{}, { DMZ_CLOUD_AI_URL: AI }, { DMZ_CLOUD_AI_TOKEN: TOKEN }, { DMZ_CLOUD_AI_URL: "http://cloud.example.test/ai", DMZ_CLOUD_AI_TOKEN: TOKEN },
      { DMZ_CLOUD_AI_URL: "https://user:pw@cloud.example.test/ai", DMZ_CLOUD_AI_TOKEN: TOKEN }, { DMZ_CLOUD_AI_URL: `${AI}?key=1`, DMZ_CLOUD_AI_TOKEN: TOKEN },
      { DMZ_CLOUD_AI_URL: "not a url", DMZ_CLOUD_AI_TOKEN: TOKEN }, { DMZ_CLOUD_AI_URL: AI, DMZ_CLOUD_AI_TOKEN: "sk-ant-own-key" },
      { DMZ_CLOUD_AI_URL: AI, DMZ_CLOUD_AI_TOKEN: `dmz_ai_${"a".repeat(42)}` }, { ...cloud }]) {
      expect(trialCreditCredential(env), JSON.stringify(env)).toBeNull();
    }
  });
});

describe("holdIncludedServices", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("holds no relay of a Cloud plan, and removes a leftover token so nothing started later inherits it", async () => {
    for (const [name, value] of Object.entries(cloud)) vi.stubEnv(name, value);
    // A fresh module: the hold is process-wide state.
    vi.resetModules();
    const services = await import("./included-services.ts");
    services.holdIncludedServices();
    expect(process.env.DMZ_CLOUD_BOAT_TOKEN).toBeUndefined();
    expect(process.env.DMZ_CLOUD_VOICE_TOKEN).toBeUndefined();
    expect(process.env.DMZ_CLOUD_DECIDER_TOKEN).toBeUndefined();
    expect(services.boatCredential(undefined)).toBeNull();
    expect(services.voiceCredential(undefined)).toBeNull();
    expect(services.deciderCredential(undefined, undefined)).toBeNull();
    expect(services.boatCredential("box_own")).toMatchObject({ token: "box_own", included: false });
  });
});

describe("X research credential", () => {
  const RELAY_X = "https://cloud.example.test/api/cloud/services/x";
  const desktopToken = `dmz_xd_${"a".repeat(43)}`;
  afterEach(() => { applyIncludedXMessage({ type: "dmzbot:included-x", access: null }); });

  it("is a Cloud home's included token, sent only to the relay, and there is no own-key path", () => {
    expect(xCredential({ DMZ_CLOUD_X_URL: `${RELAY_X}/`, DMZ_CLOUD_X_TOKEN: "dmz_x_included" })).toEqual({ token: "dmz_x_included", api: RELAY_X, included: true });
    expect(xCredential({})).toBeNull();
    expect(xCredential({ DMZ_CLOUD_X_URL: RELAY_X })).toBeNull();
  });

  it("takes a signed-in desktop's token from its main process, and drops it when told", () => {
    expect(applyIncludedXMessage({ type: "dmzbot:included-x", access: { url: RELAY_X, token: desktopToken } })).toBe(true);
    expect(xCredential({})).toEqual({ token: desktopToken, api: RELAY_X, included: true });
    expect(applyIncludedXMessage({ type: "dmzbot:included-x", access: null })).toBe(true);
    expect(xCredential({})).toBeNull();
  });

  it("ignores other messages and refuses a malformed one without changing what it holds", () => {
    applyIncludedXMessage({ type: "dmzbot:included-x", access: { url: RELAY_X, token: desktopToken } });
    expect(applyIncludedXMessage({ type: "dmzbot:managed-composio", access: null })).toBe(false);
    for (const access of [{ url: "http://cloud.example.test/api/cloud/services/x", token: desktopToken }, { url: RELAY_X, token: "" }, { url: "not a url", token: desktopToken },
      { url: RELAY_X, token: "x".repeat(300) }, "nope"]) {
      expect(() => applyIncludedXMessage({ type: "dmzbot:included-x", access }), JSON.stringify(access)).toThrow();
    }
    expect(xCredential({})?.token).toBe(desktopToken);
  });

  it("lets a loopback relay through for development and tests only over http", () => {
    applyIncludedXMessage({ type: "dmzbot:included-x", access: { url: "http://127.0.0.1:4300/api/cloud/services/x", token: desktopToken } });
    expect(xCredential({})?.api).toBe("http://127.0.0.1:4300/api/cloud/services/x");
  });
});

describe("X research status for the app's Settings", () => {
  const RELAY_X = "https://cloud.example.test/api/cloud/services/x";
  afterEach(() => { applyIncludedXMessage({ type: "dmzbot:included-x", access: null }); });

  it("is included with a credential, not offered once the Admin said no, and plain not-included otherwise", () => {
    expect(xResearchStatus({})).toEqual({ included: false });
    applyIncludedXMessage({ type: "dmzbot:included-x", access: null, offered: false });
    expect(xResearchStatus({})).toEqual({ included: false, unavailable: true });
    applyIncludedXMessage({ type: "dmzbot:included-x", access: { url: RELAY_X, token: `dmz_xd_${"b".repeat(43)}` } });
    expect(xResearchStatus({})).toEqual({ included: true });
    applyIncludedXMessage({ type: "dmzbot:included-x", access: null });
    expect(xResearchStatus({})).toEqual({ included: false });
    expect(xResearchStatus({ DMZ_CLOUD_X_URL: RELAY_X, DMZ_CLOUD_X_TOKEN: "dmz_x_home" })).toEqual({ included: true });
  });
});

describe("research credential", () => {
  const RELAY_X = "https://cloud.example.test/api/cloud/services/x";
  const plan = { DMZ_CLOUD_X_URL: RELAY_X, DMZ_CLOUD_X_TOKEN: "dmz_x_home" };

  it("is the person's own treg key, sent straight to treg, and it wins over the plan's relay credential", () => {
    expect(researchCredential(" treg_own ", {})).toEqual({ token: "treg_own", api: "https://treg.to", included: false });
    expect(researchCredential("treg_own", plan)).toEqual({ token: "treg_own", api: "https://treg.to", included: false });
  });

  it("is the plan's relay credential without an own key, and nothing with neither", () => {
    expect(researchCredential(undefined, plan)).toEqual({ token: "dmz_x_home", api: RELAY_X, included: true });
    expect(researchCredential("  ", plan)).toEqual({ token: "dmz_x_home", api: RELAY_X, included: true });
    expect(researchCredential(undefined, {})).toBeNull();
  });

  it("sends an own key only to treg over https, or to a loopback stand-in", () => {
    expect(researchCredential("k", { DMZ_TREG_URL: "http://127.0.0.1:4300/" })?.api).toBe("http://127.0.0.1:4300");
    for (const url of ["http://evil.example.test", "ftp://treg.to", "not a url"]) expect(researchCredential("k", { DMZ_TREG_URL: url })?.api, url).toBe("https://treg.to");
  });
});

