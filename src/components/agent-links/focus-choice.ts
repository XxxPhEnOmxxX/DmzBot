/** Puts the keyboard back on the choice of a small form: the button that was pressed there turns off, which would drop it
 * at the top of the page. A `Select` shows its own button with a mouse and the platform's `select` on touch. */
export const focusChoice = (form: HTMLElement | null): void =>
  form?.querySelector<HTMLElement>('[aria-haspopup="listbox"], select:not([aria-hidden="true"])')?.focus();
