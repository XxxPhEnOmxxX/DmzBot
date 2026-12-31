// What a person asks of every bot, set by asking and only so (2026-12-27-81): the hours they are not written to and the
// channel they prefer.
import { z } from "zod";

import { singleLineEnabled, type AppConfig } from "../config.ts";
import { createPersonPreferences, quietHoursSchema, QUIET_HOURS_HELP, USUAL_QUIET, type PeoplePreferences, type QuietHours } from "../person-preferences.ts";
import { hostTimeZone } from "../turn-clock.ts";
import { settingsAs } from "./owner-scope.ts";
import type { SettingEntry, WritableSpec } from "./registry.ts";

/** Nothing while the single line is off: no bot would keep to these yet. */
export function preferenceSettings(cfg: AppConfig, dataDir: string, zone: (person: string) => string | undefined, messengers: () => readonly string[] = () => []): PeoplePreferences | undefined {
  return singleLineEnabled(cfg)
    ? createPersonPreferences({ dataDir, zone, hostZone: hostTimeZone, channels: () => ["web", ...new Set(messengers())], warn: line => console.warn(`preferences: ${line}`) }) : undefined;
}

const NOBODY = "These are each person's own: they ask in their own private conversation with a bot.";
const OUTSIDE = "Nothing changed. This conversation read content from outside, so it can't change what the person asks of every bot. They can ask in a new private conversation.";
const hours = ({ from, to }: QuietHours) => `${from} to ${to}`;

export function preferenceEntries(deps: PeoplePreferences, writable: (spec: WritableSpec) => SettingEntry): SettingEntry[] {
  // Security invariant: only who asked in their own conversation is read or written, never whoever a routine or room runs for.
  const asker = () => (settingsAs.getStore()?.asked ? settingsAs.getStore()!.person : null);
  const own = () => { const person = asker(); return person ? deps.read(person) : {}; };
  const save = async (patch: Parameters<PeoplePreferences["save"]>[1]) => { const person = asker(); return person ? deps.save(person, patch) : NOBODY; };
  const shared = { where: "about-you", byAsking: true, widens: () => OUTSIDE } as const;
  return [
    writable({
      ...shared, id: "profile.quietHours", label: "My quiet hours",
      help: "The hours in which no bot asks this person about a pending request; the question waits until they end. Work goes on, and a reminder the person set for a time still comes at that time. In the time zone of their last visit.",
      synonyms: ["quiet", "silence", "do not disturb", "night", "sleep", "hours", "bother", "horario de silencio"],
      value: z.union([z.enum(["off", "usual"]), quietHoursSchema], { error: QUIET_HOURS_HELP }),
      allowed: `{"from":"HH:MM","to":"HH:MM"}, which may pass midnight; "off" for none; "usual" for ${hours(USUAL_QUIET)}`,
      current: () => own().quiet ?? "usual",
      read: () => {
        if (!asker()) return NOBODY;
        const { quiet } = own();
        return quiet === undefined ? `${hours(USUAL_QUIET)} (the usual; not chosen)` : quiet === "off" ? "off" : hours(quiet);
      },
      write: (value: QuietHours | "off" | "usual") => save({ quiet: value === "usual" ? null : value }),
    }),
    writable({
      ...shared, id: "profile.preferredChannel", label: "My preferred channel",
      help: `Where bots write to this person first. The channels there are: ${deps.channels().join(", ")}. Tell them so when they ask for another.`,
      synonyms: ["channel", "messenger", "where to write", "contact me", "canal"],
      value: z.string().trim().max(40), allowed: `one of ${deps.channels().join(", ")}; empty for no preference`,
      current: () => own().channel ?? "",
      read: () => (asker() ? own().channel ?? `not chosen (channels: ${deps.channels().join(", ")})` : NOBODY),
      write: (channel: string) => save({ channel: channel || null }),
    }),
    writable({
      ...shared, id: "profile.introduction", label: "How my bot introduces itself",
      help: "What this person's own bot says of itself in the first message to someone outside: a name or a sentence of theirs, or nothing. It goes as written, on one line.",
      synonyms: ["introduce", "presentation", "signature", "who is writing", "apresentação"],
      value: z.string().trim().max(200), allowed: `one line of up to 200 characters; "none" to say nothing; empty for not chosen`,
      current: () => { const { introduction } = own(); return introduction === undefined ? "" : introduction || "none"; },
      read: () => { if (!asker()) return NOBODY; const { introduction } = own(); return introduction === undefined ? "not chosen" : introduction || "none"; },
      write: (words: string) => save({ introduction: words === "" ? null : words === "none" ? "" : words }),
    }),
  ];
}
