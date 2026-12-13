import { describe, expect, it } from "vitest";

import { FIRST_HOUR_LANGUAGES, firstHourWords, roundedTime } from "./first-hour-words.ts";

const LOCALES = ["pt-br"];

describe("the first hour's words", () => {
  it("come in English and every language the app ships", () => {
    expect([...FIRST_HOUR_LANGUAGES].sort()).toEqual(["en", ...LOCALES].sort());
  });

  it("say every line in each language, with the name, the counts and the time in it", () => {
    for (const language of FIRST_HOUR_LANGUAGES) {
      const w = firstHourWords(language);
      const english = language !== "en" ? firstHourWords("en") : null;
      const lines = (words: typeof w) => [words.connect, words.lookLater("Gmail", 1), words.arrivedGreeting("Sam", "DmzBot", ["Coder"]), words.briefOn, words.phoneTitle, words.phoneBody, words.phoneButton, words.firstLookReady, words.firstBriefReady];
      for (const line of lines(w)) {
        expect(line.trim(), language).not.toBe("");
        if (english) expect(lines(english), language).not.toContain(line);
      }
      expect(w.lookLater("Gmail and Google Calendar", 2), language).toContain("Gmail and Google Calendar");
      for (const arrived of [["Coder"], ["Coder", "Writer"]]) {
        const line = w.arrivedGreeting("Sam", "DmzBot", arrived);
        for (const part of ["Sam", "DmzBot", ...arrived]) expect(line, language).toContain(part);
      }
      expect(w.arrivedGreeting(undefined, "DmzBot", ["A", "B", "C", "D"]), language).toContain("4");
      expect(w.arrivedGreeting(undefined, "DmzBot", ["Coder"]), language).not.toContain("undefined");
      expect(w.greeting("Sam", "DmzBot"), language).toContain("Sam");
      expect(w.greeting(undefined, "DmzBot"), language).toContain("DmzBot");
      expect(w.greeting(undefined, "DmzBot"), language).not.toContain("undefined");
      expect(w.briefOn, language).toMatch(/8/);
      const done = w.list([w.sorted(40), w.drafted(6), w.prepped(4)]);
      for (const n of ["40", "6", "4"]) expect(done, language).toContain(n);
      expect(w.recap(done, w.time(110)), language).toContain("2");
      expect(w.overnight(w.list([w.sorted(1)])), language).toContain("1");
      expect(w.briefSorted(40), language).toContain("40");
      expect(w.briefSorted(40), language).not.toBe(w.sorted(40));
      expect(w.routines(3), language).toContain("3");
    }
  });

  it("count in English the way a person does", () => {
    const w = firstHourWords("en");
    expect(w.list([w.sorted(1), w.drafted(1), w.prepped(1)])).toBe("sorted 1 email, drafted 1 reply and prepped 1 meeting");
    expect(w.recap(w.list([w.briefSorted(40), w.drafted(6), w.prepped(4)]), w.time(110))).toBe("So far I've sorted 40 emails for your morning brief, drafted 6 replies and prepped 4 meetings: about 2 hours back.");
    expect(w.overnight(w.list([w.sorted(23), w.drafted(2)]))).toBe("While you slept, I sorted 23 emails and drafted 2 replies.");
    expect([1, 14].map((n) => w.briefSorted(n))).toEqual(["sorted 1 email for your morning brief", "sorted 14 emails for your morning brief"]);
    expect([12, 47, 60, 89, 90, 151].map((minutes) => w.time(minutes))).toEqual(["about 10 minutes", "about 45 minutes", "about an hour", "about an hour", "about 2 hours", "about 3 hours"]);
  });

  it("fall back to English for a language it does not have, and to the parent for a regional one", () => {
    for (const dropped of ["sv", "de", "de-AT", "ru", "zh-tw"]) expect(firstHourWords(dropped).briefOn, dropped).toBe(firstHourWords("en").briefOn);
    expect(firstHourWords("pt").briefOn).toBe(firstHourWords("pt-br").briefOn);
    expect(firstHourWords("pt-PT").briefOn).toBe(firstHourWords("pt-br").briefOn);
  });

  it("round time saved down to what a person would say, never below five minutes", () => {
    expect(roundedTime(1)).toEqual({ unit: "minutes", n: 5 });
    expect(roundedTime(57)).toEqual({ unit: "minutes", n: 55 });
    expect(roundedTime(59)).toEqual({ unit: "hours", n: 1 });
    expect(roundedTime(61)).toEqual({ unit: "hours", n: 1 });
    expect(roundedTime(150)).toEqual({ unit: "hours", n: 3 });
  });
});
