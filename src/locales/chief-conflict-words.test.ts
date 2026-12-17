// A person has one Chief of Staff in each department (2026-12-17-14): the refusal says where the other one is,
// bots with no department included.
import { describe, expect, it } from "vitest";

import { userError } from "../../server/user-errors";
import english from "./en.json";
import portuguese from "./pt-br.json";

const KEY = "serverError.owner.chiefConflict";

describe("the second Chief refusal", () => {
  it("says it is in that department, or among the bots with none, in every language", () => {
    expect(english[KEY]).toBe("{name} already has a Chief of Staff in that department (or among the bots without one). Take the crown off one of them first.");
    expect(portuguese[KEY]).toBe("{name} já tem um chefe de gabinete nessa equipe (ou entre os bots sem equipe). Remova a coroa de um deles primeiro.");
    expect(userError(KEY, { name: "Diego" }).error).toBe(english[KEY].replace("{name}", "Diego"));
  });
});
