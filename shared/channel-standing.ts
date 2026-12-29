// How a channel is doing, in one short list for the two kinds of the family (2026-12-27-99): the ones people talk
// through and the ones that hand events of other systems. The exact reason goes beside it.

export type ChannelStanding = "on" | "watching" | "connecting" | "needs-someone" | "down" | "off" | "draft";
export interface ChannelStandingView { standing: ChannelStanding; why?: string }

const MESSENGER: ReadonlyMap<string, ChannelStanding> = new Map([
  ["on", "on"], ["connecting", "connecting"], ["pairing", "needs-someone"], ["refused", "needs-someone"], ["down", "down"], ["off", "off"],
]);
const EVENT: ReadonlyMap<string, ChannelStanding> = new Map([["on", "on"], ["watching", "watching"], ["paused", "off"], ["draft", "draft"]]);

/** A state nobody translated asks for someone, so that a new one never passes for healthy. */
const told = (standing: ChannelStanding | undefined, why: string | null | undefined): ChannelStandingView => ({ standing: standing ?? "needs-someone", ...(why ? { why } : {}) });

export const standingOfMessenger = (state: string, why?: string): ChannelStandingView => told(MESSENGER.get(state), why);

/** `pausedReason` null: a person paused it, and it waits for nobody. */
export const standingOfEvent = (state: string, pausedReason: string | null): ChannelStandingView =>
  told(state === "paused" && pausedReason !== null ? "needs-someone" : EVENT.get(state), pausedReason);
