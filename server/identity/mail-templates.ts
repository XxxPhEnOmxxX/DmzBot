// The fifteen e-mails of server mode, in Portuguese (Brazil) and English, as plain text and simple HTML. A code is only
// ever in a body, and no link carries a code or a password.

export const MAIL_KINDS = [
  "code", "invite", "password-reset", "admin-reset-notice", "locked", "new-device",
  "password-changed", "email-changed", "email-confirm", "token-created", "reset-done", "smtp-changed",
  "messenger-code", "messenger-invite", "messenger-linked",
] as const;
export type MailKind = (typeof MAIL_KINDS)[number];

export interface MailValues {
  /** Who reads it; may be empty, as for someone invited. */
  name: string;
  serverName: string;
  /** The page to open, its one-use token in the fragment. */
  link?: string;
  code?: string;
  /** Another person or thing the message is about: the admin, the new address, the token's name. */
  other?: string;
  days?: number;
  browser?: string;
  place?: string;
  at?: string;
  /** The channel people talk to bots through. */
  channel?: string;
}

interface Written {
  subject: string;
  paragraphs: string[];
  /** The button, for a message that has a link. */
  action?: string;
}

type Writer = (v: Required<MailValues>) => Written;

const PT: Record<MailKind, Writer> = {
  code: (v) => ({ subject: `Seu código de acesso a ${v.serverName}`, paragraphs: [`Seu código de verificação é ${v.code}.`, "Ele vale por 10 minutos e funciona uma vez. Se você não tentou entrar, troque sua senha."] }),
  invite: (v) => ({ subject: `Convite para ${v.serverName}`, paragraphs: [`${v.other} convidou você para ${v.serverName}.`, "O link vale por 72 horas e funciona uma vez."], action: "Criar minha conta" }),
  "password-reset": (v) => ({ subject: `Redefinir sua senha em ${v.serverName}`, paragraphs: ["Pediram uma senha nova para a sua conta. O link vale por 30 minutos e funciona uma vez.", "Se não foi você, ignore esta mensagem: a senha continua a mesma."], action: "Redefinir senha" }),
  "admin-reset-notice": (v) => ({ subject: `Senha de administrador em ${v.serverName}`, paragraphs: ["Pediram uma senha nova para a sua conta, mas a senha de um administrador não se redefine por e-mail.", "Peça a outro administrador ou ao responsável pelo servidor. Se não foi você, ignore esta mensagem."] }),
  locked: (v) => ({ subject: `Sua conta em ${v.serverName} foi bloqueada`, paragraphs: ["Houve muitas tentativas de entrada com senha errada, e a conta ficou bloqueada por 15 minutos.", "Para desbloquear agora, sem trocar a senha, use o link. Ele vale por 15 minutos."], action: "Desbloquear minha conta" }),
  "new-device": (v) => ({ subject: `Entrada em um dispositivo novo em ${v.serverName}`, paragraphs: [`Sua conta entrou em um dispositivo novo: ${v.browser}, a partir de ${v.place}, em ${v.at}.`, "Se foi você, nada precisa ser feito. Se não foi, redefina sua senha."], action: "Não fui eu" }),
  "password-changed": (v) => ({ subject: `Sua senha em ${v.serverName} foi alterada`, paragraphs: ["A senha da sua conta foi alterada.", "Se não foi você, fale com um administrador agora."] }),
  "email-changed": (v) => ({ subject: `O e-mail da sua conta em ${v.serverName} mudou`, paragraphs: [`A sua conta passou a usar o endereço ${v.other}.`, "Se não foi você, fale com um administrador agora."] }),
  "email-confirm": (v) => ({ subject: `Confirme seu novo e-mail em ${v.serverName}`, paragraphs: ["Confirme que este endereço é seu. O link vale por 30 minutos e funciona uma vez.", "Se você não pediu a troca, ignore esta mensagem."], action: "Confirmar e-mail" }),
  "token-created": (v) => ({ subject: `Token de script criado em ${v.serverName}`, paragraphs: [`O token “${v.other}” foi criado na sua conta e vale por ${v.days} dias.`, "Se não foi você, revogue o token em Minha conta e troque sua senha."] }),
  "reset-done": (v) => ({ subject: `Uma senha foi redefinida em ${v.serverName}`, paragraphs: [`A senha de ${v.other} foi redefinida por um link de recuperação.`, "As sessões e os tokens dessa conta foram encerrados."] }),
  "smtp-changed": (v) => ({ subject: `O servidor de e-mail de ${v.serverName} mudou`, paragraphs: [`${v.other} alterou a configuração de e-mail (SMTP) do servidor.`, "Se isso não era esperado, confira em Segurança."] }),
  "messenger-code": (v) => ({ subject: `Confirme seu e-mail em ${v.serverName}`, paragraphs: [`Para vincular seu mensageiro, digite este código na tela: ${v.code}.`, "Ele vale por 10 minutos e funciona uma vez. Se você não pediu o vínculo, troque sua senha."] }),
  "messenger-invite": (v) => ({ subject: `Converse pelo canal ${v.channel} em ${v.serverName}`, paragraphs: [`${v.other} convidou você para conversar com os bots de ${v.serverName} pelo canal ${v.channel}.`, "Abra o link no celular e envie a mensagem: depois entre no DmzBot pela web e confirme que a conta é sua. Você tem 24 horas para confirmar. O link é só seu, vale por 72 horas e funciona uma vez. Não o encaminhe."], action: "Abrir a conversa" }),
  "messenger-linked": (v) => ({ subject: `Um mensageiro foi vinculado à sua conta em ${v.serverName}`, paragraphs: [`Uma conta de mensageiro foi vinculada a você pelo canal ${v.channel}. O que ela enviar vale como se fosse você.`, "Se não foi você, desfaça o vínculo em Minha conta e fale com um administrador."] }),
};

