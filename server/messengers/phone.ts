/** The digits of a number, the same however a service gives it back: a Brazilian mobile with or without the 9 before it (in Brazil's
 * numbering plan a mobile is 9 then 6 to 9, and a landline starts 2 to 5, so it is never one with a mobile), Mexico's with or without the 1. Security: a
 * "stop" and a block are of the number, so both sides of every comparison go through here. */
export const numberOf = (phone: string): string => phone.replace(/\D/g, "").replace(/^55([1-9]\d)([6-9]\d{7})$/, (_, area: string, rest: string) => `55${area}9${rest}`).replace(/^521(\d{10})$/, "52$1");
