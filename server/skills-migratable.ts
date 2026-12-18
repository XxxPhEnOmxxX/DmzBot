// A bot's skills as copies that can move to the library or to another bot (skill-share.ts, skills-library-migration.ts).
import type { GitHubSkillOrigin } from "./skill-folder.ts";
import { readManifest, skillContentMatches, skillDirectory, type SkillPackageStamp } from "./skills.ts";

export interface MigratableSkillCopy {
  name: string;
  directory: string | null;
  sha256: string;
  enabled: boolean;
  source: string;
  description: string;
  license?: string;
  compatibility?: string;
  package?: SkillPackageStamp;
  files?: string[];
  filesSha256?: string;
  github?: GitHubSkillOrigin;
  /** From a person's own MCP server: it must not move to a place others read. */
  owner?: string;
  intact: boolean;
}

export function listMigratableSkills(botId: string): MigratableSkillCopy[] {
  return Object.entries(readManifest(botId))
    .map(([name, entry]) => ({
      name,
      directory: skillDirectory(botId, name, entry),
      sha256: entry.sha256,
      enabled: entry.enabled,
      source: entry.source,
      description: entry.description,
      ...(entry.license ? { license: entry.license } : {}),
      ...(entry.compatibility ? { compatibility: entry.compatibility } : {}),
      ...(entry.package ? { package: { ...entry.package } } : {}),
      ...(entry.filesSha256 ? { files: [...entry.files ?? []], filesSha256: entry.filesSha256 } : {}),
      ...(entry.github ? { github: { ...entry.github } } : {}),
      ...(entry.owner ? { owner: entry.owner } : {}),
      intact: skillContentMatches(botId, name, entry),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
