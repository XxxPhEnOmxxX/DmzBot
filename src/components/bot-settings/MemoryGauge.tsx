// How much of MEMORY.md a bot loads.
import { cn } from "@/lib/cn";
import { capacityStatus, formatBytes, type MemoryCapacity } from "@/lib/memory";
import { t } from "@/lib/i18n";

export function MemoryGauge({ index }: { index: MemoryCapacity }) {
  const status = capacityStatus(index);
  const fill = status.level === "over" ? "bg-danger" : status.level === "near" ? "bg-warning" : "bg-accent";
  return (
    <div className={cn("min-w-0 rounded-xl p-4", status.level === "over" ? "border border-danger/30 bg-danger/10" : "bg-card")}>
      <div className="flex min-w-0 flex-col gap-1 text-[13px]">
        <span className="font-medium text-ink">{t("memory.capacity.title")}</span>
        <span className={cn("text-[12px] leading-snug", status.level === "over" ? "text-danger" : "text-ink-secondary")}>
          {t("memory.capacity.summary", { lines: index.lines, maxLines: index.maxLines, bytes: formatBytes(index.bytes), maxBytes: formatBytes(index.maxBytes) })}
        </span>
      </div>
      {/* One label column as wide as the longer label, so a long word never clips and both bars start together. */}
      <div className="mt-2 grid grid-cols-[auto_1fr] items-center gap-x-2 gap-y-2 text-[12px] text-ink-secondary">
        <GaugeBar label={t("memory.capacity.lines")} share={status.lineShare} fill={fill} />
        <GaugeBar label={t("memory.capacity.size")} share={status.byteShare} fill={fill} />
      </div>
      <p className={cn("mt-2 text-[13px] leading-relaxed", status.level === "over" ? "text-danger" : "text-ink-secondary")}>
        {status.warning ?? t("memory.capacity.sentence", { lines: index.lines, maxLines: index.maxLines, bytes: formatBytes(index.bytes), maxBytes: formatBytes(index.maxBytes), maxLoaded: index.maxLines })}
      </p>
      {status.warning && <p className="mt-1 text-[12px] leading-relaxed text-ink-secondary">{t("memory.capacity.sentence", { lines: index.lines, maxLines: index.maxLines, bytes: formatBytes(index.bytes), maxBytes: formatBytes(index.maxBytes), maxLoaded: index.maxLines })}</p>}
    </div>
  );
}

function GaugeBar({ label, share, fill }: { label: string; share: number; fill: string }) {
  const width = `${Math.min(100, Math.round(share * 100))}%`;
  return (
    <>
      <span>{label}</span>
      <div
        className="h-1.5 overflow-hidden rounded-full bg-inset"
        role="meter"
        aria-label={t("memory.capacity.used", { label })}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.min(100, Math.round(share * 100))}
      >
        <div className={cn("h-full rounded-full", fill)} style={{ width }} />
      </div>
    </>
  );
}
