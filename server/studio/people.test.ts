// Who the reading shows outside the groups, and to whom (2026-12-27-90, S-Q15).
import { describe, expect, it } from "vitest";

import type { Permission } from "../../shared/identity/permissions.ts";
import type { PersonState } from "../../shared/identity/types.ts";
import { nodeId, STUDIO_ROOT, type StudioPlace } from "../../shared/studio.ts";
import { personKeyOf } from "../person-key.ts";
import type { RequestAuth } from "../request-auth.ts";
import { OTHER_PEOPLE, readPeople } from "./people.ts";

const person = (id: string, state: PersonState = "active") => ({ key: personKeyOf(id), id, name: `Name of ${id}`, email: `${id}@x.test`, state });
const at = (id: string) => nodeId("person", personKeyOf(id));
const read = (people: ReturnType<typeof person>[], { permissions = ["people.manage"], places = [] }: { permissions?: Permission[]; places?: StudioPlace[] } = {}) => {
  let asked = 0;
  const auth = { kind: "session", principal: { permissions: new Set(permissions) } } as unknown as RequestAuth;
  return { ...readPeople({ auth }, { everyone: () => { asked++; return people; } }, places), asked: () => asked };
};

describe("the people no group shows", () => {
  it("come under one node of the company, once each, an invited one by their address", () => {
    const { nodes, places } = read([person("ana"), person("rui", "disabled"), person("new", "invited"), person("lia")], { places: [{ node: at("lia"), parent: "unit:ops", role: "member" }] });
    expect(nodes).toEqual([
      { id: OTHER_PEOPLE, kind: "people", name: "Other people", can: [{ op: "new_person", allowed: true }] },
      { id: at("ana"), kind: "person", name: "Name of ana", can: [] },
      { id: at("rui"), kind: "person", name: "Name of rui", state: "inactive", can: [] },
      { id: at("new"), kind: "person", name: "new@x.test", state: "invited", can: [] },
    ]);
    expect(places).toEqual([{ node: OTHER_PEOPLE, parent: STUDIO_ROOT }, ...["ana", "rui", "new"].map((id) => ({ node: at(id), parent: OTHER_PEOPLE }))]);
  });

  it("are nobody's to read without the permission of the People screen: no node, no count, and the list is not even asked for", () => {
    const { nodes, places, asked } = read([person("ana"), person("new", "invited")], { permissions: ["org.manage", "bots.manage", "connectors.manage", "server.manage"] });
    expect([nodes, places, asked()]).toEqual([[], [], 0]);
  });

  it("have no node when every one of them has a place", () => {
    expect(read([person("ana")], { places: [{ node: at("ana"), parent: "bot:a", role: "resource" }] })).toMatchObject({ nodes: [], places: [] });
  });
});
