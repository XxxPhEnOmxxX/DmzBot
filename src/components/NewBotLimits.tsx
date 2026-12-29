import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { ApprovalMode } from "../../shared/approval-mode";
import { BOT_PROFILE_LIMITS } from "../../shared/bot-profile";
import { useKeepFocusInside, useModalDialog } from "@/hooks/use-modal-dialog";
import { t } from "@/lib/i18n";
import { setNewBotLimitsAsker, type MakeLimitedBot } from "@/lib/new-bot";
import { lessSettings, NO_LESS, startingApps, startingLevels, startingServers, type NewBotLess, type NewBotStart } from "@/lib/new-bot-limits";
import { api } from "@/state/store";
import { AppLevel } from "./bot-settings/AppLimits";
import { LoadFailed, Loading } from "./LoadFailed";
import { Select } from "./Select";
import { ServiceIcon } from "./ServiceIcon";
import { Switch } from "./SettingsPrimitives";
import { TextField } from "./TextField";

/** Where "New bot with limits…" asks, mounted with the app. */
export function NewBotLimitsHost() {
  const [asking, setAsking] = useState<{ create: MakeLimitedBot; done: () => void } | null>(null);
  useEffect(() => {
    let done = () => {};
    setNewBotLimitsAsker((create) => new Promise<void>((resolve) => {
      done = () => { setAsking(null); resolve(); };
      setAsking({ create, done });
    }));
    return () => { setNewBotLimitsAsker(null); done(); };
  }, []);
  return asking && <NewBotLimits create={asking.create} onClose={asking.done} />;
}

const row = "flex min-h-9 items-center gap-3 text-[14px]";

function Group({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return <section aria-labelledby={id} className="mt-5">
    <h3 id={id} className="mb-1 text-[12px] font-medium text-ink-secondary">{title}</h3>
    {children}
  </section>;
}

/** The bot's name and how much less than usual it gets, before it exists: whoever makes it here cannot open it afterwards. */
function NewBotLimits({ create, onClose }: { create: MakeLimitedBot; onClose: () => void }) {
  const own = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null), making = useRef(false), title = useId();
  const [start, setStart] = useState<NewBotStart | "loading" | "failed">("loading"), [name, setName] = useState(""), [less, setLess] = useState<NewBotLess>(NO_LESS);
  const [saving, setSaving] = useState(false), [refused, setRefused] = useState<string | null>(null);
  // While the bot is being made the window stays, to say it if that fails.
  const close = () => { if (!making.current) onClose(); };
  useModalDialog(own, close);
  useKeepFocusInside(own);
  useEffect(() => input.current?.focus(), []);
  const read = useCallback(() => {
    setStart("loading");
    return api<NewBotStart>("/api/new-bot").then(setStart, () => setStart("failed"));
  }, []);
  useEffect(() => void read(), [read]);

  const known = typeof start === "object" ? start : null, ready = known !== null && name.trim() !== "" && !saving;
  const submit = async () => {
    if (!known || !ready || making.current) return;
    making.current = true;
    setSaving(true);
    setRefused(null);
    try {
      await create({ name: name.trim(), settings: lessSettings(known, less) });
      onClose();
    } catch (cause) {
      setRefused(t("newBot.failed", { error: cause instanceof Error ? cause.message : String(cause) }));
      // The default may have changed since it was read; what was chosen is kept over the new one.
      await read();
    } finally {
      making.current = false;
      setSaving(false);
    }
  };

  return createPortal(<div className="ui-scrim fixed inset-0 z-50 flex items-center justify-center p-4 motion-reduce:animate-none" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
    <div ref={own} data-new-bot-limits-window role="dialog" aria-modal="true" aria-labelledby={title} tabIndex={-1} className="ui-modal w-full max-w-[480px] text-ink outline-none">
      <form className="flex max-h-[min(720px,calc(100dvh-2rem))] flex-col" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        <h2 id={title} className="shrink-0 px-5 pb-3 pt-5 text-[17px] font-semibold">{t("newBot.limits.title")}</h2>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-1">
          <TextField ref={input} label={t("botSettings.simple.name")} value={name} maxLength={BOT_PROFILE_LIMITS.name} autoComplete="off" onChange={setName} />
          {start === "loading" && <Loading className="mt-5" />}
          {start === "failed" && <LoadFailed className="mt-5" onRetry={() => void read()} />}
          {known && <Choices start={known} less={less} onChange={setLess} />}
        </div>
        <div className="shrink-0 px-5 pb-5 pt-3">
          <p className="text-[13px] text-ink-secondary">{t("newBot.limits.notice")}</p>
          {refused && <p role="alert" className="mt-2 text-[13px] text-danger">{refused}</p>}
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" disabled={saving} onClick={close} className="ui-button ui-button-md rounded-full px-4">{t("common.cancel")}</button>
            <button type="submit" disabled={!ready} className="ui-button ui-button-md ui-button-primary rounded-full px-4">{t("newBot.create")}</button>
          </div>
        </div>
      </form>
    </div>
  </div>, document.body);
}

