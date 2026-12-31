import { memo, type CSSProperties } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { roomAround } from "@/lib/studio/areas";
import { curveBetween, strokeNear } from "@/lib/studio/curves";
import { enlargement, type Detail } from "@/lib/studio/detail";
import type { Box, StudioLayout } from "@/lib/studio/layout";
import { linksInUse, workIn, type DrawnLink, type DrawnWork, type Handed } from "@/lib/studio/lines";
import { placeNotes, type Curve } from "@/lib/studio/notes";
import type { StudioTree } from "@/lib/studio/tree";
import type { LocaleKey } from "@/locales";
import type { StudioLink } from "../../../shared/studio";
import { nodeName } from "./families";
import { useActiveLocale } from "@/lib/use-active-locale";

/** A word and a stroke for each state, so that none is told by its colour alone. The dashes are in pixels of the screen, at the furthest of each level. */
const STATES: Readonly<Record<string, { word: LocaleKey; dash?: string; tone: string }>> = {
  active: { word: "studio.link.active", tone: "text-accent-text" },
  paused: { word: "studio.link.paused", dash: "7 6", tone: "text-warning" },
  pending: { word: "studio.link.pending", dash: "2 6", tone: "text-ink-secondary" },
  expired: { word: "studio.link.expired", dash: "1 9", tone: "text-ink-tertiary" },
  mixed: { word: "studio.link.mixed", dash: "12 5 2 5", tone: "text-accent-text" },
};
const OTHER = { word: "studio.link.other", dash: "4 8", tone: "text-ink-tertiary" } as const;
/** A link that work runs through. */
const IN_USE = "12 8";
const looksOf = (state: string) => (Object.hasOwn(STATES, state) ? STATES[state]! : OTHER);
export const linkWord = (state: string): string => t(looksOf(state).word);

/** The work under way is a row of beads, never a dash, so that it is not taken for a permission. `link-flow` moves by 20:
 * the gap of what moves divides it. */
const WORK = {
  running: { word: "studio.work.running", hint: "studio.work.running.hint", gap: 10, bead: 5, tone: "text-accent-text" },
  queued: { word: "studio.work.queued", hint: "studio.work.queued.hint", gap: 16, bead: 4, tone: "text-ink-secondary" },
} as const;
const workLooks = (queued: boolean) => WORK[queued ? "queued" : "running"];

/** One link in a sentence, by the names of its ends. */
export function linkSentence(tree: StudioTree, { from, to, state, administration }: StudioLink): string {
  const name = (id: string) => nodeName(tree, tree.nodes.get(tree.places.get(id)![0]!)!);
  const sentence = t("studio.link.sentence", { from: name(from), to: name(to), state: linkWord(state) });
  return administration ? `${sentence}. ${t("agentLinks.administration")}` : sentence;
}

/** Its dashes start as far into the pattern as the length left out before it, so that they stay in place when another part of it is drawn. */
function dashesFrom(pattern: string | undefined, before: number): { strokeDasharray?: string; strokeDashoffset?: number; style?: CSSProperties } {
  if (pattern === undefined) return {};
  const offset = before % pattern.split(" ").reduce((sum, dash) => sum + Number(dash), 0);
  return { strokeDasharray: pattern, strokeDashoffset: offset, style: { "--link-flow-from": `${offset}px` } as CSSProperties };
}

/** What the note of a line says: how many it stands for, and in what state it is where the legend does not tell. */
function noteOf({ count, inUse, state, links }: DrawnLink, worded: boolean, working: boolean): string[] {
  return [...(count > 1 ? [String(count)] : []), ...(links.some((link) => link.administration) ? [t("agentLinks.administration")] : []), ...(inUse ? [t(working ? WORK.running.word : "studio.link.inUse")] : worded && state !== "active" ? [linkWord(state)] : [])];
}

/** The lines under the nodes: from each one to its branch, the permissions between them and the work under way. `lit` is what does not
 * fade, everything when null, and `way` the way from the company to the node in focus. The links are read out by StudioLinks, the work by its list.
 * Widths and dashes are written larger the further the level is: the map is scaled by CSS, which `vector-effect` misses. */
