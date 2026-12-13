// Helpers for the identity screens' DOM tests: a scripted fetch, typing into a field and clicking by text.
import { flushSync } from "react-dom";
import { vi } from "vitest";

export interface Scripted {
  match: string | RegExp;
  method?: string;
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
}
export interface Sent { method: string; path: string; body: unknown }

/** Stubs `fetch` with the first scripted answer that fits each call, and records what was sent. */
export function scriptFetch(script: Scripted[]): { sent: Sent[] } {
  const sent: Sent[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    sent.push({ method, path: String(input), body });
    const hit = script.find((entry) => (entry.method ?? method) === method && (typeof entry.match === "string" ? entry.match === String(input) : entry.match.test(String(input))));
    const status = hit ? (hit.status ?? 200) : 404;
    return new Response(JSON.stringify(hit?.body ?? {}), { status, headers: { "content-type": "application/json", ...hit?.headers } });
  }));
  return { sent };
}

export const settle = async () => { for (let i = 0; i < 6; i += 1) await new Promise((resolve) => setTimeout(resolve, 0)); };

export function typeInto(input: HTMLInputElement, value: string): void {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  flushSync(() => { set.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });
}

export const byLabel = (host: ParentNode, label: string): HTMLInputElement => {
  const found = [...host.querySelectorAll("label")].find((element) => element.textContent === label);
  if (!found) throw new Error(`No label ${label}`);
  return host.querySelector<HTMLInputElement>(`#${CSS.escape((found as HTMLLabelElement).htmlFor)}`)!;
};

export const buttonText = (host: ParentNode, text: string): HTMLButtonElement | null =>
  [...host.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.trim() === text) ?? null;

export function pasteInto(input: HTMLInputElement, text: string): void {
  const event = new Event("paste", { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown };
  event.clipboardData = { getData: () => text };
  flushSync(() => input.dispatchEvent(event));
}
