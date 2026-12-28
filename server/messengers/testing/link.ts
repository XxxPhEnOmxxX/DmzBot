import type { MessengerLink } from "../../identity/messengers.ts";

/** A link between a bot and the channel `c`, for tests: a new field of it is given here once. */
export const testLink = (more: Partial<MessengerLink> = {}): MessengerLink => ({
  id: "l", channel: "c", to: { bot: "orders" }, permissions: ["reply-direct"], strangers: true, mandate: null, mandateBy: null, start: null, default: true, idleHours: null, ...more,
});
