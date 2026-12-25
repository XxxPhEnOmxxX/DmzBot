import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeftRight, Check, Loader2, Network, Users, X } from "lucide-react";

import { DEPARTMENT_REACHES, normalizeDepartmentLinks, type DepartmentCoordination, type DepartmentReach } from "../../shared/departments";
import { stricterReach } from "../../shared/department-reach";
import type { LocaleKey } from "@/locales";

export const REACH_LABEL: Record<DepartmentReach, LocaleKey> = { open: "team.coordination.reachOpen", chiefs: "team.coordination.reachChiefs", closed: "team.coordination.reachClosed" };
const REACH_HINT: Record<DepartmentReach, LocaleKey> = { open: "team.coordination.reachOpenHint", chiefs: "team.coordination.reachChiefsHint", closed: "team.coordination.reachClosedHint" };
import { cn } from "@/lib/cn";
import { ensureDefaultGroup, saveDepartmentCoordination } from "@/lib/department-api";
import { t } from "@/lib/i18n";
import { imeComposing } from "@/lib/send-key";
import { useCan } from "@/lib/use-permission";
import { sameFields, useStoreDispatch, useStoreSelector } from "@/state/store-select";

export function InterDepartmentDialog({ onClose }: { onClose: () => void }) {
  const dispatch = useStoreDispatch();
  const state = useStoreSelector((s) => ({ departmentMeta: s.departmentMeta, sections: s.sections, bots: s.bots }), sameFields);
  const isAdmin = useCan("bots.manage") === true;
  const current = state.departmentMeta.coordination;
  const floor = state.departmentMeta.ruleFloor;
  const reach = stricterReach(current.reach, floor);

  const departments = useMemo(() => {
    const names = new Set<string>([
      ...(state.sections ?? []),
      ...state.bots.filter((b) => !b.hidden && !b.defaultBot && b.section?.trim()).map((b) => b.section!.trim()),
    ]);
    return [...names];
  }, [state.sections, state.bots]);

  const [saving, setSaving] = useState<string | null>(null);
  const [openingHub, setOpeningHub] = useState(false);
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.current?.querySelector<HTMLElement>("[role=radio][aria-checked=true], input")?.focus();
    return () => { if (opener?.isConnected) opener.focus(); };
  }, []);

  const allPairs = useMemo(() => {
    const pairs: Array<[string, string]> = [];
    for (let i = 0; i < departments.length; i += 1) {
      for (let j = i + 1; j < departments.length; j += 1) {
        pairs.push([departments[i], departments[j]]);
      }
    }
    return pairs;
  }, [departments]);

  const links = current.links ?? [];
  const pairSelected = (a: string, b: string) =>
    links.some(([x, y]) => (x === a && y === b) || (x === b && y === a));

  const save = async (change: Partial<DepartmentCoordination>, busy: string) => {
    if (saving || !isAdmin) return;
    setSaving(busy);
    setError("");
    try {
      const result = await saveDepartmentCoordination({ ...current, ...change });
      dispatch({ type: "departmentMeta", departmentMeta: result.departmentMeta });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSaving(null);
    }
  };

  const togglePair = (a: string, b: string) => {
    const next = pairSelected(a, b)
      ? links.filter(([x, y]) => !((x === a && y === b) || (x === b && y === a)))
      : normalizeDepartmentLinks([...links, [a, b]]);
    void save({ links: next }, `${a}:${b}`);
  };

  const openTeamHub = async () => {
    if (openingHub) return;
    setOpeningHub(true);
    setError("");
    try {
      const { group } = await ensureDefaultGroup({ kind: "team" });
      dispatch({ type: "groupPatched", group });
      dispatch({ type: "select", id: group.id });
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setOpeningHub(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onMouseDown={(event) => { if (event.target === event.currentTarget && saving === null) onClose(); }}
    >
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="inter-dept-title"
        className="max-h-[90vh] w-full max-w-[540px] overflow-y-auto rounded-2xl border border-hairline/50 bg-panel p-5 text-ink shadow-2xl"
        onKeyDown={(event) => {
          if (imeComposing(event.nativeEvent)) { event.stopPropagation(); return; }
          if (event.key === "Escape" && saving === null) { event.stopPropagation(); onClose(); }
        }}
      >
        <div className="mb-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Network size={18} className="text-accent" />
            <h2 id="inter-dept-title" className="text-[17px] font-semibold">{t("team.coordination.title")}</h2>
          </div>
          <button aria-label={t("team.closeDialog")} onClick={onClose} className="rounded-lg p-1.5 text-ink-secondary hover:bg-raised">
            <X size={18} />
          </button>
        </div>

        <p className="mb-4 text-[13px] leading-relaxed text-ink-secondary">{t("team.coordination.intro")}</p>

        <section className="mb-4 rounded-xl border border-hairline/50 bg-inset/50 p-3.5">
          <div id="inter-dept-reach" className="mb-2 text-[13px] font-semibold text-ink">{t("team.coordination.reachLabel")}</div>
          <div role="radiogroup" aria-labelledby="inter-dept-reach" className="space-y-1.5">
            {DEPARTMENT_REACHES.map((option) => {
              const picked = reach === option, looser = stricterReach(option, floor) !== option;
              return (
                <button
                  key={option}
                  type="button"
                  role="radio"
                  aria-checked={picked}
                  data-department-reach={option}
                  disabled={!isAdmin || saving !== null || looser}
                  onClick={() => { if (!picked) void save({ reach: option }, option); }}
                  className={cn(
                    "flex w-full items-start gap-2.5 rounded-xl border p-2.5 text-left transition-colors disabled:cursor-default",
                    looser && "opacity-50",
                    picked ? "border-accent bg-accent/10" : "border-hairline/50 bg-panel hover:bg-raised/60",
                  )}
                >
                  <span className={cn("mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border", picked ? "border-accent" : "border-hairline")}>
                    {saving === option ? <Loader2 size={10} className="animate-spin" /> : picked && <span className="size-2 rounded-full bg-accent" />}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[13px] font-medium text-ink">{t(REACH_LABEL[option])}</span>
                    <span className="mt-0.5 block text-[12px] text-ink-secondary">{t(REACH_HINT[option])}</span>
                  </span>
                </button>
              );
            })}
          </div>
          {floor && <p data-department-floor className="mt-2.5 text-[12px] text-ink-secondary">{t("team.coordination.floorNote", { choice: t(REACH_LABEL[floor]) })}</p>}
          <p className="mt-2.5 text-[12px] text-ink-tertiary">{t("team.coordination.reachNote")}</p>

          {(
            <div className="mt-3 border-t border-hairline/40 pt-3">
              <label className={cn("flex items-start gap-2.5", reach === "closed" ? "opacity-50" : "cursor-pointer")}>
                <input
                  type="checkbox"
                  data-department-bridge
                  checked={current.enabled && reach !== "closed"}
                  disabled={!isAdmin || saving !== null || reach === "closed"}
                  onChange={(event) => void save({ enabled: event.target.checked }, "bridge")}
                  className="mt-0.5 size-4 shrink-0 accent-[var(--color-accent)]"
                />
                <span>
                  <span className="block text-[13px] text-ink">{t("team.coordination.bridge")}</span>
                  <span className="mt-0.5 block text-[12px] text-ink-secondary">{t("team.coordination.bridgeHint")}</span>
                </span>
              </label>
              {current.enabled && reach !== "closed" && allPairs.length > 1 && (
                <div className="mt-2.5 pl-6.5">
                  <div className="mb-1.5 text-[12px] text-ink-secondary">{t(links.length > 0 ? "team.coordination.linksCustom" : "team.coordination.linksAll")}</div>
                  <div className="flex flex-wrap gap-1.5">
                    {allPairs.map(([a, b]) => {
                      const active = pairSelected(a, b);
                      return (
                        <button
                          key={`${a}:${b}`}
                          type="button"
                          aria-pressed={active}
                          disabled={!isAdmin || saving !== null}
                          onClick={() => togglePair(a, b)}
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] transition-colors",
                            active ? "border-accent bg-accent/15 font-medium text-accent" : "border-hairline/50 bg-panel text-ink-secondary hover:text-ink",
                          )}
                        >
                          {active && <Check size={11} />}
                          <span>{a}</span>
                          <ArrowLeftRight size={11} />
                          <span>{b}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>

        <div className="flex justify-end">
          <button
            type="button"
            disabled={openingHub}
            onClick={() => void openTeamHub()}
            className="inline-flex items-center gap-1 rounded-lg border border-hairline/50 bg-panel px-2.5 py-1 text-[11px] font-medium text-ink-secondary hover:bg-control hover:text-ink disabled:opacity-40"
          >
            {openingHub ? <Loader2 size={12} className="animate-spin" /> : <Users size={12} />}
            {t("team.coordination.openTeamHub")}
          </button>
        </div>

        {error && <p role="alert" className="mt-3 text-[13px] text-danger">{error}</p>}
      </div>
    </div>,
    document.body,
  );
}
