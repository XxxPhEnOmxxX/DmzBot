import { describe, expect, it } from "vitest";

import type { ConnectionState } from "../server/messengers/driver.ts";
import { standingOfEvent, standingOfMessenger, type ChannelStanding } from "./channel-standing.ts";
import type { ChannelPause, ChannelViewState } from "./event-channel-view.ts";

describe("how a channel is doing, in the words both kinds share", () => {
  it("says each state of a channel people talk through", () => {
    const every: Record<ConnectionState["is"], ChannelStanding> = {
      on: "on", connecting: "connecting", pairing: "needs-someone", refused: "needs-someone", down: "down", off: "off",
    };
    for (const [state, standing] of Object.entries(every)) expect(standingOfMessenger(state), state).toEqual({ standing });
    expect(standingOfMessenger("refused", "banned"), "the exact reason stays beside it").toEqual({ standing: "needs-someone", why: "banned" });
  });

  it("says each state of an event channel", () => {
    const every: Record<ChannelViewState, ChannelStanding> = { on: "on", watching: "watching", draft: "draft", paused: "off" };
    for (const [state, standing] of Object.entries(every)) expect(standingOfEvent(state, null), state).toEqual({ standing });
  });

  it("tells an event channel somebody paused from one that stopped for a reason", () => {
    const reasons: Record<ChannelPause, true> = { "no-author": true, "author-inactive": true, "author-lacks-permission": true, "author-lacks-access": true, "key-lost": true, "poll-failing": true, "not-ready": true };
    for (const why of [...Object.keys(reasons), "a-later-reason"]) expect(standingOfEvent("paused", why), why).toEqual({ standing: "needs-someone", why });
    expect(standingOfEvent("on", "key-lost"), "a reason left from before does not stop one that is on").toEqual({ standing: "on", why: "key-lost" });
  });

  it("never takes a state it does not know for a healthy one", () => {
    for (const state of ["", "ON", "throttled", "constructor", "watching-closely"]) {
      expect(standingOfMessenger(state), state).toEqual({ standing: "needs-someone" });
      expect(standingOfEvent(state, null), state).toEqual({ standing: "needs-someone" });
    }
    expect(standingOfMessenger("watching"), "a state of the other kind").toEqual({ standing: "needs-someone" });
    expect(standingOfEvent("connecting", null), "a state of the other kind").toEqual({ standing: "needs-someone" });
  });
});
