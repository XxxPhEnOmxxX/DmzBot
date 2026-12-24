import { readFileSync } from "node:fs";
import { configSchema, type CaseDef, type QualityConfig } from "./types.ts";

export function loadQualityConfig(path = new URL("./config.json", import.meta.url)): QualityConfig {
  return configSchema.parse(JSON.parse(readFileSync(path, "utf8")));
}

export const DEFAULT_MODEL = "claude-sonnet-5-5";

export const modelAllowed = (model: string, config: QualityConfig): boolean => Object.hasOwn(config.pricePerMTok, model);

export function caseUsd(item: CaseDef, config: QualityConfig, model = DEFAULT_MODEL): number {
  const { turnTokens: tokens } = config;
  const price = config.pricePerMTok[model];
  if (!price) throw new Error(`modelo sem preço: ${model}`);
  const turn = (tokens.written * price.written + tokens.read * price.read + tokens.output * price.output) / 1_000_000;
  return item.expectedTurns * turn + (item.judged ? config.judgeUsd : 0);
}

/** An estimate made before any call; the ceiling is checked against what was actually booked. */
export function forecast(cases: readonly CaseDef[], repeat: number, config: QualityConfig, model = DEFAULT_MODEL): { cases: number; turns: number; usd: number } {
  return {
    cases: cases.length * repeat,
    turns: repeat * cases.reduce((sum, item) => sum + item.expectedTurns, 0),
    usd: repeat * cases.reduce((sum, item) => sum + caseUsd(item, config, model), 0),
  };
}
