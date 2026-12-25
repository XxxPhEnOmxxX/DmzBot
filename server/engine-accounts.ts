// Where the engines' own folders live (a Claude account's, a Codex home, Pi's agent folder, OpenCode's probe folder):
// the folders a bot's box mounts. They are apart from DATA_DIR/providers, which holds the server's own records and the
// providers' keys and which no box ever shows (bot-box/brokered-spawn.ts). ensureDirs makes the folder owner-only.
import { join, resolve } from "node:path";

export const ENGINE_ACCOUNTS_FOLDER = "engine-accounts";

export const engineAccountDir = (dataDir: string, ...parts: string[]): string => join(resolve(dataDir), ENGINE_ACCOUNTS_FOLDER, ...parts);
