// Security invariant: a background review runs with no one watching, so a rewrite that loses content is refused here
// rather than trusted to the model's instructions.
const MAX_REWRITTEN_SHARE = 0.2;
const MIN_REWRITTEN_LINES = 3;
const MAX_SHRINK_SHARE = 0.15;
const MIN_SHRINK_CHARS = 120;

interface Outline {
  fields: string[];
  sections: Map<string, string[]>;
  lines: string[];
}

function outline(skillMd: string): Outline {
  const frontmatter = /^\s*---\r?\n([\s\S]*?)\r?\n---/.exec(skillMd);
  const fields = [...(frontmatter?.[1] ?? "").matchAll(/^([A-Za-z0-9_-]+):/gm)].map((match) => match[1]!);
  const sections = new Map<string, string[]>([["", []]]);
  const lines: string[] = [];
  let heading = "";
  let fenced = false;
  for (const raw of skillMd.slice(frontmatter?.[0].length ?? 0).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (/^(```|~~~)/.test(line)) fenced = !fenced;
    if (!fenced && /^#{1,6}\s/.test(line)) {
      heading = line;
      if (!sections.has(heading)) sections.set(heading, []);
      continue;
    }
    sections.get(heading)!.push(line);
    lines.push(line);
  }
  return { fields, sections, lines };
}

/** Why `after` would lose content that `before` holds, or null. A rewrite keeps every frontmatter field and section,
 * leaves no section with fewer lines, and may change only a few lines and shorten the text only a little. */
export function skillContentLoss(before: string, after: string): string | null {
  const old = outline(before);
  const next = outline(after);
  const field = old.fields.find((name) => !next.fields.includes(name));
  if (field) return `it drops the frontmatter field "${field}"`;
  for (const [heading, lines] of old.sections) {
    const kept = next.sections.get(heading);
    if (!kept) return `it drops the section "${heading}"`;
    if (kept.length < lines.length) return `it removes lines from ${heading ? `the section "${heading}"` : "the text before the first section"}`;
  }
  const available = new Map<string, number>();
  for (const line of next.lines) available.set(line, (available.get(line) ?? 0) + 1);
  let rewritten = 0;
  for (const line of old.lines) {
    const left = available.get(line) ?? 0;
    if (left) available.set(line, left - 1);
    else rewritten += 1;
  }
  if (rewritten > Math.max(MIN_REWRITTEN_LINES, Math.floor(old.lines.length * MAX_REWRITTEN_SHARE))) {
    return `it rewrites ${rewritten} of ${old.lines.length} lines: change only what was wrong`;
  }
  const size = (lines: string[]) => lines.reduce((total, line) => total + line.length, 0);
  const was = size(old.lines);
  const now = size(next.lines);
  if (was - now > Math.max(MIN_SHRINK_CHARS, Math.floor(was * MAX_SHRINK_SHARE))) return `it cuts the text from ${was} to ${now} characters`;
  return null;
}
