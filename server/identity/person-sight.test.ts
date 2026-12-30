import { describe, expect, it } from "vitest";
import type { RequestAuth } from "../request-auth.ts";
import { seesPerson } from "./person-sight.ts";

const auth = (...permissions: string[]) => ({ kind: "session", principal: { permissions: new Set(permissions) } }) as unknown as RequestAuth;
const units = new Map([["top", { parentId: null, archived: false }], ["desk", { parentId: "top", archived: false }], ["gone", { parentId: null, archived: true }]]);
const people = new Map([["top", new Map([["boss", "responsible"]])], ["desk", new Map([["lia", "member"], ["gina", "member"]])], ["gone", new Map([["old", "member"], ["gina", "member"]])]]);
const sees = (reader: string, person: string, ...permissions: string[]) => seesPerson({ units, people } as never, auth(...permissions), reader, person);

describe("whom a reader sees on the map", () => {
  it("is everyone for who administers people or the structure", () => {
    expect(sees("nobody", "lia", "people.manage")).toBe(true);
    expect(sees("nobody", "lia", "org.manage")).toBe(false);
  });

  it("is oneself, the people of one's own groups and of the groups one answers for, above included", () => {
    expect(sees("lia", "lia")).toBe(true);
    expect(sees("gina", "lia")).toBe(true);
    expect(sees("boss", "lia")).toBe(true);
    expect(sees("lia", "boss")).toBe(false);
    expect(sees("bo", "lia", "connectors.manage")).toBe(false);
  });

  it("counts no archived group", () => {
    expect(sees("gina", "old")).toBe(false);
  });
});
