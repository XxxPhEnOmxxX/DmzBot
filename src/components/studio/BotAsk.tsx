import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { StudioAsk } from "../../../shared/studio-asks";
import { t } from "@/lib/i18n";
import { useStudioAsks } from "@/lib/studio/asks";
import { PreviewBody } from "./PreviewBody";

/** How long "already answered" and why it changed nothing stay. */
const OVER_MS = 10_000;

/** What the map draws of a request: where it would act, and whether it waits behind a question of the person's. */
export interface Asked { nodes: ReadonlySet<string>; waiting: boolean }

/**
 * The request of a bot that waits for the person's yes, one at a time, on the map. It never takes the focus, and while
 * `waiting`, a question of the person's own being on the screen, it only leaves its sign on the nodes.
 */
export function useBotAsk({ waiting, botName }: { waiting: boolean; botName: (threadId: string) => string | undefined }) {
  const { asks, reload, answer } = useStudioAsks();
  /** What was answered here, whose leaving the list is no news. */
  const [mine, setMine] = useState<ReadonlySet<string>>(new Set());
  const [sending, setSending] = useState(false);
  const [refused, setRefused] = useState<{ requestId: string; message: string }>();
  /** Said in place of a request that is over. */
  const [over, setOver] = useState<string>();
  /** The request a new preview took the place of. */
  const [redone, setRedone] = useState<{ threadId: string; requestId: string }>();
  const [said, setSaid] = useState("");
  const current = asks.find(({ requestId }) => !mine.has(requestId));
  const shown = useRef<StudioAsk>(undefined);

  useEffect(() => {
    const was = shown.current;
    shown.current = waiting ? undefined : current;
    if (!was || asks.some(({ requestId }) => requestId === was.requestId) || mine.has(was.requestId) || redone?.requestId === was.requestId) return;
    setOver(t("studio.ask.answered"));
  }, [asks, current, mine, redone, waiting]);
  useEffect(() => {
    if (over === undefined) return;
    const timer = setTimeout(() => setOver(undefined), OVER_MS);
    return () => clearTimeout(timer);
  }, [over]);

  const name = current && botName(current.threadId);
  // Told once for each request, and again only when it stops or starts waiting.
  useEffect(() => {
    if (!current) return;
    const who = name ?? t("studio.ask.someBot");
    setSaid(t(waiting ? "studio.ask.saidWaiting" : "studio.ask.said", { name: who }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.requestId, waiting]);

  const send = async (ask: StudioAsk, behavior: "allow" | "deny") => {
    setSending(true);
    setRefused(undefined);
    const done = await answer(ask, behavior);
    setSending(false);
    if (!done.ok) {
      // Not this person's to say, or what it would change moved on: the card stays, or another takes its place.
      if (done.status === 409) setRedone({ threadId: ask.threadId, requestId: ask.requestId });
      setRefused({ requestId: ask.requestId, message: done.message || t("studio.ask.notApplied") });
      reload();
      return;
    }
    setMine((held) => new Set(held).add(ask.requestId));
    if (done.alreadySettled) setOver(t("studio.ask.answered"));
    else if (behavior === "deny") setSaid(t("studio.ask.refused"));
    else if (done.outcome === "rejected") setOver(done.error ?? t("studio.ask.notApplied"));
    else setSaid(t("studio.ask.done"));
    reload();
  };

  const key = current?.nodes.join("\n") ?? "";
  const asked = useMemo<Asked | null>(() => (key ? { nodes: new Set(key.split("\n")), waiting } : null), [key, waiting]);
  const changed = current && redone && redone.threadId === current.threadId && redone.requestId !== current.requestId;
  const element = <>
    <p role="status" data-ask-said className="sr-only">{said}</p>
    {!waiting && over !== undefined ? <Panel title={t("studio.ask.titleSome")}><p className="mt-2 break-words text-[13px] leading-[18px] text-ink-secondary">{over}</p></Panel>
      : !waiting && current && <Panel key={current.requestId} title={name ? t("studio.ask.title", { name }) : t("studio.ask.titleSome")} busy={sending}>
        {changed && <p role="alert" className="mt-2 text-[13px] leading-[18px]">{t("studio.ask.redone")}</p>}
        {current.preview ? <PreviewBody preview={current.preview} error={refused?.requestId === current.requestId ? refused.message : undefined} /> : <div role="alert" className="mt-2 text-[13px] leading-[18px]">
          <p className="text-ink-secondary">{t("studio.ask.failed")}</p>
          <button type="button" className="ui-button ui-button-sm mt-2 touch:min-h-10" onClick={reload}>{t("common.tryAgain")}</button>
        </div>}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="ui-button ui-button-sm touch:min-h-10" disabled={sending} onClick={() => void send(current, "deny")}>{t("studio.ask.no")}</button>
          <button type="button" className="ui-button ui-button-sm ui-button-primary touch:min-h-10" disabled={sending || !current.preview} onClick={() => void send(current, "allow")}>{t("studio.ask.yes")}</button>
        </div>
      </Panel>}
  </>;
  return { element, asked };
}

/**
 * The card goes under the notice of the map when the map is too narrow for the two side by side, so that neither hides
 * the other. It looks at what is laid out, not at the window: the conversation and the panels take from the map.
 */
function useUnderNotice() {
  const own = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const card = own.current!, map = card.parentElement!;
    const place = () => {
      const notice = map.querySelector<HTMLElement>(":scope > [data-studio-notice]");
      if (notice) sizes.observe(notice);
      const under = notice && getComputedStyle(card).position === "absolute" && notice.offsetLeft + notice.offsetWidth > card.offsetLeft && notice.offsetLeft < card.offsetLeft + card.offsetWidth
        ? notice.offsetTop + notice.offsetHeight + 8 : undefined;
      card.style.top = under === undefined ? "" : `${under}px`;
      card.style.maxHeight = under === undefined ? "" : `calc(100% - ${under + 16}px)`;
    };
    const sizes = new ResizeObserver(place), comes = new MutationObserver(place);
    sizes.observe(map);
    comes.observe(map, { childList: true });
    place();
    return () => { sizes.disconnect(); comes.disconnect(); };
  }, []);
  return own;
}

/** Beside the map on a wide screen; on a phone, a sheet under it, so that the node stays in sight. */
function Panel({ title, busy, children }: { title: string; busy?: boolean; children: React.ReactNode }) {
  const heading = useId(), own = useUnderNotice();
  return <section ref={own} data-studio-ask aria-labelledby={heading} aria-busy={busy || undefined}
    className="z-30 overflow-y-auto overscroll-contain border-hairline bg-menu p-4 text-ink shadow-lg motion-safe:animate-fade-in max-md:max-h-[60dvh] max-md:w-full max-md:shrink-0 max-md:rounded-t-2xl max-md:border-t md:absolute md:end-4 md:top-4 md:max-h-[calc(100%-2rem)] md:w-[360px] md:rounded-xl md:border">
    <h2 id={heading} className="break-words text-[14px] font-semibold leading-5">{title}</h2>
    {children}
  </section>;
}
