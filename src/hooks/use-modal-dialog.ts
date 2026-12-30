import { useEffect, useRef, type RefObject } from "react";
import { addPhoneWindow } from "@/lib/phone-layers";

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]';

/** Whether a menu or list that this control opened is showing: then Escape is the control's, to close it. */
function opensPopupNow(target: EventTarget | null): boolean {
  const closest = (target as Partial<Element> | null)?.closest;
  return typeof closest === "function" && Boolean(closest.call(target, '[aria-haspopup][aria-expanded="true"], [role="combobox"][aria-expanded="true"]'));
}

function insideNestedDialog(target: EventTarget | null, dialog: HTMLElement): boolean {
  const closest = (target as Partial<Element> | null)?.closest;
  if (typeof closest !== "function") return false;
  const owner = closest.call(target, '[role="dialog"], [role="alertdialog"], dialog[open]');
  return owner !== null && owner !== dialog;
}

/** The dialog element needs `tabIndex={-1}` so it can take focus when it has no field to start in. */
export function useModalDialog(dialogRef: RefObject<HTMLElement | null>, onClose: () => void) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog.contains(document.activeElement)) dialog.focus();
    const focusable = () => Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE))
      .filter((element) => element.getAttribute("tabindex") !== "-1" && !element.closest("[hidden], [inert]"));
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key === "Escape") {
        if (opensPopupNow(event.target) || insideNestedDialog(event.target, dialog)) return;
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const controls = focusable();
      if (!controls.length) return event.preventDefault();
      const first = controls[0]!;
      const last = controls[controls.length - 1]!;
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement) || document.activeElement === dialog)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    dialog.addEventListener("keydown", onKey);
    const closed = addPhoneWindow(() => onCloseRef.current());
    return () => {
      closed();
      dialog.removeEventListener("keydown", onKey);
      previousFocus?.focus();
    };
  }, [dialogRef]);
}

/** For a dialog whose content can drop or disable the focused control: focus would fall to the page, out of the
 * reach of the trap and of Escape. */
export function useKeepFocusInside(dialogRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const active = document.activeElement;
    if (!active || active === document.body || (dialogRef.current?.contains(active) && active.matches(":disabled"))) dialogRef.current?.focus();
  });
}
