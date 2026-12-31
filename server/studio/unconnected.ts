// Which bot a group is told is missing a connection (2026-12-27-88, P8): one with a request open, in a group the person
// manages, that they see. Security invariant: nothing else is told, so neither a group they do not manage nor a bot they do
// not see is named or counted.
export interface UnconnectedDeps {
  manages(person: string, unitId: string): boolean;
  sees(person: string, botId: string): boolean;
  asks(botId: string): boolean;
}

export type Unconnected = (person: string, botId: string, unitId: string | undefined) => boolean;

export const createUnconnected = ({ manages, sees, asks }: UnconnectedDeps): Unconnected => (person, botId, unitId) =>
  unitId !== undefined && manages(person, unitId) && asks(botId) && sees(person, botId);
