import { useCallback, useEffect, useState, type RefObject } from "react";

import { passwordReasonText, type Refusal, type Result } from "./identity-api";

/** What one form of a screen holds: busy while it waits, the line above its button, and the field to focus on a refusal. */
export function useForm() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = useCallback(async <T,>(run: () => Promise<Result<T>>): Promise<Result<T>> => {
    setBusy(true);
    setError(null);
    const result = await run();
    setBusy(false);
    return result;
  }, []);
  return { busy, error, setError, send };
}

/** Moves focus to a field once the screen has drawn what changed (its error, its enabled state). */
export function useFocusRequest(): (field: RefObject<HTMLInputElement | null>) => void {
  const [target, setTarget] = useState<{ field: RefObject<HTMLInputElement | null> } | null>(null);
  useEffect(() => { target?.field.current?.focus(); }, [target]);
  return useCallback((field) => setTarget({ field }), []);
}

/** The sentence for a refused password: why, when the server says. */
export const refusalText = (refusal: Refusal): string => (refusal.errorKey === "serverError.identity.password" ? passwordReasonText(refusal.reason) : refusal.message);
