import type { HeaderReader } from "./registry/contract.ts";
import type { Applied } from "./store.ts";

/** What every mode of source hands over, however it got it. */
export interface ChannelDelivery { header: HeaderReader; body: unknown; /** The names of all of them. */ headers?: readonly string[] }

/** Where a source's connector leaves an event. It is in the file when this returns. */
export interface Intake {
  /** A channel not turned on yet only keeps what the event looks like. */
  take(channel: string, delivery: ChannelDelivery): Applied;
  /** The body came from the channel's system and could not be read. */
  unreadable(channel: string): void;
}
