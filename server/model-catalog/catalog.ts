import { OPENAI_COMPATIBLE_NPM, PROVIDER_PRESETS, type ProviderPreset } from "./presets.ts";
import type { CatalogProviders } from "./trim.ts";

export interface ModelCatalog {
  providers: CatalogProviders;
}

export interface CatalogEntry {
  id: string;
  catalogId?: string;
  label: string;
  env: string[];
  /** For a preset it can differ from models.dev's `npm`, so OpenCode's block must set it along with baseURL. */
  npm?: string;
  /** OpenAI-compatible base URL. A preset's pinned URL wins over models.dev's. */
  api?: string;
  /** "Get a key" link; https only. */
  doc?: string;
  modelCount: number;
  recommended?: number;
  preset?: ProviderPreset;
}

function presetNpm(preset: ProviderPreset, provider: CatalogProviders[string] | undefined): string | undefined {
  if (preset.npm) return preset.npm;
  if (!provider?.npm) return undefined;
  return provider.api === undefined || provider.api === preset.api ? provider.npm : OPENAI_COMPATIBLE_NPM;
}

export function catalogEntries(catalog: ModelCatalog, presets: readonly ProviderPreset[] = PROVIDER_PRESETS): CatalogEntry[] {
  const entries: CatalogEntry[] = [];
  const covered = new Set<string>();
  for (const preset of presets) {
    const provider = preset.catalogId ? catalog.providers[preset.catalogId] : undefined;
    if (provider) covered.add(provider.id);
    const entry: CatalogEntry = {
      id: preset.id,
      label: preset.label,
      env: provider?.env ?? (preset.env ? [preset.env] : []),
      api: preset.api,
      modelCount: provider ? Object.keys(provider.models).length : 0,
      preset,
    };
    if (provider) entry.catalogId = provider.id;
    const npm = presetNpm(preset, provider);
    if (npm) entry.npm = npm;
    const doc = preset.doc ?? provider?.doc;
    if (doc) entry.doc = doc;
    if (preset.recommended !== undefined) entry.recommended = preset.recommended;
    entries.push(entry);
  }
  for (const provider of Object.values(catalog.providers)) {
    if (covered.has(provider.id) || presets.some((preset) => preset.id === provider.id)) continue;
    const entry: CatalogEntry = { id: provider.id, catalogId: provider.id, label: provider.name, env: provider.env, modelCount: Object.keys(provider.models).length };
    if (provider.npm) entry.npm = provider.npm;
    if (provider.api) entry.api = provider.api;
    if (provider.doc) entry.doc = provider.doc;
    entries.push(entry);
  }
  return entries.sort((a, b) =>
    (a.recommended ?? Infinity) - (b.recommended ?? Infinity) ||
    a.label.localeCompare(b.label, "en", { sensitivity: "base" }) ||
    a.id.localeCompare(b.id));
}
