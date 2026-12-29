/**
 * The engines, by driver kind, whose skill reads the server is proven to see: each has a recording of its own format in
 * drivers/skill-read-formats, played through its driver by engines.test.ts. A bot that had a turn on any other engine
 * keeps every skill, since a read there may have gone unseen. A new engine starts out of the list.
 */
export const PROVEN_ENGINES: ReadonlySet<string> = new Set(["claudeAgent", "codex"]);
