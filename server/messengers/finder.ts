// Who has a phone at the service of a channel. Security invariant: what leaves the core is the question alone, never the
// connection, which could send past the outbox.
import type { MessengerConnection } from "./driver.ts";

export type Finder = NonNullable<MessengerConnection["find"]>;

/** Null: that service does not tell, or the channel is not on. */
export const finderOf = (connectionOf: (channel: string) => MessengerConnection | null) => (channel: string): Finder | null => {
  const connection = connectionOf(channel);
  return connection?.find ? (phone) => connection.find!(phone) : null;
};

/** Whether the service writes to a phone and does not tell who has one. False also while the channel is not on. */
export const byPhoneOf = (connectionOf: (channel: string) => MessengerConnection | null) => (channel: string): boolean => Boolean(connectionOf(channel)?.byPhone);
