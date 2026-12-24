import { useEffect, useState, useSyncExternalStore } from "react";
import { loadLocale } from "@/lib/i18n";

export const LANGUAGE_KEY = "dmz-language";

let sessionChoice: string | null | undefined;
const listeners = new Set<() => void>();

function storage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

function storedChoice(): string | null {
  try {
    return storage()?.getItem(LANGUAGE_KEY) ?? null;
  } catch {
    return null;
  }
}

export function languageChoice(): string | null {
  if (sessionChoice !== undefined) return sessionChoice;
  return storedChoice();
}

export function effectiveLanguage(choice: string | null, serverDefault: string | undefined): string {
  return choice ?? serverDefault ?? "";
}

export function localeTag(language: string, system: string | undefined = globalThis.navigator?.language): string | undefined {
  return language || system;
}

export function startupLocaleTag(system: string | undefined = globalThis.navigator?.language): string | undefined {
  return localeTag(effectiveLanguage(languageChoice(), undefined), system);
}

function notify() {
  for (const listener of listeners) listener();
}

function onStorage(event: StorageEvent) {
  if (event.key !== LANGUAGE_KEY && event.key !== null) return;
  if (event.storageArea && event.storageArea !== storage()) return;
  sessionChoice = undefined;
  notify();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1 && typeof window !== "undefined") {
    window.addEventListener("storage", onStorage);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && typeof window !== "undefined") {
      window.removeEventListener("storage", onStorage);
    }
  };
}

export function setLanguageChoice(language: string): void {
  sessionChoice = language;
  try {
    const local = storage();
    local?.setItem(LANGUAGE_KEY, language);
    if (local?.getItem(LANGUAGE_KEY) === language) sessionChoice = undefined;
  } catch {
  }
  notify();
}

/** The account's language decides what a signed-in person sees; this browser's copy only draws it before the server
 * answers. Empty is automatic: no choice here, so the server's language, else the browser's. */
export function followAccountLanguage(language: string): void {
  if (language) {
    if (language !== languageChoice()) setLanguageChoice(language);
    return;
  }
  if (languageChoice() === null) return;
  sessionChoice = undefined;
  try {
    storage()?.removeItem(LANGUAGE_KEY);
  } catch {
    sessionChoice = null;
  }
  notify();
}

export function useLanguageChoice(): string | null {
  return useSyncExternalStore(subscribe, languageChoice, () => null);
}

/** The person's own language, loaded before a page first draws, so they never see another one first. */
export function loadPageLanguage(): Promise<string> {
  return loadLocale(effectiveLanguage(languageChoice(), undefined) || globalThis.navigator?.language);
}

/** Shows `language` (the system's when empty) once its pack has loaded, and draws the caller again then. */
export function usePageLanguage(language: string): void {
  const [, setShown] = useState(0);
  useEffect(() => {
    void loadLocale(language || globalThis.navigator?.language).then(() => {
      setShown((count) => count + 1);
    });
  }, [language]);
}
