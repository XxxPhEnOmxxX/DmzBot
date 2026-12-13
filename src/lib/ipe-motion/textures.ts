export function createTextureCache<T extends { close(): void }>(decode: (url: string) => Promise<T>) {
  type Entry = { users: number; ready: Promise<T>; image?: T };
  const entries = new Map<string, Entry>();
  function start(url: string) {
    const entry: Entry = { users: 0, ready: decode(url).then((image) => {
      if (entry.users) entry.image = image;
      else image.close();
      return image;
    }, (error) => {
      if (entries.get(url) === entry) entries.delete(url);
      throw error;
    }) };
    entries.set(url, entry);
    return entry;
  }
  return {
    size: () => entries.size,
    acquire(url: string) {
      const entry = entries.get(url) ?? start(url);
      entry.users++;
      let released = false;
      return { ready: entry.ready, release() {
        if (released) return;
        released = true;
        if (--entry.users === 0) {
          if (entries.get(url) === entry) entries.delete(url);
          entry.image?.close();
        }
      } };
    },
  };
}

export const textures = createTextureCache(async (url) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error("Avatar texture unavailable");
  return createImageBitmap(await response.blob());
});
