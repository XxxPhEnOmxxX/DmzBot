// What a person's line of work with a bot has in progress (ADR 0034), at the top of its chat (2026-12-27-86): each
// session with its goal, where it stands and what holds it, and a way in. It takes no room while there is none.
import { useEffect, useId, useState } from "react";
import { ChevronRight } from "lucide-react";

import { cn } from "@/lib/cn";
import { singleLineEnabled } from "@/lib/feature-flags";
import { t } from "@/lib/i18n";
import { localizedTaskTitle } from "@/lib/task-title";
import { useShowThreads } from "@/lib/thread-preferences";
import { api, ApiError } from "@/state/api";
import type { Bot } from "@/state/store";
import { useStoreRef } from "@/state/store-ref";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { openThread } from "@/state/thread-navigation";

type Status = "queued" | "working" | "waiting" | "done" | "failed" | "cancelled";
type Blocked = "question" | "approval" | "limit" | "failure" | "paused";
/** What this reads of `GET /api/bots/:id/lines` and `/lines/:line`. */
interface Lines { lines: { id: string; mine?: boolean }[]; total: number }
interface Session { thread: string; endedAt: number | null; state: { goal: string; status: Status; blocked: Blocked | null; stale: boolean } | null }

const REFRESH_MS = 10_000;

/** Between turns every conversation waits with nothing holding it: that is not work in progress. */
const inProgress = ({ endedAt, state }: Session) =>
  endedAt === null && state !== null && (state.blocked !== null || state.status === "queued" || state.status === "working");

/** Only the server says which line is the person's: whoever operates the bot sees others' too, and opening one is on record. */
async function ownLine(base: string, signal: AbortSignal): Promise<string | null> {
  for (let page = 0, seen = 0; ; page++) {
    const { lines, total } = await api<Lines>(`${base}?page=${page}`, { background: true, signal });
    const own = lines.find(({ mine }) => mine);
    seen += lines.length;
    if (own || !lines.length || seen >= total) return own?.id ?? null;
  }
}

/** `turns` changes as one of the bot's conversations starts or stops; `busy`: one besides the main is at work now. */
function useSessions(botId: string, turns: string, busy: boolean): Session[] {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [gone, setGone] = useState(false), [again, setAgain] = useState(0);
  const watch = busy || sessions.length > 0;
  useEffect(() => {
    if (gone) return;
    const left = new AbortController(), base = `/api/bots/${encodeURIComponent(botId)}/lines`;
    void (async () => {
      try {
        const line = await ownLine(base, left.signal);
        const next = line === null ? [] : (await api<{ sessions: Session[] }>(`${base}/${encodeURIComponent(line)}?limit=1`, { background: true, signal: left.signal })).sessions.filter(inProgress);
        if (!left.signal.aborted) setSessions((held) => (JSON.stringify(held) === JSON.stringify(next) ? held : next));
      } catch (error) {
        if (left.signal.aborted || !(error instanceof ApiError && error.status === 404)) return;
        setSessions([]);
        setGone(true);
      }
    })();
    return () => left.abort();
  }, [botId, turns, again, gone]);
  useEffect(() => {
    if (!watch || gone) return;
    const timer = setInterval(() => setAgain((count) => count + 1), REFRESH_MS);
    return () => clearInterval(timer);
  }, [watch, gone]);
  return sessions;
}

const working = (task: NonNullable<Bot["tasks"]>[number]) => Boolean(task.busy) || task.activity === "working" || task.activity === "waiting-on-you";

export function LineSessions({ botId }: { botId: string }) {
  // Off, nothing of the line shows and its routes are not asked.
  const on = useStoreSelector((state) => singleLineEnabled(state.config));
  return on ? <Sessions key={botId} botId={botId} /> : null;
}

function Sessions({ botId }: { botId: string }) {
  const bot = useStoreSelector((state) => state.bots.find(({ id }) => id === botId));
  const store = useStoreRef(), dispatch = useStoreDispatch(), showThreads = useShowThreads();
  const [open, setOpen] = useState(false), listId = useId();
  const tasks = bot?.tasks ?? [];
  const sessions = useSessions(
    botId,
    tasks.map(({ threadId, busy, activity }) => `${threadId}:${Boolean(busy)}:${activity}`).join(" "),
    tasks.some((task) => task.threadId !== bot?.mainThreadId && working(task)),
  ).filter(({ thread }) => thread !== bot?.mainThreadId && thread !== bot?.threadId);
  if (!bot || !sessions.length) return null;
  const goalOf = ({ thread, state }: Session) => state?.goal
    || localizedTaskTitle(tasks.find(({ threadId }) => threadId === thread)?.title || t("task.untitledChat"));

  return (
    <div className="mb-2 px-5">
      <section data-line-sessions className="chat-column overflow-hidden rounded-xl border border-hairline/40 bg-card text-[13px] text-ink">
        <button type="button" aria-expanded={open} aria-controls={open ? listId : undefined} onClick={() => setOpen(!open)}
          className="flex min-h-9 w-full items-center gap-2 px-3 text-start font-medium hover:bg-ink/[0.04] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus">
          <ChevronRight size={14} aria-hidden="true" className={cn("shrink-0 text-ink-secondary transition-transform duration-150 motion-reduce:transition-none", open ? "rotate-90" : "rtl:rotate-180")} />
          {t("studio.line.title", { count: sessions.length })}
        </button>
        {open && (
          <ul id={listId} className="max-h-[40vh] overflow-y-auto border-t border-hairline/40">
            {sessions.map((session) => {
              const goal = goalOf(session), { status, blocked, stale } = session.state!;
              return (
                <li key={session.thread} className="flex items-center gap-3 px-3 py-2 [&+&]:border-t [&+&]:border-hairline/40">
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 break-words"><bdi data-goal>{goal}</bdi></p>
                    <p className="mt-0.5 flex flex-wrap gap-x-2 text-[12px] text-ink-secondary">
                      <span>{t(`studio.line.status.${status}`)}</span>
                      {blocked && <span className="font-medium text-ink">{t(`studio.line.blocked.${blocked}`)}</span>}
                      {stale && <span title={t("studio.line.stale.hint")}>{t("studio.line.stale")}</span>}
                    </p>
                  </div>
                  <button type="button" aria-label={t("studio.line.openNamed", { goal })}
                    onClick={() => openThread(dispatch, { botId, threadId: session.thread }, store.state(), showThreads)}
                    className="ui-button shrink-0 rounded-full px-3">{t("studio.line.open")}</button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