function Choices({ start, less, onChange }: { start: NewBotStart; less: NewBotLess; onChange: (less: NewBotLess) => void }) {
  const { normal, options } = startingLevels(start), apps = startingApps(start), servers = startingServers(start), noComputer = start.limits.computer === "off";
  const level = options.find(({ mode }) => mode === less.level) ?? options.find(({ mode }) => mode === normal)!;
  return <>
    <Group title={t("permissions.approval.title")}>
      <Select data-limit-level className="w-full" size="sm" aria-label={t("permissions.approval.title")} value={level.mode} onChange={(event) => onChange({ ...less, level: event.target.value as ApprovalMode })}>
        {options.map(({ mode, label }) => <option key={mode} value={mode}>{mode === normal ? t("newBot.limits.default", { level: label }) : label}</option>)}
      </Select>
      <p className="mt-1 text-[12px] leading-4 text-ink-secondary">{level.description}</p>
    </Group>
    <div className={`${row} mt-4`}>
      <span className="min-w-0 flex-1">{t("newBot.limits.computer")}
        {noComputer && <span className="block text-[12px] leading-4 text-ink-secondary">{t("newBot.limits.computerOff")}</span>}
      </span>
      <Switch checked={!noComputer && !less.noComputer} disabled={noComputer} aria-label={t("newBot.limits.computer")} onClick={() => onChange({ ...less, noComputer: !less.noComputer })} />
    </div>
    <Group title={t("apps.title")}>
      {!apps.length && <p className="text-[13px] text-ink-secondary">{t("newBot.limits.noApps")}</p>}
      <ul>{apps.map(({ slug, label, domain, level: most }) => <li key={slug} data-limit-app={slug} className={`${row} flex-wrap gap-y-1 py-1`}>
        <ServiceIcon card={{ logo: null, domain, label }} className="size-6 shrink-0 rounded-md text-[11px]" />
        {/* On a narrow screen the levels go under the name, which is read whole. */}
        <span className="min-w-[9rem] flex-1 break-words">{label}</span>
        <AppLevel app={label} lessOnly={most === "read"} value={Object.hasOwn(less.apps, slug) ? less.apps[slug]! : most} onChange={(next) => onChange({ ...less, apps: { ...less.apps, [slug]: next } })} />
      </li>)}</ul>
    </Group>
    {servers.length > 0 && <Group title={t("apps.filter.mcp")}>
      <ul>{servers.map((server) => { const on = !less.serversOff.includes(server); return <li key={server} className={row}>
        <span className="min-w-0 flex-1 truncate">{server}</span>
        <Switch checked={on} aria-label={t("botAccess.mcpAllow", { name: server })} onClick={() => onChange({ ...less, serversOff: on ? [...less.serversOff, server] : less.serversOff.filter((one) => one !== server) })} />
      </li>; })}</ul>
    </Group>}
  </>;
}
