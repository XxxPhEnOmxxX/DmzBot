import { companionState, postCompanionMessage, setCompanionE2EHooks } from "./companion.mjs";
import { createCompanionE2E } from "./companion-e2e.mjs";
export { deviceCounts } from "./companion-e2e.mjs";

/** The desktop app's end-to-end connection, wired to its sidecar and its secure credential document. */
export function createDesktopCompanionE2E({ readCredentials, updateCredentials, log, onState }) {
  const e2e = createCompanionE2E({ readCredentials, updateCredentials, companionState, post: postCompanionMessage, log, onState });
  setCompanionE2EHooks({ initialMessage: () => e2e.message(), changed: () => void e2e.reconcile() });
  return e2e;
}
