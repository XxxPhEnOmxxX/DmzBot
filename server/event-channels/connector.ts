import type { HeaderReader } from "./registry/contract.ts";
import type { Applied } from "./store.ts";

/** What every mode of source hands over, however it got it. */
export interface ChannelDelivery { header: HeaderReader; body: unknown }

/** Where a source's connector leaves an event. It is in the file when this returns. */
export interface Intake {
  take(channel: string, delivery: ChannelDelivery): Applied;
  /** The body came from the channel's system and could not be read. */
  unreadable(channel: string): void;
}
