// A person's pasted GitHub token in server mode (2026-12-17-21): a file of theirs under people-connections/, which the bot
// box never mounts and backups leave out. Read on each call, so a removed file is a removed sign-in.
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";

import { writeFileAtomic } from "../atomic.ts";
import type { VaultStore } from "../vault-store.ts";

const saved = z.object({ token: z.string().min(1), login: z.string().min(1) });

/** The same shape the vault gives sign-in.ts. `folderOf` accepts only a person's own key. */
export function personTokens(folderOf: (person: string) => string): Pick<VaultStore, "githubToken" | "setGithubToken"> {
  const fileOf = (person: string) => join(folderOf(person), "token.json");
  return {
    githubToken(person) {
      try {
        return saved.parse(JSON.parse(readFileSync(fileOf(person), "utf8")));
      } catch {
        return null;
      }
    },
    setGithubToken(person, value) {
      const file = fileOf(person);
      if (!value) return rmSync(file, { force: true });
      mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
      writeFileAtomic(file, `${JSON.stringify({ token: value.token, login: value.login })}\n`, { mode: 0o600 });
    },
  };
}
