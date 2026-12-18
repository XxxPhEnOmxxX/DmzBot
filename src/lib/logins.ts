import type { BitwardenCredentials, BitwardenSecretsCredentials, BitwardenSecretsStatus, BitwardenStatus, LoginBots, LoginSummary, OnePasswordStatus } from "../../shared/logins";
import type { ComputerHelpRef } from "../../shared/wire";
import { api } from "@/state/store";

/** What the person typed into a login form. Kept only until it is sent. */
export interface LoginFieldsInput {
  username: string;
  password: string;
  totp: string;
}

/** The server checks the token reaches 1Password before keeping it, and never sends it back. */
export async function connectOnePassword(token: string): Promise<OnePasswordStatus> {
  return (await api<{ onePassword: OnePasswordStatus }>("/api/logins/1password", { method: "POST", body: JSON.stringify({ token }) })).onePassword;
}

/** The vaults a key reads, by title. The server asks 1Password and keeps nothing. */
export async function checkOnePasswordKey(token: string): Promise<string[]> {
  return (await api<{ vaults: string[] }>("/api/logins/1password/check", { method: "POST", body: JSON.stringify({ token }) })).vaults;
}

export async function refreshOnePassword(): Promise<OnePasswordStatus> {
  return (await api<{ onePassword: OnePasswordStatus }>("/api/logins/1password/refresh", { method: "POST", body: "{}" })).onePassword;
}

export async function disconnectOnePassword(): Promise<OnePasswordStatus> {
  return (await api<{ onePassword: OnePasswordStatus }>("/api/logins/1password", { method: "DELETE" })).onePassword;
}

export async function connectBitwarden(credentials: BitwardenCredentials): Promise<BitwardenStatus> {
  return (await api<{ bitwarden: BitwardenStatus }>("/api/logins/bitwarden", { method: "POST", body: JSON.stringify(credentials) })).bitwarden;
}

export async function refreshBitwarden(): Promise<BitwardenStatus> {
  return (await api<{ bitwarden: BitwardenStatus }>("/api/logins/bitwarden/refresh", { method: "POST", body: "{}" })).bitwarden;
}

export async function disconnectBitwarden(): Promise<BitwardenStatus> {
  return (await api<{ bitwarden: BitwardenStatus }>("/api/logins/bitwarden", { method: "DELETE" })).bitwarden;
}

export async function connectBitwardenSecrets(credentials: BitwardenSecretsCredentials): Promise<BitwardenSecretsStatus> {
  return (await api<{ bitwardenSecrets: BitwardenSecretsStatus }>("/api/logins/bitwarden-secrets", { method: "POST", body: JSON.stringify(credentials) })).bitwardenSecrets;
}

export async function refreshBitwardenSecrets(): Promise<BitwardenSecretsStatus> {
  return (await api<{ bitwardenSecrets: BitwardenSecretsStatus }>("/api/logins/bitwarden-secrets/refresh", { method: "POST", body: "{}" })).bitwardenSecrets;
}

export async function disconnectBitwardenSecrets(): Promise<BitwardenSecretsStatus> {
  return (await api<{ bitwardenSecrets: BitwardenSecretsStatus }>("/api/logins/bitwarden-secrets", { method: "DELETE" })).bitwardenSecrets;
}

export async function addLogin(site: string, fields: LoginFieldsInput, bots: LoginBots, exactHost = false): Promise<LoginSummary> {
  return (await api<{ login: LoginSummary }>("/api/logins", {
    method: "POST",
    body: JSON.stringify({ site, username: fields.username, password: fields.password, ...(fields.totp.trim() ? { totp: fields.totp } : {}), bots, ...(exactHost ? { exactHost } : {}) }),
  })).login;
}

export async function changeLogin(id: string, change: { site?: string; password?: string; totp?: string; removeTotp?: boolean; bots?: LoginBots; exactHost?: boolean }): Promise<LoginSummary> {
  return (await api<{ login: LoginSummary }>(`/api/logins/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify({
      ...(change.site === undefined ? {} : { site: change.site }),
      ...(change.password ? { password: change.password } : {}),
      ...(change.removeTotp ? { totp: null } : change.totp?.trim() ? { totp: change.totp } : {}),
      ...(change.bots ? { bots: change.bots } : {}),
      ...(change.exactHost === undefined ? {} : { exactHost: change.exactHost }),
    }),
  })).login;
}

/** Which bots may use the logins in one 1Password vault. */
export async function grantVault(vaultId: string, bots: LoginBots): Promise<OnePasswordStatus> {
  return (await api<{ onePassword: OnePasswordStatus }>(`/api/logins/1password/vaults/${encodeURIComponent(vaultId)}`, {
    method: "PATCH",
    body: JSON.stringify({ bots }),
  })).onePassword;
}

/** Bots for one 1Password item (`<vault id>:<item id>`) ahead of its vault's; null hands it back to the vault's choice. */
export async function grantOnePasswordItem(item: string, bots: LoginBots | null): Promise<void> {
  const [vaultId = "", itemId = ""] = item.split(":");
  await api(`/api/logins/1password/items/${encodeURIComponent(vaultId)}/${encodeURIComponent(itemId)}`, {
    method: "PATCH",
    body: JSON.stringify({ bots }),
  });
}

export async function deleteLogin(id: string): Promise<void> {
  await api(`/api/logins/${encodeURIComponent(id)}`, { method: "DELETE" });
}

/** One of the person's own, which takes no permission over the company's (a server). */
export async function deleteOwnLogin(id: string): Promise<void> {
  await api(`/api/vault/logins/${encodeURIComponent(id)}`, { method: "DELETE" });
}

type CardRef = Pick<ComputerHelpRef, "botId" | "threadId" | "messageId">;

const cardSavePath = (ref: CardRef) => `/api/bots/${encodeURIComponent(ref.botId)}/sign-in-cards/${encodeURIComponent(ref.messageId)}/save-login`;

/** `own`: a server keeps it for the person alone (true) or for the company (false); absent in local mode. */
export interface CardSaveTarget { site: string; signInHost?: string; own?: boolean }

/** Where a login saved from the card fills: its site, and a sign-in page on another site the browser shows now, which
 * the person may add. */
export async function cardSaveTarget(ref: CardRef): Promise<CardSaveTarget> {
  return await api<CardSaveTarget>(`${cardSavePath(ref)}?threadId=${encodeURIComponent(ref.threadId)}`);
}

export async function saveLoginFromCard(ref: CardRef, fields: LoginFieldsInput, signInHost?: string): Promise<void> {
  await api(cardSavePath(ref), {
    method: "POST",
    body: JSON.stringify({ threadId: ref.threadId, username: fields.username, password: fields.password, ...(fields.totp.trim() ? { totp: fields.totp } : {}), ...(signInHost ? { signInHost } : {}) }),
  });
}