const EN: Record<MailKind, Writer> = {
  code: (v) => ({ subject: `Your sign-in code for ${v.serverName}`, paragraphs: [`Your verification code is ${v.code}.`, "It works once, for the next 10 minutes. If you did not try to sign in, change your password."] }),
  invite: (v) => ({ subject: `You are invited to ${v.serverName}`, paragraphs: [`${v.other} invited you to ${v.serverName}.`, "The link works once, for 72 hours."], action: "Create my account" }),
  "password-reset": (v) => ({ subject: `Reset your password on ${v.serverName}`, paragraphs: ["A new password was asked for your account. The link works once, for 30 minutes.", "If it was not you, ignore this message: your password stays as it is."], action: "Reset password" }),
  "admin-reset-notice": (v) => ({ subject: `Administrator password on ${v.serverName}`, paragraphs: ["A new password was asked for your account, but an administrator's password is not reset by e-mail.", "Ask another administrator or whoever runs the server. If it was not you, ignore this message."] }),
  locked: (v) => ({ subject: `Your account on ${v.serverName} is locked`, paragraphs: ["There were too many sign-in attempts with a wrong password, so the account is locked for 15 minutes.", "To unlock it now, without changing the password, use the link. It works for 15 minutes."], action: "Unlock my account" }),
  "new-device": (v) => ({ subject: `New device sign-in on ${v.serverName}`, paragraphs: [`Your account signed in on a new device: ${v.browser}, from ${v.place}, at ${v.at}.`, "If it was you, there is nothing to do. If it was not, reset your password."], action: "It was not me" }),
  "password-changed": (v) => ({ subject: `Your password on ${v.serverName} changed`, paragraphs: ["The password of your account was changed.", "If it was not you, tell an administrator now."] }),
  "email-changed": (v) => ({ subject: `The e-mail of your account on ${v.serverName} changed`, paragraphs: [`Your account now uses the address ${v.other}.`, "If it was not you, tell an administrator now."] }),
  "email-confirm": (v) => ({ subject: `Confirm your new e-mail on ${v.serverName}`, paragraphs: ["Confirm that this address is yours. The link works once, for 30 minutes.", "If you did not ask for the change, ignore this message."], action: "Confirm e-mail" }),
  "token-created": (v) => ({ subject: `Script token created on ${v.serverName}`, paragraphs: [`The token “${v.other}” was created on your account and works for ${v.days} days.`, "If it was not you, revoke it under My account and change your password."] }),
  "reset-done": (v) => ({ subject: `A password was reset on ${v.serverName}`, paragraphs: [`The password of ${v.other} was reset with a recovery link.`, "That account's sessions and tokens were ended."] }),
  "smtp-changed": (v) => ({ subject: `The mail server of ${v.serverName} changed`, paragraphs: [`${v.other} changed the server's e-mail (SMTP) settings.`, "If you did not expect this, check under Security."] }),
  "messenger-code": (v) => ({ subject: `Confirm your e-mail on ${v.serverName}`, paragraphs: [`To link your messenger, type this code on the screen: ${v.code}.`, "It works once, for the next 10 minutes. If you did not ask for the link, change your password."] }),
  "messenger-invite": (v) => ({ subject: `Talk through the channel ${v.channel} on ${v.serverName}`, paragraphs: [`${v.other} invited you to talk to the bots of ${v.serverName} through the channel ${v.channel}.`, "Open the link on your phone and send the message: then sign in to DmzBot on the web and confirm that the account is yours. You have 24 hours to confirm. The link is yours alone and works once, for 72 hours. Do not forward it."], action: "Open the conversation" }),
  "messenger-linked": (v) => ({ subject: `A messenger was linked to your account on ${v.serverName}`, paragraphs: [`A messenger account was linked to you through the channel ${v.channel}. What it sends counts as you.`, "If it was not you, undo the link under My account and tell an administrator."] }),
};

const ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (character) => ENTITIES[character]!);

/** `language` is the reader's app language; every one but Portuguese reads English. */
export function renderMail(kind: MailKind, language: string | undefined, values: MailValues): { subject: string; text: string; html: string } {
  const portuguese = language?.toLowerCase().startsWith("pt") ?? false;
  const filled: Required<MailValues> = { link: "", code: "", other: "", days: 0, browser: "", place: "", at: "", channel: "", ...values };
  const written = (portuguese ? PT : EN)[kind](filled);
  const greeting = portuguese ? (filled.name ? `Olá, ${filled.name}.` : "Olá.") : (filled.name ? `Hello, ${filled.name}.` : "Hello.");
  const paragraphs = [greeting, ...written.paragraphs];
  const link = written.action ? filled.link : "";
  const signature = `MegaDmz · ${filled.serverName}`;
  const text = [...paragraphs, ...(link ? [`${written.action}:\n${link}`] : []), signature].join("\n\n");
  const button = link ? `<p><a href="${escapeHtml(link)}">${escapeHtml(written.action!)}</a></p>` : "";
  const html = `<!doctype html><html lang="${portuguese ? "pt-BR" : "en"}"><body style="margin:0;padding:24px;font-family:Arial,sans-serif;color:#1a1d24">`
    + `<p style="font-weight:700;font-size:18px">MegaDmz</p>${paragraphs.map((line) => `<p>${escapeHtml(line)}</p>`).join("")}${button}`
    + `<p style="color:#6b7280;font-size:12px">${escapeHtml(signature)}</p></body></html>`;
  return { subject: written.subject, text: `${text}\n`, html };
}
