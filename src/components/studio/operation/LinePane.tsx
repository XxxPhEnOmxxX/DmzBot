// One line of work, open (2026-12-27-87). Security: reading someone else's is written down (ADR 0034), so it is read when
// opened, after an action and when asked again. What keeps it current is the list, which records nothing: once the line
// leaves it, the pane closes and its text is gone from the screen.
import { useEffect, useRef, useState } from "react";
import { RotateCw, X } from "lucide-react";

import type { LineDetail, LineMessage, LineOut, LineView } from "../../../../shared/work-lines";
import { Select } from "@/components/Select";
import { intlLocale, t } from "@/lib/i18n";
import { actOnLine, openLine, readListed, replyOnLine } from "@/lib/studio/lines-view";
import { randomUuid } from "@/lib/random-uuid";
import { ApiError } from "@/state/api";
import { LineActions, type ActionBody } from "./LineActions";
import { LineReply } from "./LineReply";
import { TakenBar } from "./TakenBar";

const REFRESH_MS = 10_000;
const said = (error: unknown) => (error instanceof ApiError ? error.message : t("identity.error.unreachable"));
const TOOL = "flex size-8 shrink-0 items-center justify-center rounded-lg text-ink-secondary hover:bg-ink/[0.06] hover:text-ink touch:size-10";

type Props = { botId: string; lineId: string; onClose: () => void };
export function LinePane(props: Props) {
  return <Pane key={`${props.botId} ${props.lineId}`} {...props} />;
}

