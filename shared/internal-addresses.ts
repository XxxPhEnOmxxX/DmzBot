// The lists of internal addresses an administrator releases (ADR 0012, 5.5) and what each one takes. One table for the
// server's check and the screen: a new use is a row here.
export const ADDRESS_USES = ["apps", "browser", "data", "mcp", "poll", "provider"] as const;
export type AddressUse = (typeof ADDRESS_USES)[number];

export const ADDRESS_SCHEMES = ["http", "https", "postgres", "mysql"] as const;
export type AddressScheme = (typeof ADDRESS_SCHEMES)[number];

/** The port of an address written without one. */
export const SCHEME_PORTS: Readonly<Record<AddressScheme, number>> = { http: 80, https: 443, postgres: 5432, mysql: 3306 };

export interface UseRule {
  schemes: readonly AddressScheme[];
  /** Whether a database's common port may be released on this list. */
  databasePorts: boolean;
}

export const USE_RULES: Readonly<Record<AddressUse, UseRule>> = {
  apps: { schemes: ["http", "https"], databasePorts: false },
  browser: { schemes: ["http", "https"], databasePorts: false },
  data: { schemes: ADDRESS_SCHEMES, databasePorts: true },
  mcp: { schemes: ["http", "https"], databasePorts: false },
  poll: { schemes: ["http", "https"], databasePorts: false },
  provider: { schemes: ["http", "https"], databasePorts: false },
};
