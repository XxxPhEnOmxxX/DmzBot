// What goes out by WhatsApp, in the thread: it hands the message to the library and says how WhatsApp answered it, which the
// library's own way of sending does not wait for.
import { generateWAMessageContent, isJidGroup, jidDecode, proto, USyncQuery, USyncUser, type WAMessageKey, type WASocket } from "baileys";

import type { LineFile, LineOrder, LineSays } from "./whatsapp-qr-link.ts";
import type { Files } from "./whatsapp-qr-media.ts";
import type { Ask } from "./whatsapp-qr-store.ts";

const ACK_MS = 20_000;
/** The messages with no answer in time whose answer is still told apart, should it come. */
const DOUBTS = 500;
/** What WhatsApp answers when the account may not start conversations, or has no quota left for it. */
const LOCKED = "463", CAPPED = "475";
const LEVELS = { NONE: 0, FIRST_WARNING: 1, SECOND_WARNING: 2, CAPPED: 2 } as const;

type How = Extract<LineSays, { say: "sent" }>["how"];
type Limits = Extract<LineSays, { say: "limits" }>;
type Cap = Awaited<ReturnType<WASocket["fetchNewChatMessageCap"]>>;

export interface OutDeps {
  socket: WASocket;
  say(what: LineSays): void;
  ask: Ask;
  files: Pick<Files, "put">;
  ackMs?: number | undefined;
}

const seconds = (value: unknown): number | null => { const at = Number(value) * 1000; return Number.isSafeInteger(at) && at > 0 ? at : null; };
const capOf = (cap: Cap): NonNullable<Limits["cap"]> => ({ level: LEVELS[cap.capping_status ?? "NONE"] ?? 0, until: seconds(cap.cycle_end_timestamp) });

