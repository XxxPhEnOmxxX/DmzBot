// The providers' keys, one file each in the server's vault (credential-declaration.ts CREDENTIAL_VAULT_FOLDER, which no
// box may show). Security: a key is bound to the destination it was saved for and is given to no other, so changing the
// declaration by any path cannot send a saved key somewhere else; nothing here ever logs or returns it in an error.
import { chmodSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import type { ProviderCredentialStatus, ProviderDeclaration } from "../shared/provider-credential.ts";
import { writeFileAtomic } from "./atomic.ts";
import { CREDENTIAL_VAULT_FOLDER } from "./credential-declaration.ts";

/** An instance id as the routes take it: no separator, so the file stays in the vault. */
const INSTANCE_ID = /^[\w.-]{1,200}$/;

/** What of a declaration decides where the key goes and as what. */
export const destinationOf = (declaration: ProviderDeclaration): string =>
  JSON.stringify([declaration.keyEnv, declaration.header, declaration.baseUrl, declaration.internal === true]);

export interface ProviderCredentialStore {
  set(instanceId: string, secret: string, declaration: ProviderDeclaration): void;
  /** Whether there was one. */
  remove(instanceId: string): boolean;
  /** The key, read at each request so a removal holds for the next one; null without one for this destination. */
  current(instanceId: string, declaration: ProviderDeclaration): Promise<string | null>;
  state(instanceId: string, declaration: ProviderDeclaration | undefined): ProviderCredentialStatus["state"];
}

export function createProviderCredentialStore(dataDir: string): ProviderCredentialStore {
  const vault = join(dataDir, CREDENTIAL_VAULT_FOLDER);
  const fileOf = (instanceId: string) => {
    if (!INSTANCE_ID.test(instanceId)) throw new Error("Not an instance id.");
    return join(vault, `${instanceId}.json`);
  };
  const read = (instanceId: string, declaration: ProviderDeclaration): string | null => {
    try {
      const saved = JSON.parse(readFileSync(fileOf(instanceId), "utf8")) as { secret?: unknown; destination?: unknown };
      return typeof saved.secret === "string" && saved.destination === destinationOf(declaration) ? saved.secret : null;
    } catch {
      return null;
    }
  };
  return {
    set(instanceId, secret, declaration) {
      const file = fileOf(instanceId);
      mkdirSync(vault, { recursive: true, mode: 0o700 });
      chmodSync(vault, 0o700);
      writeFileAtomic(file, JSON.stringify({ secret, destination: destinationOf(declaration) }), { mode: 0o600 });
    },
    remove(instanceId) {
      try {
        rmSync(fileOf(instanceId));
        return true;
      } catch (error) {
        if ((error as { code?: string }).code === "ENOENT") return false;
        throw error;
      }
    },
    current: async (instanceId, declaration) => read(instanceId, declaration),
    state: (instanceId, declaration) => (declaration && read(instanceId, declaration) !== null ? "configured" : "missing"),
  };
}
