import { memo, type CSSProperties } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { roomAround, touches } from "@/lib/studio/areas";
import { enlargement, type Detail } from "@/lib/studio/detail";
import { around, type Box, type StudioLayout } from "@/lib/studio/layout";
import { workIn, type DrawnLink, type DrawnWork, type Handed } from "@/lib/studio/lines";
import { placeNotes, type Curve } from "@/lib/studio/notes";
import type { StudioTree } from "@/lib/studio/tree";
import type { LocaleKey } from "@/locales";
import type { StudioLink } from "../../../shared/studio";
import { nodeName } from "./families";

/** A word and a stroke for each state, so that none is told by its colour alone. The dashes are in pixels of the screen, at the furthest of each level. */
const STATES: Readonly<Record<string, { word: LocaleKey; dash?: string; tone: string }>> = {
  active: { word: "studio.link.active", tone: "text-accent-text" },
  paused: { word: "studio.link.paused", dash: "7 6", tone: "text-warning" },
  pending: { word: "studio.link.pending", dash: "2 6", tone: "text-ink-secondary" },
  expired: { word: "studio.link.expired", dash: "1 9", tone: "text-ink-tertiary" },
  mixed: { word: "studio.link.mixed", dash: "12 5 2 5", tone: "text-accent-text" },
};
const OTHER = { word: "studio.link.other", dash: "4 8", tone: "text-ink-tertiary" } as const;
const looksOf = (state: string) => (Object.hasOwn(STATES, state) ? STATES[state]! : OTHER);
export const linkWord = (state: string): string => t(looksOf(state).word);

/** The work under way is a row of beads, never a dash, so that it is not taken for a permission. `link-flow` moves by 20:
 * the gap of what moves divides it. */
const WORK = {
  running: { word: "studio.work.running", gap: 10, bead: 5, tone: "text-accent-text" },
  queued: { word: "studio.work.queued", gap: 16, bead: 4, tone: "text-ink-secondary" },
} as const;
const workLooks = (queued: boolean) => WORK[queued ? "queued" : "running"];

/** One link in a sentence, by the names of its ends. */
export function linkSentence(tree: StudioTree, { from, to, state }: StudioLink): string {
  const name = (id: string) => nodeName(tree, tree.nodes.get(tree.places.get(id)![0]!)!);
  return t("studio.link.sentence", { from: name(from), to: name(to), state: linkWord(state) });
}

/** Between two nodes of one side the line goes round by the outside; between the two sides, past the company. It leaves
 * and arrives `off` the middle of the edge, in heights of the node: there are the lines of the tree and the button of
 * the branch. */
function curveOf(tree: StudioTree, { from, to }: Pick<DrawnLink, "from" | "to">, boxes: ReadonlyMap<string, Box>, off: number) {
  const a = boxes.get(from)!, b = boxes.get(to)!;
  const left = (key: string) => tree.nodes.get(key)!.side === "left", same = left(from) === left(to) || from === tree.root || to === tree.root;
  const outer = same ? left(from) || left(to) ? -1 : 1 : 0;
  const out1 = outer || (left(from) ? 1 : -1), out2 = outer || (left(to) ? 1 : -1);
  const edge = (box: Box, out: number) => (out > 0 ? box.x + box.width : box.x), x1 = edge(a, out1), x2 = edge(b, out2);
  const down = b.y >= a.y ? 1 : -1, y1 = a.y + a.height * (0.5 + off * down), y2 = b.y + b.height * (0.5 - off * down);
  const furthest = (outer > 0 ? Math.max(x1, x2) : Math.min(x1, x2)) + (28 + Math.abs(y2 - y1) * 0.12) * outer, across = Math.max(60, Math.abs(x2 - x1) * 0.4);
  const line: Curve = { x1, y1, x2, y2, c1: outer ? furthest : x1 + across * out1, c2: outer ? furthest : x2 + across * out2 };
  const xs = [line.x1, line.x2, line.c1, line.c2], x = Math.min(...xs), y = Math.min(y1, y2);
  return { line, out1, out2, bounds: around([a, b, { x, y, width: Math.max(...xs) - x, height: Math.abs(y2 - y1) }]) };
}

/** What the note of a line says: how many it stands for, and in what state it is where the legend does not tell. */
function noteOf({ count, inUse, state }: DrawnLink, worded: boolean, working: boolean): string[] {
  return [...(count > 1 ? [String(count)] : []), ...(inUse ? [t(working ? WORK.running.word : "studio.link.inUse")] : worded && state !== "active" ? [linkWord(state)] : [])];
}

const LINK_OFF = 0.22, WORK_OFF = 0.34;

