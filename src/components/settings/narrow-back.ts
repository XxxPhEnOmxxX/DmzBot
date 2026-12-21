/** The room the narrow header leaves its centred title, by the label on the back button: the width less what each side
 * holds (the label's own button and the close button, mirrored). SettingsWindow's classes for the title say the same. */
const TITLE_ROOM = { full: 224, short: 160, none: 96 } as const;
/** What a 16 px semibold title takes per character; a little over its average, so a title never lands cut. */
const TITLE_CHAR = 10;

/** The back button's label for a title at this width: the full one when the title fits beside it, else the short one,
 * else null (the chevron alone). */
export function narrowBackLabel({ width, full, short, title }: { width: number; full: string; short: string; title: string }): string | null {
  const need = title.length * TITLE_CHAR;
  if (need <= width - TITLE_ROOM.full) return full;
  return need <= width - TITLE_ROOM.short ? short : null;
}
