/** What one reading of many bots has already asked the disk, the engines and the people's table, by path, engine or person
 * and never by bot, so none is told another's. Made for one answer and dropped with it: kept longer, it would still show
 * what was since taken away. */
export type Asked = Map<string, unknown>;

export function once<T>(asked: Asked | undefined, key: string, read: () => T): T {
  if (!asked) return read();
  if (!asked.has(key)) asked.set(key, read());
  return asked.get(key) as T;
}
