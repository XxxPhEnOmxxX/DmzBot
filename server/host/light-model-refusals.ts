// The light model (ADR 0018) an engine instance refused: kept until whoever manages providers saves the light model again.
// One file beside refused-quick-models.json, so a restart does not send consults to a model the provider turned down.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { writeFileAtomic } from "../atomic.ts";
import { DATA_DIR } from "../config.ts";

function load(file: string): Map<string, string> {
  try {
    const rows = JSON.parse(readFileSync(file, "utf8")) as unknown;
    if (!rows || typeof rows !== "object" || Array.isArray(rows)) return new Map();
    return new Map(Object.entries(rows).filter((row): row is [string, string] => typeof row[1] === "string"));
  } catch {
    return new Map();
  }
}

export class LightModelRefusals {
  private readonly models: Map<string, string>;
  private readonly file: string;

  constructor(file: string) {
    this.file = file;
    this.models = load(file);
  }

  refused(instanceId: string): boolean {
    return this.models.has(instanceId);
  }

  remember(instanceId: string, model: string): void {
    if (this.models.get(instanceId) === model) return;
    this.models.set(instanceId, model);
    this.save();
  }

  clear(instanceId: string): void {
    if (this.models.delete(instanceId)) this.save();
  }

  private save(): void {
    try {
      writeFileAtomic(this.file, JSON.stringify(Object.fromEntries(this.models)), { mode: 0o600 });
    } catch (error) {
      console.warn(`refused light models not saved: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

const shared = new Map<string, LightModelRefusals>();

/** The data folder's one copy, which the instance route and the light route both read. */
export function lightModelRefusals(): LightModelRefusals {
  const file = join(DATA_DIR, "refused-light-models.json");
  let refusals = shared.get(file);
  if (!refusals) shared.set(file, refusals = new LightModelRefusals(file));
  return refusals;
}
