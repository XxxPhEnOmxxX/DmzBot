// G13: only a complete read of the company installation's accounts says which there are: never one that came up short, and
// never a person's own, which the project mode reads with the same function and another configuration.
import { describe, expect, it } from "vitest";

import { inventoryRead } from "./composio-inventory-cache.ts";
import { connectorToolsIdentity, onCompanyAccounts } from "./composio.ts";
import type { AppConfig } from "./config.ts";

const company = { composio: { apiKey: "ak_company_example", userId: "company" } } as unknown as AppConfig;
const person = { composio: { apiKey: "ak_company_example", userId: "person" } } as unknown as AppConfig;

describe("the company's accounts as they are read", () => {
  it("are told of complete reads of the company's installation alone", () => {
    const heard: string[][] = [];
    onCompanyAccounts(() => company, (services) => heard.push(Object.keys(services)));
    inventoryRead(connectorToolsIdentity(company), { services: { slack: {} }, complete: false });
    inventoryRead(connectorToolsIdentity(person), { services: { gmail: {} }, complete: true });
    expect(heard).toEqual([]);
    inventoryRead(connectorToolsIdentity(company), { services: { slack: {} }, complete: true });
    expect(heard).toEqual([["slack"]]);
  });
});
