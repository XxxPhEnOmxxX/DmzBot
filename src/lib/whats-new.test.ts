import { beforeEach, describe, expect, it, vi } from "vitest";
import { track } from "@/lib/analytics";
import { WHATS_NEW_NOTICE } from "@/lib/notices";
import { reportWhatsNew, serverSetupHere, togetherSlideDue, whatsNewCarousel } from "./whats-new";

vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));
beforeEach(() => { vi.clearAllMocks(); });

describe("the slides: your own server, the sponsor's, then the notice of the bots together", () => {
  it("keeps that order, and nothing for this page leaves What's new for a page that has a slide", () => {
    expect(whatsNewCarousel({ server: true, modelgo: true, addKey: true, together: true })).toEqual({ slides: ["server", "modelgo", "together"], addKey: true });
    expect(whatsNewCarousel({ server: false, modelgo: false, addKey: false, together: true })).toEqual({ slides: ["together"], addKey: false });
    expect(whatsNewCarousel({ server: false, modelgo: false, addKey: true })).toBe("none");
  });

  it("counts each step with its slide and the campaign; the sponsor's slide also on modelgo_offer, as its corner card is", () => {
    for (const action of ["seen", "next", "get_key", "add_key", "not_now", "close"] as const) reportWhatsNew(action, "modelgo");
    expect(vi.mocked(track).mock.calls[0]).toEqual(["whats_new", { action: "seen", slide: "modelgo", campaign: WHATS_NEW_NOTICE }]);
    expect(vi.mocked(track).mock.calls.filter(([event]) => event === "modelgo_offer")).toEqual(
      ["shown", "get_key", "add_key", "not_now", "close"].map(action => ["modelgo_offer", { action, place: "popup", campaign: WHATS_NEW_NOTICE }]));
  });
});

describe("your own server's slide: where its setup is", () => {
  it("this computer's page of a desktop app that has the setup; never another page, a browser or an app without it", () => {
    try {
      vi.stubGlobal("window", { ogb: { serverInstall: {} } });
      expect(serverSetupHere(true)).toBe(true);
      expect(serverSetupHere(false), "another place's page, or a remote client").toBe(false);
      vi.stubGlobal("window", { ogb: {} });
      expect(serverSetupHere(true), "a desktop app without the setup").toBe(false);
      vi.stubGlobal("window", {});
      expect(serverSetupHere(true)).toBe(false);
    } finally { vi.unstubAllGlobals(); }
  });
});

describe("the notice of the bots together, as What's new's last slide: for whom", () => {
  it("where its corner notice would show, while main calls it due and it was never drawn", () => {
    expect(togetherSlideDue({ here: true, due: true, drawn: false, kept: false })).toBe(true);
    expect(togetherSlideDue({ here: true, due: true, drawn: true, kept: false }), "drawn in the corner before: the corner keeps it").toBe(false);
    expect(togetherSlideDue({ here: true, due: false, drawn: false, kept: false }), "closed, or no My Cloud to bring together").toBe(false);
  });

  it("not eligible: another place's page, a branded build or a browser never gets the slide; while main has not answered it waits; once shown it stays", () => {
    expect(togetherSlideDue({ here: false, due: true, drawn: false, kept: false })).toBe(false);
    expect(togetherSlideDue({ here: true, due: null, drawn: false, kept: false })).toBeNull();
    expect(togetherSlideDue({ here: true, due: false, drawn: true, kept: true }), "kept in the carousel that showed it").toBe(true);
  });
});
