// Dev-only: the Email card a server shows each person, against made-up answers, served at /email-card-preview.html; not in
// the packaged app. Every request is answered here.
// ?state=out|connected|off|checking|legacy&skin=midnight|daylight&lang=pt-br
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import type { EmailStatus } from "../shared/email";
import { EmailCard } from "./components/EmailCard";
import { setLocale } from "./lib/i18n";
import { SKIN_IDS, wearSkin, type SkinId } from "./lib/skins";
import "./styles.css";

const params = new URLSearchParams(location.search);
const out: EmailStatus = { state: "signed-out", accounts: [], own: true };
const STATUS: Record<string, EmailStatus> = {
  out,
  connected: { state: "connected", own: true, accounts: [{ address: "maya@shop.example", imapHost: "imap.shop.example", smtpHost: "smtp.shop.example", smtpPort: 465, smtpSecurity: "tls", connectedAt: "2026-12-17T12:00:00.000Z" }] },
  off: { state: "unavailable", accounts: [], own: true, reasonKey: "serverError.connections.unavailable" },
  checking: { state: "unavailable", accounts: [], own: true, reasonKey: "serverError.connections.checking" },
  legacy: { ...out, legacy: true },
};
window.fetch = async () => new Response(JSON.stringify(STATUS[params.get("state") ?? "out"] ?? out), { headers: { "content-type": "application/json" } });

const skin = params.get("skin") as SkinId;
wearSkin(SKIN_IDS.includes(skin) ? skin : "midnight");
setLocale(params.get("lang") ?? "en");
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <div className="min-h-screen bg-app p-4 text-ink">
      <div className="mx-auto max-w-[640px]"><EmailCard /></div>
    </div>
  </StrictMode>,
);
