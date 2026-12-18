// How much of a burst runs, by where it runs: enforced here, on the server, whatever a card or a bot asks.
export interface BurstLimits {
  /** Burst threads running at once across this server. */
  parallel: number;
  /** Tasks in one burst; a longer list is cut to this. */
  maxTasks: number;
  /** A plan where a higher one runs more at once. */
  smallPlan: boolean;
}

const MAX_TASKS = 200;

/** Open-source installs (desktop, self-hosted) run on their own compute, with no plan. `config.json` `burst.maxParallel` changes it. */
export const OPEN_SOURCE_PARALLEL = 10;

export interface BurstHost {
  /** config.json's `burst.maxParallel`, on an open-source install. */
  maxParallel: number | undefined;
}

export function burstLimits(host: BurstHost): BurstLimits {
  return { parallel: host.maxParallel ?? OPEN_SOURCE_PARALLEL, maxTasks: MAX_TASKS, smallPlan: false };
}
