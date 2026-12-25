/** How a provider with a key and an address is declared on an instance (InstanceConfig.config.declaration, ADR 0024 §1). */
export interface ProviderDeclaration {
  /** The environment name the engine reads its key from. */
  keyEnv: string;
  /** The header the key goes in, lower case: `authorization` is sent as `Bearer <key>`, any other carries the key as is. */
  header: string;
  /** The environment name of the base URL; absent when the engine reads the address from a file DmzBot writes. */
  baseUrlEnv?: string;
  baseUrl: string;
  /** An address inside the company that only the broker reaches. */
  internal?: boolean;
  /** The models the provider serves, for an engine that does not list them itself. No part of where the key goes. */
  models?: string[];
}

/** All that is ever said of a saved credential: it is never read back. */
export interface ProviderCredentialStatus {
  state: "missing" | "configured" | "refused" | "expired";
  expiresAt?: number;
}
