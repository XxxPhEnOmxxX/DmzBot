// The text fields of an entry channel. src/styles.css takes the outline from every field and paints its border on
// keyboard focus, so each one here has a real border. SETTINGS_INPUT has none, and shows focus only inside Settings.
const EDGE = "rounded-lg border px-2 text-ink outline-none placeholder:text-ink-tertiary aria-invalid:border-danger";
const BOX = `w-full border-hairline bg-app text-[13px] disabled:opacity-40 ${EDGE}`;

/** One line. A list to pick from is the app's <Select>, which shows its own focus. */
export const CHANNEL_INPUT = `h-8 leading-5 ${BOX}`;
export const CHANNEL_AREA = `resize-y py-1.5 leading-5 ${BOX}`;
/** A name in the page's header, with no box until it is reached. */
export const CHANNEL_TITLE = `h-8 border-transparent bg-transparent text-[15px] font-semibold hover:bg-ink/[0.04] ${EDGE}`;
