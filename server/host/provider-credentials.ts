// What the server hands the provider declaration and key routes: the vault below its data folder and the real lookup.
import { lookup } from "node:dns/promises";

import { homedir } from "node:os";

import { botBox } from "../bot-box/box.ts";
import { signInFileShown } from "../bot-box/sign-in-masks.ts";
import { ClaudeSetupToken } from "../drivers/claude-setup-token.ts";
import type { AuditEntry } from "../identity/audit.ts";
import { createProviderCredentialStore } from "../provider-credential-store.ts";
import type { ProviderRefusals } from "./provider-refusals.ts";
import type { ProviderCredentialDeps } from "../routes/provider-credentials.ts";

export function createProviderCredentialDeps(input: { dataDir: string; port: number; record(entry: AuditEntry): void; refusals?: ProviderRefusals }): ProviderCredentialDeps {
  const store = createProviderCredentialStore(input.dataDir), { refusals } = input;
  return {
    // A saved key the provider answers 401 to reads "refused" (provider-refusals.ts).
    store: refusals ? { ...store, state: (id, declaration) => (refusals.of(id)?.reason === "key-refused" ? "refused" : store.state(id, declaration)) } : store,
    ...(refusals ? { refusals } : {}),
    sandbox: { boxed: () => botBox.enabled() || botBox.refusing(), loginFile: (driver) => signInFileShown(driver, homedir()) },
    setupToken: new ClaudeSetupToken(),
    port: input.port,
    record: input.record,
    resolve: (host) => lookup(host, { all: true, verbatim: true }),
  };
}