export const StudioLines = memo(function StudioLines({ tree, shown, layout, seen, detail, links, work, over, focus, lit, way }: {
  tree: StudioTree;
  /** The tree at this level. */
  shown: StudioTree;
  layout: StudioLayout;
  /** Around the screen: what does not come near it is not drawn. */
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
  useActiveLocale();
  const { boxes, edges } = layout, larger = enlargement(detail);
  const branches = { lit: [] as string[], plain: [] as string[], faded: [] as string[] };
  for (const { from, to } of edges) {
    const a = boxes.get(from)!, b = boxes.get(to)!, end = tree.nodes.get(to)!, left = end.side === "left";
    const room = end.kind === "unit" ? roomAround(end, b) : 0;
    const x1 = left ? a.x : a.x + a.width, y1 = a.y + a.height / 2, x2 = left ? b.x + b.width + room : b.x - room, y2 = b.y + b.height / 2;
    const middle = (x1 + x2) / 2, stroke = strokeNear({ x1, y1, c1: middle, c2: middle, x2, y2 }, seen);
    if (stroke) branches[way.has(to) ? "lit" : lit && !lit.has(to) ? "faded" : "plain"].push(stroke.d);
  }
  const near = <T extends { from: string; to: string }>(one: T, what: "link" | "work", faded: boolean) => {
    const curve = curveBetween(tree, shown, one.from, one.to, boxes, detail, what), stroke = strokeNear(curve.line, seen);
    return stroke ? [{ one, key: `${one.from}\n${one.to}`, faded, ...curve, ...stroke }] : [];
  };
  const drawn = links.flatMap((link) => near(link, "link", focus !== null && !link.inUse && !isOf(link, tree, focus)));
  const going = work.flatMap((one) => near(one, "work", focus !== null && !isWorkOf(one, tree, focus)));
  const noted = [
    ...drawn.map(({ one: link, key, faded, line }) => ({ key, faded, line, says: noteOf(link, focus !== null && !faded, over.has(link)), byEnds: link.links.some((one) => one.administration) || undefined, of: "link", title: link.links.map((one) => linkSentence(tree, one)).join("\n") })),
    ...going.map(({ one, key, faded, line }) => ({ key: `work\n${key}`, faded, line, says: [...(one.count > 1 ? [String(one.count)] : []), ...(one.queued ? [t(WORK.queued.word)] : [])], byEnds: undefined, of: "work", title: undefined })),
  ].filter(({ says }) => says.length > 0);
  // Wide enough for the words, by eye: the text is not measured.
  const at = placeNotes(noted.map(({ line, says, byEnds }) => ({ line, byEnds, width: (22 + says.join(" ").length * 7.5) * larger, height: 24 * larger })), [...boxes.values()]);
  const head = 7 * larger, arrow = (x: number, y: number, out: number) => `M${x + head * out} ${y - head * 0.6}L${x} ${y}L${x + head * out} ${y + head * 0.6}`;
  const heads = ({ x1, y1, x2, y2 }: Curve, out1: number, out2: number, both: boolean) => arrow(x2, y2, out2) + (both ? arrow(x1, y1, out1) : "");
  const dashes = (pattern: string | undefined) => pattern?.split(" ").map((dash) => Number(dash) * larger).join(" ");
  return <>
    <svg aria-hidden className="pointer-events-none absolute size-px overflow-visible" style={{ left: 0, top: 0 }} fill="none">
      <path d={branches.faded.join("")} className="stroke-hairline opacity-40" strokeWidth={1.5 * larger} />
      <path d={branches.plain.join("")} className="stroke-hairline" strokeWidth={1.5 * larger} />
      <path d={branches.lit.join("")} className="stroke-accent-text" strokeWidth={2 * larger} />
      {drawn.map(({ one: link, key, faded, line, out1, out2, d, before }) => {
        const { dash, tone } = looksOf(link.state), { style, ...dashed } = dashesFrom(dashes(link.inUse ? IN_USE : dash), before);
        return <g key={key} className={cn(tone, faded && "opacity-25")}>
          <path data-studio-link={link.state} d={d} stroke="currentColor" strokeWidth={(link.inUse ? 3 : 2) * larger} {...dashed}
            className={link.inUse ? "animate-link-flow motion-reduce:animate-none" : undefined} style={link.inUse ? { ...style, "--link-flow-scale": larger } as CSSProperties : undefined} />
          <path d={heads(line, out1, out2, link.both)} stroke="currentColor" strokeWidth={2 * larger} strokeLinecap="round" />
        </g>;
      })}
      {going.map(({ one: { queued, both }, key, faded, line, out1, out2, d, before }) => {
        const { gap, bead, tone } = workLooks(queued), { style, ...dashed } = dashesFrom(dashes(`0 ${gap}`), before);
        return <g key={key} className={cn(tone, faded && "opacity-25")}>
          <path data-studio-work={queued ? "queued" : "running"} d={d} stroke="currentColor" strokeWidth={bead * larger} strokeLinecap="round" {...dashed}
            className={queued ? undefined : "animate-link-flow motion-reduce:animate-none"} style={queued ? undefined : { ...style, "--link-flow-scale": larger } as CSSProperties} />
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

/** What the beads say, for the work there is on the tree, and the link in use that shows beside them. */
export function WorkLegend({ tree, links, work }: { tree: StudioTree; links: readonly StudioLink[]; work: readonly Handed[] }) {
  const there = workIn(tree, work), states = [false, true].filter((queued) => there.some((one) => (one.queued === true) === queued));
  if (!states.length) return null;
  return <ul data-studio-legend className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] leading-4 text-ink-secondary">
    {states.map(workLooks).map(({ word, hint, gap, bead, tone }) => <li key={word} title={t(hint)} className="flex items-center gap-1.5">
      <svg aria-hidden width="38" height="8" className={tone}><path d="M3 4h32.5" stroke="currentColor" strokeWidth={bead} strokeLinecap="round" strokeDasharray={`0 ${gap}`} /></svg>
      {t(word)}
    </li>)}
    {linksInUse(tree, links, there).size > 0 && <li title={t("studio.work.link.hint")} className="flex items-center gap-1.5">
      <svg aria-hidden width="32" height="8" className={looksOf("active").tone}><path d="M0 4h32" stroke="currentColor" strokeWidth="3" strokeDasharray={IN_USE} /></svg>
      {t("studio.work.link")}
    </li>}
  </ul>;
}
