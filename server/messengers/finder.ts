// Who has a phone at the service of a channel. Security invariant: what leaves the core is the question alone, never the
// connection, which could send past the outbox.
import type { MessengerConnection } from "./driver.ts";

export type Finder = NonNullable<MessengerConnection["find"]>;

/** Null: that service does not tell, or the channel is not on. */
export const finderOf = (connectionOf: (channel: string) => MessengerConnection | null) => (channel: string): Finder | null => {
  const connection = connectionOf(channel);
  return connection?.find ? (phone) => connection.find!(phone) : null;
};