/** The lines under the nodes: from each one to its branch, the permissions between them and the work under way. `lit` is what does not
 * fade, everything when null, and `way` the way from the company to the node in focus. The links are read out by StudioLinks, the work by its list.
 * Widths and dashes are written larger the further the level is: the map is scaled by CSS, which `vector-effect` misses. */
export const StudioLines = memo(function StudioLines({ tree, layout, seen, detail, links, work, over, focus, lit, way }: {
  tree: StudioTree;
  layout: StudioLayout;
  seen: Box;
  detail: Detail;
  links: readonly DrawnLink[];
  work: readonly DrawnWork[];
  /** The links that stand for work running between the same two nodes: they say so. */
  over: ReadonlySet<DrawnLink>;
  /** The id of the node in focus. */
  focus: string | null;
  lit: ReadonlySet<string> | null;
  way: ReadonlySet<string>;
}) {
  const { boxes, edges } = layout, larger = enlargement(detail);
  const branches = { lit: [] as string[], plain: [] as string[], faded: [] as string[] };
  for (const { from, to } of edges) {
    const a = boxes.get(from)!, b = boxes.get(to)!, end = tree.nodes.get(to)!, left = end.side === "left";
    if (!touches(around([a, b]), seen)) continue;
    const room = end.kind === "unit" ? roomAround(end, b) : 0;
    const x1 = left ? a.x : a.x + a.width, y1 = a.y + a.height / 2, x2 = left ? b.x + b.width + room : b.x - room, y2 = b.y + b.height / 2, middle = (x1 + x2) / 2;
    branches[way.has(to) ? "lit" : lit && !lit.has(to) ? "faded" : "plain"].push(`M${x1} ${y1}C${middle} ${y1} ${middle} ${y2} ${x2} ${y2}`);
  }
  const drawn = links.map((link) => ({ link, key: `${link.from}\n${link.to}`, faded: focus !== null && !link.inUse && !isOf(link, tree, focus), ...curveOf(tree, link, boxes, LINK_OFF) })).filter(({ bounds }) => touches(bounds, seen));
  const going = work.map((one) => ({ one, key: `${one.from}\n${one.to}`, faded: focus !== null && !isWorkOf(one, tree, focus), ...curveOf(tree, one, boxes, WORK_OFF) })).filter(({ bounds }) => touches(bounds, seen));
  const noted = [
    ...drawn.map(({ link, key, faded, line }) => ({ key, faded, line, says: noteOf(link, focus !== null && !faded, over.has(link)), of: "link", title: link.links.map((one) => linkSentence(tree, one)).join("\n") })),
    ...going.map(({ one, key, faded, line }) => ({ key: `work\n${key}`, faded, line, says: [...(one.count > 1 ? [String(one.count)] : []), ...(one.queued ? [t(WORK.queued.word)] : [])], of: "work", title: undefined })),
  ].filter(({ says }) => says.length > 0);
  // Wide enough for the words, by eye: the text is not measured.
  const at = placeNotes(noted.map(({ line, says }) => ({ line, width: (22 + says.join(" ").length * 7.5) * larger, height: 24 * larger })), [...boxes.values()]);
  const head = 7 * larger, arrow = (x: number, y: number, out: number) => `M${x + head * out} ${y - head * 0.6}L${x} ${y}L${x + head * out} ${y + head * 0.6}`;
  const curve = ({ x1, y1, c1, c2, x2, y2 }: Curve) => `M${x1} ${y1}C${c1} ${y1} ${c2} ${y2} ${x2} ${y2}`;
  const heads = ({ x1, y1, x2, y2 }: Curve, out1: number, out2: number, both: boolean) => arrow(x2, y2, out2) + (both ? arrow(x1, y1, out1) : "");
  const dashes = (pattern: string | undefined) => pattern?.split(" ").map((dash) => Number(dash) * larger).join(" ");
  return <>
    <svg aria-hidden className="pointer-events-none absolute size-px overflow-visible" style={{ left: 0, top: 0 }} fill="none">
      <path d={branches.faded.join("")} className="stroke-hairline opacity-40" strokeWidth={1.5 * larger} />
      <path d={branches.plain.join("")} className="stroke-hairline" strokeWidth={1.5 * larger} />
      <path d={branches.lit.join("")} className="stroke-accent-text" strokeWidth={2 * larger} />
      {drawn.map(({ link, key, faded, line, out1, out2 }) => {
        const { dash, tone } = looksOf(link.state);
        return <g key={key} className={cn(tone, faded && "opacity-25")}>
          <path data-studio-link={link.state} d={curve(line)} stroke="currentColor" strokeWidth={(link.inUse ? 3 : 2) * larger} strokeDasharray={dashes(link.inUse ? "12 8" : dash)}
            className={link.inUse ? "animate-link-flow motion-reduce:animate-none" : undefined} style={link.inUse ? { "--link-flow-scale": larger } as CSSProperties : undefined} />
          <path d={heads(line, out1, out2, link.both)} stroke="currentColor" strokeWidth={2 * larger} strokeLinecap="round" />
        </g>;
      })}
      {going.map(({ one: { queued, both }, key, faded, line, out1, out2 }) => {
        const { gap, bead, tone } = workLooks(queued);
        return <g key={key} className={cn(tone, faded && "opacity-25")}>
          <path data-studio-work={queued ? "queued" : "running"} d={curve(line)} stroke="currentColor" strokeWidth={bead * larger} strokeLinecap="round" strokeDasharray={dashes(`0 ${gap}`)}
            className={queued ? undefined : "animate-link-flow motion-reduce:animate-none"} style={queued ? undefined : { "--link-flow-scale": larger } as CSSProperties} />
          <path d={heads(line, out1, out2, both)} stroke="currentColor" strokeWidth={2 * larger} strokeLinecap="round" />
        </g>;
      })}
    </svg>
    {noted.map(({ key, faded, says, of, title }, index) => at[index] && <div key={key} aria-hidden {...{ [`data-studio-${of}-note`]: true }} title={title}
      className={cn("absolute flex items-center gap-1.5 whitespace-nowrap rounded-full border border-hairline bg-control px-2 text-[12px] leading-5 tabular-nums text-ink", faded && "opacity-40")}
      style={{ left: at[index].x, top: at[index].y, transform: `scale(${larger}) translate(-50%, -50%)`, transformOrigin: "0 0" }}>
      {says.map((word) => <span key={word}>{word}</span>)}
    </div>)}
  </>;
});

