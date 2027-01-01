// The messages a service approved beforehand, on the node of a channel that starts only by one (2026-12-27-98). Who manages
// the channel turns them on; who only sees it is told how many are on. A template's text is another's: text, never markup.
import { useCallback, useEffect, useState } from "react";
import { copyText } from "@/lib/copy-text";
import { activeLocale, t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { api } from "@/state/api";
import type { ChosenTemplate, MessengerTemplateView, MessengerView } from "../../../../shared/messengers";
import { LoadFailed, Loading } from "../../LoadFailed";
import { NodeRow } from "../open/NodeRow";
import { useChannelChanges } from "./use-channel-changes";

const HEADING = "px-3 pt-2 text-[11px] font-semibold uppercase tracking-wide text-ink-secondary";
const NOTE = "text-[12px] leading-4 text-ink-secondary";
const SMALL = "ui-button ui-button-sm touch:min-h-11";

const CATEGORIES: Readonly<Record<string, LocaleKey>> = { UTILITY: "studio.templates.utility", MARKETING: "studio.templates.marketing", AUTHENTICATION: "studio.templates.authentication" };
const STATES: Readonly<Record<string, LocaleKey>> = {
  PENDING: "studio.templates.out.pending", REJECTED: "studio.templates.out.rejected", PAUSED: "studio.templates.out.paused", DISABLED: "studio.templates.out.disabled",
};

type Read = { templates: MessengerTemplateView[] } | { count: number };
const keyOf = ({ name, language }: { name: string; language: string }) => `${language}/${name}`;
const chosenOf = ({ name, language, mark, category, reminder }: MessengerTemplateView): ChosenTemplate => ({ name, language, mark, category, reminder });

/** The language by its name, in the screen's language; a code nobody knows stays as it came. */
function languageName(code: string): string {
  try {
    const name = new Intl.DisplayNames([activeLocale()], { type: "language", languageDisplay: "standard", fallback: "none" }).of(code.replaceAll("_", "-"));
    return name ? name[0]!.toLocaleUpperCase(activeLocale()) + name.slice(1) : code;
  } catch {
    return code;
  }
}

/** How it stands, as one line. */
function said(template: MessengerTemplateView): string {
  if (template.usable === "state") return t(STATES[template.state] ?? "studio.templates.out.other");
  if (template.usable === "unsupported") return t("studio.templates.unsupported");
  if (template.changed) return t("studio.templates.changed");
  return t(template.saysStop ? "studio.templates.firstContact" : "studio.templates.notFirstContact");
}

export function ChannelTemplates({ channel, hold, changed }: { channel: MessengerView; hold: () => () => void; changed: () => void }) {
  const [read, setRead] = useState<Read | null>(null), [failed, setFailed] = useState(false), [tries, setTries] = useState(0);
  const again = useCallback(() => { setFailed(false); setTries((now) => now + 1); }, []);
  const [open, setOpen] = useState<string | null>(null), [copied, setCopied] = useState(false);
  const { change, under, busy } = useChannelChanges({ hold, changed: () => { again(); changed(); } });

  useEffect(() => {
    let left = false;
    api<Read>(`/api/messengers/${channel.id}/templates`).then((now) => { if (!left) { setRead(now); setFailed(false); } }, () => { if (!left) setFailed(true); });
    return () => { left = true; };
  }, [channel.id, channel.revision, channel.manages, tries]);

  const list = read && "templates" in read ? read.templates : null;
  const title = t("studio.channels.changingChannel", { channel: channel.name });
  /** The whole choice after one of them changed: the server is told all that stay on. */
  const choose = (at: string, next: (one: MessengerTemplateView) => ChosenTemplate | null) =>
    change(at, { op: "set_channel_templates", channel: channel.id, revision: channel.revision, templates: (list ?? []).flatMap((one) => next(one) ?? []) });

  const row = (template: MessengerTemplateView) => {
    const key = keyOf(template), at = `template/${key}`, usable = template.usable === true;
    const category = t(CATEGORIES[template.category] ?? "studio.templates.marketing");
    const turn = () => {
      if (!template.on) setOpen(key);
      choose(at, (one) => (keyOf(one) === key ? (template.on ? null : chosenOf(one)) : one.on ? chosenOf(one) : null));
    };
    return <NodeRow key={key} data-template={template.name} name={template.name} out={!usable} onOpen={() => { setCopied(false); setOpen(open === key ? null : key); }}
      note={<>{category} · {languageName(template.language)}<br />{said(template)}{template.reminder && <><br />{t("studio.templates.usedFor")}</>}</>}
      toggle={usable ? { on: template.on, label: t("studio.templates.use", { name: template.name }), busy, onClick: turn } : undefined}
      below={<>
        {open === key && <div className="mt-2 text-[12px] leading-4">
          <p className="whitespace-pre-wrap break-words rounded-lg bg-inset p-2"><bdi>{template.text}</bdi></p>
          {template.category !== "UTILITY" && <p className={`mt-1 ${NOTE}`}>{t("studio.templates.marketingCounts")}</p>}
          {usable && !template.saysStop && <p className={`mt-2 ${NOTE}`}>{t("studio.templates.addStop", { text: t("studio.templates.stopText") })}
            <button type="button" className={`mt-1 block ${SMALL}`} onClick={() => void copyText(t("studio.templates.stopText")).then(() => setCopied(true))}>{t(copied ? "studio.templates.copied" : "common.copy")}</button></p>}
          {template.on && !template.reminder && template.fields.length === 0 && <p className="mt-2">
            <button type="button" className={SMALL} disabled={busy} onClick={() => choose(at, (one) => (one.on ? { ...chosenOf(one), reminder: keyOf(one) === key } : null))}>{t("studio.templates.makeReminder")}</button></p>}
        </div>}
        {under(at, title)}
      </>} />;
  };

  const count = list ? list.length : read && "count" in read ? read.count : null;
  return <section aria-labelledby={`templates-${channel.id}`} className="border-t border-hairline">
    <h3 id={`templates-${channel.id}`} className={HEADING}>{channel.manages ? t("studio.templates.title", { count: count ?? "…" }) : t("studio.templates.heading")}</h3>
    {failed ? <LoadFailed onRetry={again} className="p-3" /> : !read ? <Loading className="p-3" />
      : !list ? <p className="px-3 py-2 text-[13px]">{t("studio.templates.count", { count: count! })}</p>
      : !list.length ? <p className="px-3 py-2 text-[13px] text-ink-secondary">{t("studio.templates.none")}</p>
      : <ul className="max-h-[50dvh] divide-y divide-hairline overflow-y-auto">{list.map(row)}</ul>}
  </section>;
}
