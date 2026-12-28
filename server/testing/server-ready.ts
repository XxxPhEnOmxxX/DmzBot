/** How long a test waits for a server it started to answer. A start that fails is seen at once, by its exit; this is only
 * for a busy machine, where a cold start took 19 s (2026-12-28-01). */
export const SERVER_READY_MS = 90_000;
