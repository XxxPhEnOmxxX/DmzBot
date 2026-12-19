let pointerAt = 0, keyAt = 0;
if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("pointerdown", () => { pointerAt = Date.now(); }, true);
  window.addEventListener("keydown", () => { keyAt = Date.now(); }, true);
}
/** Whether the last thing the person did was press a key rather than point. */
export const lastInputWasKeys = () => keyAt > pointerAt;

/** Focus on nothing, on the Settings page's own body or on its header: a key there belongs to this page. A field or menu
 * elsewhere (the Settings search, another layer) keeps its own Escape. */
export const withinPage = (element: Element | null) =>
  !element || element === document.body || Boolean(element.closest("[data-settings-page-body], [data-settings-header], [data-add-panel], [data-devices-page]"));
