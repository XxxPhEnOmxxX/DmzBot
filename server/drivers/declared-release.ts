// The broker refuses each request of a declared internal address that isn't released (ADR 0025); refusing before the
// turn says so in the server's words, not the engine's.
import type { ProviderDeclaration } from "../../shared/provider-credential.ts";
import { savedEntry, targetOf } from "../internal-addresses.ts";
import { userErrorThrown } from "../user-errors.ts";

export function assertProviderReleased(declaration: ProviderDeclaration | undefined): void {
  if (declaration?.internal && !savedEntry("provider", targetOf(new URL(declaration.baseUrl)))) throw userErrorThrown("serverError.addresses.providerNotReleased");
}
