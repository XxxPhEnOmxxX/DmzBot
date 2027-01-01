// What a bot writes to a group never carries an address of this server (spec 2026-12-27-96, section 6): people from
// outside read it.

const escaped = (text: string) => text.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");

/** `text` with every address of the server at `publicUrl` as `shown`, written with or without its scheme. */
export function withoutOwnAddress(text: string, publicUrl: string | null, shown: string): string {
  if (!publicUrl) return text;
  const own = escaped(new URL(publicUrl).hostname);
  const address = new RegExp(`(?<![\\w@./-])(?:https?://)?${own}(?::\\d+)?(?![\\w-]|\\.\\w)(?:[/?#][^\\s<>()\\[\\]"']*)?`, "gi");
  // The punctuation that ends the sentence is not of the address.
  return text.replace(address, (found) => `${shown}${/[.,;:!?]+$/.exec(found)?.[0] ?? ""}`);
}
