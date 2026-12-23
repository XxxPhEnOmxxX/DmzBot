import { useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Plus, WandSparkles } from "lucide-react";

import type { ChannelCatalog, FlowProblem } from "../../../shared/event-channel";
import type { ChannelContent, ChannelEdit } from "../../../shared/event-channel-edits";
import type { ChannelTestedEvent } from "../../../shared/event-channel-view";
import { CanvasZoom } from "@/components/node-canvas/CanvasZoom";
import { useCanvasGesture } from "@/components/node-canvas/useCanvasGesture";
import { type CanvasContent, useCanvasView } from "@/components/node-canvas/useCanvasView";
import { type FlowLine, intoView, layoutFlow, linePath, readPositions, savePositions, wayAt } from "@/lib/flow-layout";
import { linkRefusal, nodeById, stepOf, targetOf } from "@/lib/flow-links";
import { stepName } from "@/lib/flow-words";
import { t } from "@/lib/i18n";
import { fitTiles, type Point } from "@/lib/node-canvas";
import { AddStep, type StepEdit } from "./AddStep";
import { FlowLinks } from "./FlowLinks";
import { FlowStep } from "./FlowStep";
import { SlotNames } from "./slot-names";

export interface FlowCanvasProps {
  catalog: ChannelCatalog;
  content: ChannelContent;
  problems?: readonly FlowProblem[];
  selected: string | null;
  onSelect: (step: string | null) => void;
  /** One gesture. None for a person who may only look. */
  onEdit?: (...edits: ChannelEdit[]) => void;
  /** The way a tested event went. */
  tested?: Pick<ChannelTestedEvent, "steps" | "effect"> | null;
  /** Whose places these are, and of which channel. */
  person: string;
  channel: string;
  /** The width of a panel drawn over the end of the board. */
  covered?: number;
}

type Held = { step: string; at: Point } | { from: string; at: Point };
const OPENS_AT = 0.9, NUDGE = 20;
const NUDGES: Record<string, Point> = { ArrowLeft: { x: -NUDGE, y: 0 }, ArrowRight: { x: NUDGE, y: 0 }, ArrowUp: { x: 0, y: -NUDGE }, ArrowDown: { x: 0, y: NUDGE } };

/** An entry channel's flow as a board of steps. It draws any type from the catalog and names none. Where a person puts
 * the steps is theirs alone and never part of the flow. */
