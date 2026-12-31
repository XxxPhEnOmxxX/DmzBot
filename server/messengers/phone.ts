/** The digits of a number, the same however a service gives it back: Brazil's with or without the 9 before it, Mexico's with or
 * without the 1. Security: a "stop" and a block are of the number, so both sides of every comparison go through here. */
export const numberOf = (phone: string): string => phone.replace(/\D/g, "").replace(/^(55\d\d)9(\d{8})$/, "$1$2").replace(/^521(\d{10})$/, "52$1");
