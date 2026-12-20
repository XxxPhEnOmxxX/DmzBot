// Start-up work that waits for the server to listen.

const run = (work: () => void) => { try { work(); } catch (error) { console.warn("launch: deferred start-up work failed", error); } };
const onListening: Array<() => void> = [];
let listeningAt = 0;

export function launchListening(): void {
  if (listeningAt) return;
  listeningAt = Date.now();
  for (const work of onListening.splice(0)) run(work);
}

/** Runs `work` once the server listens, at once if it already does. */
export function whenListening(work: () => void): void {
  if (listeningAt) run(work); else onListening.push(work);
}

/** Start-up work the first page does not need (container runtime checks, the process sampler, update and model-list
 * downloads): it runs at once, and a failing step does not stop the ones after it. */
export function afterLaunchSettles(work: () => void): void {
  run(work);
}