function Pane({ botId, lineId, onClose }: Props) {
  const [detail, setDetail] = useState<LineDetail | null>(null), [listed, setListed] = useState<LineView | null>(null), [gone, setGone] = useState(false);
  const [refused, setRefused] = useState<string | null>(null), [pending, setPending] = useState(false);
  const [words, setWords] = useState("");
  // The id of each of the words the server did not answer for, so that sending them again cannot send them twice. `seen`:
  // what the conversation had then.
  const tried = useRef(new Map<string, { sendId: string; session: string | null; seen: Set<string> }>());
  const write = (next: string) => {
    if (!next.trim()) tried.current.clear();
    setWords(next);
  };
  // Words that show up as said were kept: written once more, they are another message.
  const release = (next: LineDetail) => {
    for (const [text, { session, seen }] of tried.current) {
      if (next.session !== session || !next.messages.some((message) => message.operator && message.text === text && !seen.has(message.id))) continue;
      tried.current.delete(text);
      setWords((now) => (now.trim() === text ? "" : now));
      setRefused(null);
    }
  };
  const close = useRef(onClose);
  close.current = onClose;
  // Not after the pane is gone: it would close the line opened in its place.
  const shown = useRef(true);
  const leave = () => { if (!shown.current) return; setGone(true); setDetail(null); close.current(); };

  const read = (ask: { session?: string; before?: string } = {}) => openLine(botId, lineId, ask).then((next) => {
    setDetail((held) => (ask.before && held ? { ...next, messages: [...next.messages, ...held.messages] } : next));
    setListed(next.line);
    if (!ask.before) release(next);
  }, (error: unknown) => { if (error instanceof ApiError && error.status === 404) leave(); else setRefused(said(error)); });

  useEffect(() => {
    const left = new AbortController();
    shown.current = true;
    void read();
    const timer = setInterval(() => {
      readListed(botId, lineId, left.signal).then((now) => {
        if (left.signal.aborted) return;
        if (now) setListed(now); else leave();
      }, () => {});
    }, REFRESH_MS);
    return () => { shown.current = false; left.abort(); clearInterval(timer); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (body: ActionBody) => {
    setPending(true);
    setRefused(null);
    try {
      setListed((await actOnLine(botId, lineId, body)).line);
    } catch (error) {
      setRefused(said(error));
    }
    // Never sent again: the person looks at how it stands now.
    await read(detail?.session ? { session: detail.session } : {});
    setPending(false);
  };

  const reply = async () => {
    const text = words.trim();
    const attempt = tried.current.get(text) ?? { sendId: randomUuid(), session: detail?.session ?? null, seen: new Set(detail?.messages.map(({ id }) => id)) };
    tried.current.set(text, attempt);
    setPending(true);
    setRefused(null);
    let session = detail?.session ?? undefined;
    try {
      session = (await replyOnLine(botId, lineId, { text, sendId: attempt.sendId })).session;
      tried.current.delete(text);
      setWords((now) => (now.trim() === text ? "" : now));
    } catch (error) {
      // The route says the bot is not there to who operates it no more; a line that is gone closes on the reading below.
      setRefused(error instanceof ApiError && error.status === 404 ? t("studio.operation.notOperator") : said(error));
    }
    await read(session ? { session } : {});
    setPending(false);
  };

  if (gone) return null;
  const line = listed ?? detail?.line;
  return <aside data-line-pane aria-label={line?.name ?? t("studio.operation.line")} className="flex size-full min-h-0 flex-col">
    <header className="flex items-center gap-2 border-b border-hairline px-3 py-2">
      <div className="min-w-0 flex-1">
        <h2 className="truncate text-[14px] font-medium text-ink"><bdi>{line?.name ?? line?.label ?? t("studio.operation.line")}</bdi></h2>
        {line && <p className="text-[12px] text-ink-secondary">{[t(`studio.operation.origin.${line.origin}`), line.status && t(`studio.line.status.${line.status}`), line.blocked && t(`studio.line.blocked.${line.blocked}`), line.paused && line.blocked !== "paused" && t("studio.line.blocked.paused")].filter(Boolean).join(" · ")}</p>}
      </div>
      <button type="button" className={TOOL} aria-label={t("studio.operation.refresh")} title={t("studio.operation.refresh")} onClick={() => void read(detail?.session ? { session: detail.session } : {})}><RotateCw size={16} aria-hidden /></button>
      <button type="button" className={TOOL} aria-label={t("common.close")} title={t("common.close")} onClick={onClose}><X size={16} aria-hidden /></button>
    </header>
    {line?.taken && <TakenBar taken={line.taken} />}
    <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3">
      {detail && detail.sessions.length > 1 && <Select aria-label={t("studio.operation.session")}
        value={detail.session ?? ""} onChange={(event) => void read({ session: event.target.value })}>
        {detail.sessions.map(({ thread, openedAt, state }) => <option key={thread} value={thread}>{state?.goal || new Date(openedAt).toLocaleString(intlLocale())}</option>)}
      </Select>}
      {detail?.notes && <p className="whitespace-pre-wrap break-words rounded-lg bg-ink/[0.04] p-2 text-[13px] text-ink-secondary">{detail.notes}</p>}
      {detail?.earlier && <button type="button" className="self-center rounded-lg px-2 py-1.5 text-[13px] text-ink-secondary hover:text-ink" onClick={() => void read({ before: detail.earlier!, ...(detail.session ? { session: detail.session } : {}) })}>{t("studio.operation.earlier")}</button>}
      <ul className="flex flex-col gap-2">{detail?.messages.map((message) => <Message key={message.id} message={message} />)}</ul>
    </div>
    <div className="flex flex-col gap-2 border-t border-hairline p-3 empty:hidden">
      {refused && <p role="alert" className="text-[13px] text-danger">{refused}</p>}
      {detail && line?.taken?.mine && <LineReply words={words} onWords={write} pending={pending} onSend={() => void reply()} />}
      {detail && line && <LineActions line={line} can={detail.can} session={detail.session} pending={pending} onAct={(body) => void act(body)} />}
    </div>
  </aside>;
}

/** Why it did not reach them, told apart only where what they or an administrator did stopped it (spec 84, section 12). */
function outSaid(out: LineOut): string {
  if (out.is !== "failed") return t("studio.operation.out.going");
  if (out.why === "blocked") return t("studio.operation.out.blocked");
  if (out.why === "asked") return t("studio.operation.out.asked");
  return out.why === "blocked-by-them" ? t("studio.operation.out.blockedByThem") : t("studio.operation.out.failed");
}

/** Of a tool only its name and whether it worked, of a file only its name: what the server sends. */
function Message({ message: { role, by, operator, work, text, tool, card, files, out } }: { message: LineMessage }) {
  return <li className="flex flex-col gap-0.5 text-[13px]">
    <span className="text-[12px] font-medium text-ink-secondary"><bdi>{by ?? t(work ? "studio.operation.work" : role === "bot" ? "studio.operation.bot" : operator ? "studio.operation.unnamed" : "studio.operation.them")}</bdi>{operator && by && ` · ${t("studio.operation.operator")}`}</span>
    {text && <p className="whitespace-pre-wrap break-words text-ink">{text}</p>}
    {tool && <p className="text-ink-secondary">{tool.name}{tool.ok === false && ` · ${t("studio.line.status.failed")}`}</p>}
    {card && <p className="break-words text-ink-secondary">{[card.title, card.subtitle].filter(Boolean).join(" · ")}</p>}
    {files?.map((name) => <p key={name} className="break-all text-ink-secondary">{name}</p>)}
    {(out?.is === "going" || out?.is === "failed") && <p data-line-out className={out.is === "failed" ? "text-danger" : "text-ink-secondary"}>{outSaid(out)}</p>}
  </li>;
}
