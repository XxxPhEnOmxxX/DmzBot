// The address a bot suggests for a released-addresses card (2026-12-23-06). Security invariant: it is kept here and never
// on the conversation's row, so no room, export, notification or other bot reads it; only the screen's route, which takes
// agents.network, hands it back, and only to the person it was suggested to. Kept in memory: after a restart the card's
// field is empty.
const MAX_SUGGESTIONS = 200;
const suggestions = new Map<string, { person: string; address: string }>();

export function suggestAddress(messageId: string, person: string, address: string): void {
  suggestions.set(messageId, { person, address });
  if (suggestions.size > MAX_SUGGESTIONS) suggestions.delete(suggestions.keys().next().value!);
}

export function suggestedAddresses(person: string): Record<string, string> {
  return Object.fromEntries([...suggestions].filter(([, one]) => one.person === person).map(([id, one]) => [id, one.address]));
}
