import { describe, expect, it } from "vitest";

import type { ConnectionId } from "../../shared/connections.ts";
import type { BotRecord } from "../store.ts";
import { bornConnections, type Born } from "./born-connections.ts";
import type { Connecting } from "./may-connect.ts";

const ADA = "p_ada";
const none = () => [];
const owner: Connecting = { person: ADA, holds: () => false, edits: true, responds: false };
const bot = { createdBy: ADA } as BotRecord;
const born = (more: Partial<Born>) =>
  bornConnections({ asked: ["pages", "browser"], creator: ["pages", "browser", "computer"], who: owner, bot, unattended: false, givesAccess: false, ...more }, none);
const because = (missing: readonly { item: ConnectionId; because: string }[]) => Object.fromEntries(missing.map((one) => [one.item, one.because]));

describe("what a bot that another bot creates is born connected to", () => {
  it("is what was asked, that the creator has and the turn's person may connect", () => {
    expect(born({})).toEqual({ connected: ["pages", "browser"], missing: [] });
  });

  it("takes a built-in skill only from a creator that has it", () => {
    const answer = born({ asked: ["social-posts", "dmzbot-docs"], creator: ["social-posts"] });
    expect(answer.connected).toEqual(["social-posts"]);
    expect(because(answer.missing)).toEqual({ "dmzbot-docs": "creator" });
  });

  it("is nothing when nothing was asked", () => {
    expect(born({ asked: [] })).toEqual({ connected: [], missing: [] });
  });

  it("never goes past what the creator has", () => {
    const answer = born({ creator: ["pages"] });
    expect(answer.connected).toEqual(["pages"]);
    expect(because(answer.missing)).toEqual({ browser: "creator" });
  });

  it("never carries a computer, whoever asks", () => {
    const boss: Connecting = { person: ADA, holds: () => true, edits: true, responds: true };
    const answer = born({ asked: ["computer"], who: boss });
    expect(answer.connected).toEqual([]);
    expect(because(answer.missing)).toEqual({ computer: "computer" });
  });

  it("never goes past what the turn's person may connect", () => {
    const talks: Connecting = { person: "p_caio", holds: () => false, edits: false, responds: false };
    const answer = born({ who: talks });
    expect(answer.connected).toEqual([]);
    expect(because(answer.missing)).toEqual({ pages: "edits", browser: "browser" });
  });

  it("is the minimum in an automation that was not given access, and the rest is missing", () => {
    const answer = born({ unattended: true });
    expect(answer.connected).toEqual([]);
    expect(because(answer.missing)).toEqual({ pages: "automation", browser: "automation" });
  });

  it("follows the same rule in an automation that was given access", () => {
    expect(born({ unattended: true, givesAccess: true })).toEqual({ connected: ["pages", "browser"], missing: [] });
  });
});
