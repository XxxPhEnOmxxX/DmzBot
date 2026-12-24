// What the server hands the provider declaration and key routes: the vault below its data folder and the real lookup.
import { lookup } from "node:dns/promises";

import type { AuditEntry } from "../identity/audit.ts";
import { createProviderCredentialStore } from "../provider-credential-store.ts";
import type { ProviderCredentialDeps } from "../routes/provider-credentials.ts";

export function createProviderCredentialDeps(input: { dataDir: string; port: number; record(entry: AuditEntry): void }): ProviderCredentialDeps {
  return {
    store: createProviderCredentialStore(input.dataDir),
    port: input.port,
    record: input.record,
    resolve: (host) => lookup(host, { all: true, verbatim: true }),
  };
}
