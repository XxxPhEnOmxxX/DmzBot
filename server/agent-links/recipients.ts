// The addresses a link may write to (L6b): one form to compare them in, and what is never one.
// Security invariant: what cannot be read as one plain ASCII address is refused, never guessed at. A written name carries
// no character that could make a mail service read a second address out of it.

/** How many addresses one link may list. */
export const MAX_RECIPIENTS = 10;

export type RecipientRefusal = "format" | "script";
export type Recipient = { address: string } | { refused: RecipientRefusal };

const WRITTEN = /^[^<>@,;:"\\()[\]]*<([^<>]*)>$/u;
const PLAIN = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@[a-z0-9-]+(\.[a-z0-9-]+)+$/i;
// Control characters are what is being refused.
// oxlint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;
// oxlint-disable-next-line no-control-regex
const OUTSIDE_ASCII = /[^\u0000-\u007f]/;

export function sameRecipient(written: unknown): Recipient {
  if (typeof written !== "string" || CONTROL.test(written)) return { refused: "format" };
  const trimmed = written.trim(), inner = WRITTEN.exec(trimmed)?.[1] ?? trimmed;
  const bare = inner.trim().replace(/\.$/, "");
  // Before lowercasing: a letter outside ASCII can lowercase into an ASCII one.
  if (bare.includes("@") && OUTSIDE_ASCII.test(bare)) return { refused: "script" };
  if (!PLAIN.test(bare)) return { refused: "format" };
  const address = bare.toLowerCase();
  return address.slice(address.indexOf("@") + 1).split(".").some((label) => label.startsWith("xn--")) ? { refused: "script" } : { address };
}

export function recipientsOf(written: readonly unknown[]): { addresses: string[] } | { refused: RecipientRefusal | "many" } {
  const addresses = new Set<string>();
  for (const one of written) {
    const read = sameRecipient(one);
    if ("refused" in read) return read;
    addresses.add(read.address);
  }
  return addresses.size > MAX_RECIPIENTS ? { refused: "many" } : { addresses: [...addresses] };
}