export function FlowCanvas({ catalog, content: { flow }, problems = [], selected, onSelect, onEdit, tested, person, channel, covered = 0 }: FlowCanvasProps) {
  const who = useContext(SlotNames), [moved, setMoved] = useState<Record<string, Point>>(() => readPositions(person, channel));
  const [drawing, setDrawing] = useState<{ from: string; to: Point } | null>(null), [said, setSaid] = useState(""), [first, setFirst] = useState(false);
  const { tiles, lines } = useMemo(() => layoutFlow(catalog, flow, moved), [catalog, flow, moved]);
  const board = useRef<CanvasContent>({ tiles }), firstStep = useRef<HTMLButtonElement>(null), hintId = useId();
  board.current = { tiles, bottomInset: 56 };
  const canvas = useCanvasView(board), { viewport, view, setView } = canvas;
  const nameOf = (id: string) => stepName(catalog, flow, nodeById(flow, id) ?? { id, type: id }, who), tileOf = (id: string) => tiles.find(({ key }) => key === id)!;

  useLayoutEffect(() => {
    const bounds = viewport.current?.getBoundingClientRect(), start = tiles[0];
    if (!bounds || !start) return;
    const whole = fitTiles(tiles, bounds.width, bounds.height - 56);
    // A flow too long to be read whole opens where it begins.
    setView(whole.scale >= OPENS_AT ? whole : { scale: OPENS_AT, x: 40 - start.x * OPENS_AT, y: bounds.height / 2 - (start.y + start.height / 2) * OPENS_AT });
  }, [tiles.length > 0]);
  // The chosen step stays in view: when it is new, and when a panel takes the board's place.
  useLayoutEffect(() => {
    const bounds = viewport.current?.getBoundingClientRect(), tile = tiles.find(({ key }) => key === selected);
    if (bounds && tile) setView((previous) => intoView(previous, tile, bounds, covered));
  }, [selected, tiles.some(({ key }) => key === selected), canvas.size.width, canvas.size.height, covered]);

  /** Focus waits for the step to be drawn. */
  const wanted = useRef<string | null>(null);
  const element = (attribute: "open" | "way", id: string) => viewport.current?.querySelector<HTMLElement>(`[data-flow-${attribute}="${CSS.escape(id)}"]`);
  const focusOn = (target: HTMLElement | null | undefined) => {
    if (!target) return;
    canvas.onKeyDownCapture({ key: "Tab" } as KeyboardEvent<HTMLElement>);
    target.focus({ preventScroll: true });
  };
  useEffect(() => {
    const target = wanted.current === null ? null : element("open", wanted.current);
    if (target) { wanted.current = null; focusOn(target); }
  }, [flow]);

  const edit: StepEdit | undefined = onEdit && ((edits, what, added) => {
    onEdit(...edits);
    setSaid(what);
    if (added !== undefined) { wanted.current = added; onSelect(added); }
  });
  const place = (id: string, at: Point, keep: boolean) => {
    const next = { ...moved, [id]: at };
    setMoved(next);
    if (keep) savePositions(person, channel, flow, next);
  };
  const remove = (id: string) => {
    if (!edit) return;
    const before = flow.links.find(([, to]) => to === id);
    edit([{ remove: id }], t("eventChannels.board.removed", { step: nameOf(id) }));
    if (selected === id) onSelect(null);
    focusOn(before ? element("open", stepOf(before[0])) : viewport.current);
  };

  const shift = ({ at }: Held, by: Point, scale: number): Point => ({ x: at.x + by.x / scale, y: at.y + by.y / scale });
  const gesture = useCanvasGesture<Held>(canvas, {
    pick: (event) => {
      const target = event.target as Element, from = target.closest<HTMLElement>("[data-flow-way]")?.dataset.flowWay, step = target.closest<HTMLElement>("[data-flow-step]")?.dataset.flowStep;
      if (!step) return target.closest("button") ? null : "pan";
      const { x, y } = tileOf(step);
      if (from === undefined || !onEdit) return { step, at: { x, y } };
      const way = wayAt(catalog, nodeById(flow, step)!, from);
      return { from, at: { x: x + way.x, y: y + way.y } };
    },
    move: (held, _event, by) => ("from" in held ? setDrawing({ from: held.from, to: shift(held, by, view.scale) }) : place(held.step, shift(held, by, view.scale), false)),
    drop: (held, event, by, from) => {
      if (!("from" in held)) { place(held.step, shift(held, by, from.scale), true); return; }
      const to = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-flow-step]")?.dataset.flowStep;
      if (to === undefined || targetOf(flow, held.from) === to) return;
      const why = linkRefusal(catalog, flow, held.from, to);
      if (why) setSaid(t(`eventChannels.board.refused.${why}`));
      else edit?.([{ link: [held.from, to] }], t("eventChannels.board.linked", { step: nameOf(to) }));
    },
    cancel: (held) => { if ("step" in held) place(held.step, held.at, false); },
    end: () => setDrawing(null),
  });

  const onStepKey = (event: KeyboardEvent<HTMLElement>) => {
    const target = event.target as HTMLElement, step = target.closest<HTMLElement>("[data-flow-step]")?.dataset.flowStep, from = target.dataset.flowWay;
    if (step === undefined) return;
    const nudge = NUDGES[event.key];
    if (event.key === "Escape" && canvas.held.current) gesture.cancel();
    else if (nudge && event.altKey) {
      const { x, y } = tileOf(step);
      place(step, { x: x + nudge.x, y: y + nudge.y }, true);
      setSaid(t("eventChannels.board.movedStep", { step: nameOf(step) }));
    } else if (event.key === "ArrowRight") focusOn(element("open", (from === undefined ? flow.links.find(([one]) => stepOf(one) === step)?.[1] : targetOf(flow, from)) ?? ""));
    else if (event.key === "ArrowLeft") {
      const before = from === undefined ? flow.links.find(([, to]) => to === step)?.[0] : step;
      focusOn(before === undefined ? null : element("open", stepOf(before)));
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const parts = [...target.closest("[data-flow-step]")!.querySelectorAll<HTMLElement>("button")];
      focusOn(parts[parts.indexOf(target) + (event.key === "ArrowDown" ? 1 : -1)]);
    } else if ((event.key === "Delete" || event.key === "Backspace") && edit) {
      const linked = from === undefined ? undefined : targetOf(flow, from);
      if (from === undefined) remove(step);
      else if (linked !== undefined) edit([{ unlink: [from, linked] }], t("eventChannels.board.unlinked", { step: nameOf(linked) }));
    } else return;
    event.preventDefault();
  };

  const passed = tested?.steps.map(({ node, port }, at, all) => `${port === undefined ? node : `${node}.${port}`} ${all[at + 1]?.node}`);
  const lit = ({ link }: FlowLine) => passed?.includes(link.join(" ")) ?? false;
  const stopped = tested && (tested.effect.is === "ignored" || tested.effect.is === "unexpected") ? tested.effect.node ?? tested.steps.at(-1)?.node : undefined;
  const drawn = drawing && tileOf(stepOf(drawing.from)), start = drawing && drawn && wayAt(catalog, nodeById(flow, stepOf(drawing.from))!, drawing.from);
  const refusals = useMemo(() => drawing && new Map(flow.nodes.map(({ id }) => [id, linkRefusal(catalog, flow, drawing.from, id)])), [catalog, flow, drawing?.from]);

  return (
    <div ref={viewport} data-flow-canvas="" tabIndex={0} role="group" aria-label={t("eventChannels.board.label")}
      onPointerDownCapture={canvas.onPointerDownCapture} onKeyDownCapture={canvas.onKeyDownCapture} onFocusCapture={canvas.onFocusCapture}
      onKeyDown={(event) => { canvas.onKeyDown(event); onStepKey(event); }} {...gesture.handlers}
      className="relative h-full min-h-0 w-full touch-none select-none overflow-hidden bg-app focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus">
      <p id={hintId} className="sr-only">{t("eventChannels.board.keys")}</p>
      <p role="status" className="sr-only">{said}</p>
      <div data-canvas-world="" dir="ltr" className="absolute start-0 top-0 origin-top-left" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}>
        <FlowLinks lines={lines} lit={lit} dimmed={Boolean(tested)} drawing={start && drawn ? linePath([{ x: drawn.x + start.x, y: drawn.y + start.y }, drawing!.to]) : null} />
        {tiles.map((tile) => {
          const id = tile.key;
          return <FlowStep key={id} {...{ catalog, flow, tile, hintId }} node={nodeById(flow, id)!} selected={selected === id} problem={problems.find(({ node }) => node === id)} onOpen={() => onSelect(id)} onEdit={edit}
            lit={tested ? tested.steps.some(({ node }) => node === id) : undefined} stopped={stopped === id} target={refusals ? id === stepOf(drawing!.from) ? undefined : refusals.get(id) === null : undefined} />;
        })}
      </div>
      {!flow.nodes.length && edit && <div className="absolute inset-0 flex items-center justify-center">
        <button ref={firstStep} type="button" data-flow-first="" aria-haspopup="menu" aria-expanded={first} onClick={() => setFirst(!first)} className="ui-button ui-button-md"><Plus size={16} aria-hidden="true" />{t("eventChannels.board.first")}</button>
        {first && <AddStep {...{ catalog, flow }} from={null} anchor={firstStep} label={t("eventChannels.board.first")} onEdit={edit} onClose={() => setFirst(false)} />}
      </div>}
      {said && !tested && <p aria-hidden="true" key={said} className="pointer-events-none absolute inset-x-0 bottom-4 mx-auto w-fit max-w-[50%] truncate text-[12px] leading-4 text-ink-secondary">{said}</p>}
      <div className="pointer-events-none absolute bottom-4 start-4 flex items-center gap-2">
        <CanvasZoom canvas={canvas} fitLabel={t("eventChannels.board.fit")} fitHint={t("eventChannels.board.fitHint")} />
        {Object.keys(moved).some((id) => nodeById(flow, id)) && <button type="button" onClick={() => { setMoved({}); savePositions(person, channel, flow, {}); setSaid(t("eventChannels.board.tidied")); }} className="ui-button ui-button-sm pointer-events-auto"><WandSparkles size={14} aria-hidden="true" />{t("eventChannels.board.tidy")}</button>}
      </div>
    </div>
  );
}
