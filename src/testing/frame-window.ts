import { vi } from "vitest";

/** The app's frames load the shell by src, and happy-dom, with iframe loading off, gives such a frame no window. A
 * browser gives one to every frame in the document: this does the same. Call before each test. */
export function stubFrameWindows(): void {
  const views = new WeakMap<HTMLIFrameElement, Window>();
  vi.spyOn(HTMLIFrameElement.prototype, "contentWindow", "get").mockImplementation(function (this: HTMLIFrameElement) {
    if (!this.isConnected) return null;
    if (!views.has(this)) views.set(this, { postMessage: () => {} } as unknown as Window);
    return views.get(this)!;
  });
}

/** The page the host hands this frame's shell when the shell says it is ready. */
export function pageGivenTo(frame: HTMLIFrameElement): string | undefined {
  const view = frame.contentWindow as unknown as { postMessage(message: unknown, target: string): void };
  const original = view.postMessage;
  let page: string | undefined;
  view.postMessage = (message) => { page = (message as { srcdoc?: string }).srcdoc; };
  window.dispatchEvent(new MessageEvent("message", { data: { dmzShell: "ready" }, source: view as unknown as MessageEventSource }));
  view.postMessage = original;
  return page;
}
