export function BrandTitle() {
  return (
    <span className="flex items-center gap-2.5">
      <img src="/app-icon.svg" alt="" className="size-7" />
      <span className="font-semibold">DmzBot</span>
      <span className="rounded-full border border-fd-border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-fd-muted-foreground">
        Docs
      </span>
    </span>
  );
}
