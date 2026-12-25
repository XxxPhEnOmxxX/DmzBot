// The people a room line tags with @<group name>: the group's own, added to whoever else a tag of that name
// reaches (D6, 2026-12-13-11). Who may see the conversation is checked where the line is delivered (host/team-messages.ts).

type Tagged = Record<string, ReadonlyArray<{ email?: string }>>;

export interface GroupPeopleSource {
  org: { read(): {
    units: ReadonlyMap<string, { name: string; archived: boolean }>;
    people: ReadonlyMap<string, ReadonlyMap<string, unknown>>;
  } };
  people: { everyone(): ReadonlyArray<{ id: string; email: string; state: string }> };
}

export function withGroupPeople(others: Tagged, { org, people }: GroupPeopleSource): Tagged {
  const { units, people: inside } = org.read();
  const emails = new Map(people.everyone().filter((one) => one.state === "active").map((one) => [one.id, one.email]));
  const tagged: Tagged = { ...others };
  for (const [id, unit] of units) {
    const added = unit.archived ? [] : [...(inside.get(id)?.keys() ?? [])].flatMap((person) => (emails.has(person) ? [{ email: emails.get(person)! }] : []));
    if (added.length) tagged[unit.name] = [...(tagged[unit.name] ?? []), ...added];
  }
  return tagged;
}
