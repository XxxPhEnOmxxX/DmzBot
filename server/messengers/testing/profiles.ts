import type { MessengerAbilities } from "../driver.ts";

const MB = 1024 * 1024;

/** Three services as unlike as those expected (spec, section 2). What works with these needs no change for a new one. */
export const PROFILES = {
  /** Writes to anyone, in groups that already exist, with no buttons. */
  free: {
    starts: "free", replyWindowMs: null, groups: "existing", groupReads: "all", tellsNewcomers: true, choices: 0, text: { max: 65_536, style: "messenger" },
    media: { in: { image: 16 * MB, document: 100 * MB, audio: 16 * MB, voice: 16 * MB }, out: { image: 16 * MB, document: 100 * MB, audio: 16 * MB, voice: 16 * MB } },
    signals: { read: true, typing: true }, extras: ["reactions", "polls", "contacts", "edits"], needsPublicAddress: false, sameIdOnRetry: true, opensBy: "text-link",
  },
  /** Never writes first, and reads in a group what its role there lets it. */
  replies: {
    starts: "never", replyWindowMs: null, groups: "existing", groupReads: "by-role", tellsNewcomers: true, choices: 10, text: { max: 4_096, style: "markdown" },
    media: { in: { image: 20 * MB, document: 20 * MB, audio: 20 * MB, voice: 20 * MB }, out: { image: 10 * MB, document: 50 * MB, audio: 50 * MB, voice: 50 * MB } },
    signals: { read: false, typing: true }, extras: ["reactions", "polls", "contacts", "edits"], needsPublicAddress: false, sameIdOnRetry: false, opensBy: "start-link",
  },
  /** Writes freely for a day after each message, and only from a template outside it. */
  templates: {
    starts: "template", replyWindowMs: 24 * 60 * 60_000, groups: "none", groupReads: "all", tellsNewcomers: true, choices: 10, choiceChars: 72, text: { max: 4_096, style: "messenger" },
    media: { in: { image: 100 * MB, document: 100 * MB, audio: 100 * MB, voice: 100 * MB }, out: { image: 5 * MB, document: 100 * MB, audio: 16 * MB, voice: 16 * MB } },
    signals: { read: true, typing: true }, extras: ["reactions"], needsPublicAddress: true, sameIdOnRetry: false, opensBy: "text-link", service: "some-service",
  },
} as const satisfies Record<string, MessengerAbilities>;
