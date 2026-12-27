/** Drops the accents of Latin letters only, so one spelling matches with and without them; "й" and other scripts stay whole. */
export function foldAccents(text: string): string {
  return text.normalize("NFD").replace(/(\p{Script=Latin})\p{M}+/gu, "$1").normalize("NFC");
}
