import type { ConfigStatus } from "@/state/config-status";

/** The page can record: a secure context (HTTPS or localhost) that offers getUserMedia. The same test the call's
 * microphone applies; nothing is recorded here. */
export function browserCanRecord(): boolean {
  if (typeof window === "undefined" || !window.isSecureContext) return false;
  return typeof globalThis.navigator?.mediaDevices?.getUserMedia === "function";
}

/** The server holds a key it transcribes speech with (`hearing`), whatever that key is: members get only this flag. */
export function serverHears(config: ConfigStatus | null | undefined): boolean {
  return config?.hearing === true;
}
