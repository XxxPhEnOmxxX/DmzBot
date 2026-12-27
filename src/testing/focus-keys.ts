/** Keys as the focused element gets them. happy-dom moves no focus on Tab, so a trap shows only at its two ends. */
export function pressKey(key: string, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init });
  (document.activeElement ?? document.body).dispatchEvent(event);
  return event;
}

export const tabbable = (within: Element) => [...within.querySelectorAll<HTMLElement>("button:not([disabled]), input:not([disabled]), a[href]")];
