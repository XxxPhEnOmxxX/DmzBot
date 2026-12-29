import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";

const STATES: Readonly<Record<string, LocaleKey>> = { inactive: "org.personOff", invited: "identity.people.invited" };
const ROLES: Readonly<Record<string, LocaleKey>> = { responsible: "org.role.responsible", member: "org.role.member", resource: "studio.role.resource" };
const said = (words: Readonly<Record<string, LocaleKey>>, code = "") => (Object.hasOwn(words, code) ? t(words[code]!) : null);

/** Under a person's name: how their account is when it is not in use, else what they are in this place. */
export const personNote = (state: string | undefined, role: string | undefined): string | null => said(STATES, state) ?? said(ROLES, role);

export const howManyPeople = (count: number): string => (count === 1 ? t("studio.card.people.one") : t("studio.card.people.count", { count }));
