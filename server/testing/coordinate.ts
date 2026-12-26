type Api = (method: string, path: string, body?: unknown) => Promise<unknown>;

/** Puts the bots in one new group and names `leadId` its coordinator, which is who hears of the others' failures. */
export async function coordinate(api: Api, leadId: string, botIds: string[]): Promise<string> {
  const unit = (await api("POST", "/api/org/units", { name: "Ops team" }) as { unit: { id: string } }).unit.id;
  const me = (await api("GET", "/api/identity/me") as { person: { id: string } }).person.id;
  await api("PUT", `/api/org/units/${unit}/people/${me}`, { role: "responsible" });
  for (const id of new Set([leadId, ...botIds])) await api("PUT", `/api/bots/${id}/unit`, { unitId: unit });
  await api("PUT", `/api/org/units/${unit}/coordinator`, { botId: leadId });
  return unit;
}
