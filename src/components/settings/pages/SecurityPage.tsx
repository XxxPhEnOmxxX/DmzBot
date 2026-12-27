// Settings → Security (server mode): public links and the agents from outside (with server.manage), who is asked for a code, which invitations are accepted and the mail server (with
// security.manage), and the agents' internet access and the released internal addresses (with agents.network).
import { useCallback, useEffect, useState, type FormEvent } from "react";

import { AgentLinkSettings } from "@/components/settings/AgentLinkSettings";
import { ExternalAgentsSection } from "@/components/settings/external-agents/ExternalAgentsSection";
import { AgentNetworkSection } from "@/components/settings/agent-network/AgentNetworkSection";
import { PublicLinkSettings } from "@/components/public-links/PublicLinkSettings";
import { InternalAddresses } from "@/components/settings/InternalAddresses";
import { LoadFailed, Loading } from "@/components/LoadFailed";
import { SettingsGroup } from "@/components/SettingsPrimitives";
import { TextField } from "@/components/TextField";
import { t } from "@/lib/i18n";
import { useCan, useServerGrants } from "@/lib/use-permission";
import type { PolicyResponse, SmtpResponse, SmtpSettingsInput } from "../../../../shared/identity/types";
import { identityGet, identityPatch, identityPost, identityPut } from "@/identity/identity-api";
import { Panel } from "@/identity/Panel";
import { useReauth } from "@/identity/ReauthDialog";
import { SmtpForm } from "@/identity/SmtpForm";

const smallButton = "ui-button ui-button-md rounded-full";

function Policy({ ask }: { ask: ReturnType<typeof useReauth>["ask"] }) {
  const [policy, setPolicy] = useState<PolicyResponse | null>(null);
  const [domain, setDomain] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    setFailed(false);
    const result = await identityGet<PolicyResponse>("/api/identity/policy");
    if (result.ok) { setPolicy(result.data); setDomain(result.data.inviteDomain ?? ""); } else setFailed(true);
  }, []);
  useEffect(() => { void load(); }, [load]);
  async function patch(change: Partial<PolicyResponse>) {
    setError(null); setSaved(false);
    const result = await ask(() => identityPatch<PolicyResponse>("/api/identity/policy", change));
    if (!result.ok) { setError(result.refusal.message); return; }
    setPolicy(result.data); setDomain(result.data.inviteDomain ?? ""); setSaved(true);
  }
  const submit = (event: FormEvent) => { event.preventDefault(); void patch({ inviteDomain: domain.trim() ? domain.trim() : null }); };
  return (
    <SettingsGroup label={t("identity.security.policy")} block="policy">
      <Panel>
      {failed ? <LoadFailed onRetry={() => void load()} /> : !policy && <Loading data-policy-loading="" />}
      <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
        <TextField label={t("identity.security.domain")} value={domain} onChange={setDomain} help={t("identity.security.domainHelp")} error={error} disabled={!policy} />
        <div className="flex items-center gap-3">
          <button type="submit" disabled={!policy} className={`${smallButton} ui-button-primary`}>{t("common.save")}</button>
          {saved && <span role="status" className="text-[12px] text-ink-secondary">{t("identity.people.saved")}</span>}
        </div>
      </form>
      </Panel>
    </SettingsGroup>
  );
}

function statusText(smtp: SmtpResponse): string {
  if (smtp.lastError) return t("identity.security.mailFailed", { reason: smtp.lastError });
  if (smtp.lastSentAt) return t("identity.security.mailSent", { date: new Date(smtp.lastSentAt).toLocaleString() });
  return smtp.configured ? t("identity.security.mailReady") : t("identity.security.mailNone");
}

function MailServer({ ask }: { ask: ReturnType<typeof useReauth>["ask"] }) {
  const [smtp, setSmtp] = useState<SmtpResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    setFailed(false);
    const result = await identityGet<SmtpResponse>("/api/identity/smtp");
    if (result.ok) setSmtp(result.data); else setFailed(true);
  }, []);
  useEffect(() => { void load(); }, [load]);
  async function save(settings: SmtpSettingsInput) {
    setBusy(true); setMessage(null);
    const result = await ask(() => identityPut<SmtpResponse>("/api/identity/smtp", settings));
    setBusy(false);
    if (!result.ok) { setMessage({ text: result.refusal.detail ?? result.refusal.message, error: true }); return; }
    setSmtp(result.data); setMessage({ text: t("identity.people.saved"), error: false });
  }
  async function test() {
    setBusy(true); setMessage(null);
    const result = await identityPost("/api/identity/smtp/test");
    setBusy(false);
    setMessage(result.ok ? { text: t("identity.security.testSent"), error: false } : { text: result.refusal.detail ?? result.refusal.message, error: true });
    await load();
  }
  const env = smtp?.source === "env";
  return (
    <SettingsGroup label={t("identity.security.mailServer")} block="mail-server" description={env ? t("identity.security.mailEnv") : undefined}>
      {failed ? <Panel><LoadFailed onRetry={() => void load()} /></Panel> : !smtp && <Panel><Loading data-mail-loading="" /></Panel>}
      {smtp && (
        <Panel>
          <p data-mail-status="" className="text-[13px] text-ink-secondary">{statusText(smtp)}</p>
          <SmtpForm saved={smtp.settings} readOnly={env} busy={busy} error={message?.error ? message.text : null} submitLabel={t("common.save")}
            onSubmit={(settings) => void save(settings)}
            extra={<button type="button" disabled={busy || !smtp.configured} className={smallButton} onClick={() => void test()}>{t("identity.security.sendTest")}</button>} />
          {message && !message.error && <p role="status" className="text-[12px] text-ink-secondary">{message.text}</p>}
        </Panel>
      )}
    </SettingsGroup>
  );
}

export function SecurityPage() {
  const { ask, dialog } = useReauth();
  const security = useCan("security.manage") === true;
  const network = useServerGrants("agents.network");
  const server = useServerGrants("server.manage");
  const bots = useServerGrants("bots.manage");
  return <>{security && <><Policy ask={ask} /><MailServer ask={ask} /></>}{network && <><AgentNetworkSection /><InternalAddresses /></>}{server && <><PublicLinkSettings /><ExternalAgentsSection /></>}{bots && <AgentLinkSettings />}{dialog}</>;
}
