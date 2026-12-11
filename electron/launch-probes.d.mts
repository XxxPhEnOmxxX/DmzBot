export interface LaunchWorkCounts {
  children: Array<{ name: string; ms: number }>;
  net: Partial<Record<"updates" | "other", { n: number; ms: number }>>;
}
export function programName(command: unknown, options?: { shell?: boolean }): string;
export function hostKind(target: unknown): "updates" | "other" | null;
export function watchLaunchWork(deps?: {
  childProcess?: Record<string, unknown>;
  sync?: () => void;
  fetchOwners?: Array<{ fetch?: unknown }>;
  now?: () => number;
}): {
  child(command: unknown, ms: number, shell?: boolean): void;
  request(kind: "updates" | "other" | null, ms: number): void;
  counts(): LaunchWorkCounts;
  finish(): LaunchWorkCounts;
};