export function createOut({ socket, say, ask, files, ackMs = ACK_MS }: OutDeps) {
  const answers = new Map<string, (error: string | null) => void>(), relaying = new Set<string>(), doubted = new Set<string>(), taken = new Set<string>();
  // Security: the library would give what it sent lately to whoever asks, and the core has to be asked first (`copyOf`).
  if (socket.messageRetryManager) socket.messageRetryManager.getRecentMessage = () => undefined;

  socket.ws.on("CB:ack,class:message", ({ attrs: { id, error } }: { attrs: Record<string, string | undefined> }) => {
    if (id === undefined) return;
    const answer = answers.get(id);
    if (answer) answer(error ?? null);
    else if (doubted.delete(id) && error === undefined) taken.add(id);
  });
  socket.ev.on("connection.update", ({ reachoutTimeLock: lock }) => { if (lock?.isActive) say({ say: "limits", lock: { until: lock.timeEnforcementEnds?.getTime() ?? null } }); });
  socket.ev.on("message-capping.update", (cap) => say({ say: "limits", cap: capOf(cap) }));

  async function inTime<T>(work: Promise<T>): Promise<T> {
    let timer!: NodeJS.Timeout;
    const late = new Promise<never>((_done, fail) => { timer = setTimeout(() => fail(new Error("WhatsApp did not answer in time.")), ackMs); });
    try { return await Promise.race([work, late]); } finally { clearTimeout(timer); }
  }

  /** Whether the account may not start conversations. When it cannot be told, it is taken to be so. */
  async function isLocked(): Promise<boolean> {
    let until: number | null = null;
    try {
      const lock = await inTime(socket.fetchAccountReachoutTimelock());
      if (!lock.isActive) return false;
      until = lock.timeEnforcementEnds?.getTime() ?? null;
    } catch { /* What it answered to the message stands. */ }
    say({ say: "limits", lock: { until } });
    return true;
  }
  async function tellCap(): Promise<void> {
    let until: number | null = null;
    try { ({ until } = capOf(await inTime(socket.fetchNewChatMessageCap()))); } catch { /* The same. */ }
    // Whatever level it gives: there was no quota for this one.
    say({ say: "limits", cap: { level: 2, until } });
  }

  async function sendAs(id: string, to: string, text: string, file: LineFile | undefined): Promise<How> {
    // Its answer came late, and it is there.
    if (taken.delete(id)) return "sent";
    if (relaying.has(id)) return "unknown";
    const group = isJidGroup(to);
    try { if (!group && !(await inTime(socket.getUSyncDevices([to], true, false))).length) return "gone"; } catch { return "failed"; }
    // Null: no preview, for which the library would fetch the address.
    const words = () => generateWAMessageContent({ text, linkPreview: null }, { upload: async () => { throw new Error("There is no file in it."); } });
    let message: proto.IMessage;
    try { message = file ? await files.put(id, file, text) : await words(); } catch { return "failed"; }
    await ask({ ask: "keep", sent: id, value: proto.Message.encode(message).finish() });
    const answered = new Promise<string | null>((done) => { answers.set(id, done); });
    relaying.add(id);
    const relayed = socket.relayMessage(to, message, { messageId: id, ...(group ? { useCachedGroupMetadata: true } : {}) }).finally(() => { relaying.delete(id); });
    let error: string | null;
    try { error = await inTime(Promise.race([answered, relayed.then(() => answered)])); }
    catch {
      doubted.add(id);
      if (doubted.size > DOUBTS) doubted.delete(doubted.values().next().value!);
      return "unknown";
    } finally { answers.delete(id); }
    if (error === null) return "sent";
    if (error === LOCKED) return (await isLocked()) ? "locked" : "token";
    if (error !== CAPPED) return "refused";
    await tellCap();
    return "capped";
  }

  /** Security: asked by hand, for the library's own way writes down whose each hidden id is. */
  async function whoHas(phone: string): Promise<{ id: string; name: string }[]> {
    const result = await inTime(socket.executeUSyncQuery(new USyncQuery().withLIDProtocol().withUser(new USyncUser().withId(`${phone}@s.whatsapp.net`))));
    if (!result) throw new Error("WhatsApp did not answer the question.");
    const lid = jidDecode((result.list[0] as { lid?: string } | undefined)?.lid)?.user;
    return lid ? [{ id: lid, name: "" }] : [];
  }

  return {
    async do(order: Extract<LineOrder, { do: "send" | "typing" | "read" | "limits" | "find" }>): Promise<void> {
      if (order.do === "find") return say({ say: "asked", ask: order.ask, value: await whoHas(order.phone).catch(() => null) });
      if (order.do === "send") return say({ say: "sent", id: order.id, how: await sendAs(order.id, order.to, order.text, order.file).catch((): How => "unknown") });
      // A signal that was not shown, or a limit not told, is tried again when there is a reason to.
      try {
        if (order.do === "typing") await socket.sendPresenceUpdate("composing", order.to);
        else if (order.do === "read") await socket.readMessages(order.ids.map((id) => ({ remoteJid: order.to, id, fromMe: false })));
        else say({ say: "limits", cap: capOf(await inTime(socket.fetchNewChatMessageCap())) });
      } catch { /* As above. */ }
    },
    /** What the library gives again to a device that could not read a message. */
    async copyOf({ remoteJid, id }: WAMessageKey): Promise<proto.IMessage | undefined> {
      if (!remoteJid || !id) return undefined;
      const { lidMapping } = socket.signalRepository, other = isJidGroup(remoteJid) ? null : remoteJid.endsWith("@lid") ? await lidMapping.getPNForLID(remoteJid) : await lidMapping.getLIDForPN(remoteJid, { useUSync: false });
      const answer = await ask({ ask: "copy", sent: id, who: [remoteJid, ...(other ? [other] : [])] });
      return "copy" in answer && answer.copy ? proto.Message.decode(answer.copy) : undefined;
    },
  };
}
export type Out = ReturnType<typeof createOut>;