/** Whether a link is of the node in focus: its own, or one drawn from it for what it holds. */
export const isOf = ({ from, to, links }: DrawnLink, tree: StudioTree, focus: string): boolean =>
  tree.nodes.get(from)!.id === focus || tree.nodes.get(to)!.id === focus || links.some((link) => link.from === focus || link.to === focus);

/** Whether some of the work is of the node in focus, or drawn from it for what it holds. */
export const isWorkOf = ({ from, to, ends }: DrawnWork, tree: StudioTree, focus: string): boolean =>
  tree.nodes.get(from)!.id === focus || tree.nodes.get(to)!.id === focus || ends.some((ids) => ids.includes(focus));

/** The links that are drawn, for who does not see the lines. */
export function StudioLinks({ tree, links }: { tree: StudioTree; links: readonly DrawnLink[] }) {
  if (!links.length) return null;
  return <ul data-studio-links aria-label={t("studio.look.links")} className="sr-only">
    {links.flatMap((line) => line.links).map((link) => <li key={link.id}>{linkSentence(tree, link)}</li>)}
  </ul>;
}

/** What each stroke says, for the states there are; with more than one, a line may stand for several. */
export function LinkLegend({ links }: { links: readonly StudioLink[] }) {
  const states = [...new Set(links.map(({ state }) => state))].filter((state) => state !== "ended").sort((a, b) => Object.keys(STATES).indexOf(a) - Object.keys(STATES).indexOf(b));
  if (states.length > 1) states.push("mixed");
  return <ul data-studio-legend className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] leading-4 text-ink-secondary">
    {states.map((state) => <li key={state} className="flex items-center gap-1.5">
      <svg aria-hidden width="28" height="8" className={looksOf(state).tone}><path d="M0 4h28" stroke="currentColor" strokeWidth="2" strokeDasharray={looksOf(state).dash} /></svg>
      {linkWord(state)}
    </li>)}
  </ul>;
}

/** What the beads say, for the work there is on the tree. */
export function WorkLegend({ tree, work }: { tree: StudioTree; work: readonly Handed[] }) {
  const there = workIn(tree, work), states = [false, true].filter((queued) => there.some((one) => (one.queued === true) === queued));
  if (!states.length) return null;
  return <ul data-studio-legend className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] leading-4 text-ink-secondary">
    {states.map(workLooks).map(({ word, gap, bead, tone }) => <li key={word} className="flex items-center gap-1.5">
      <svg aria-hidden width="38" height="8" className={tone}><path d="M3 4h32.5" stroke="currentColor" strokeWidth={bead} strokeLinecap="round" strokeDasharray={`0 ${gap}`} /></svg>
      {t(word)}
    </li>)}
  </ul>;
}
