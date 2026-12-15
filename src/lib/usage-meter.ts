// Display only: how full an allowance is never grants or limits anything.

export const NEAR_LIMIT_PERCENT = 80;

export type MeterBand = "ok" | "near" | "full";

export function meterBand(percent: number): MeterBand {
  return percent >= 100 ? "full" : percent >= NEAR_LIMIT_PERCENT ? "near" : "ok";
}
