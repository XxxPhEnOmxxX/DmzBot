// The reference phone: dials a route with Node's built-in WebSocket client and returns an open session. Used by the
// interop and integration tests, and by a desktop reaching another desktop.
import { E2ESession, SEND_BUFFER_HIGH, SessionClosed, type RecordTransport } from "./session.ts";
import { HANDSHAKE_DEADLINE_MS, type KeyPair, type TransportByte } from "./noise.ts";

export const DIRECT_PROTOCOL = "dmz-e2e.v1";
const DRAIN_POLL_MS = 5;

export interface DialOptions {
  /** `ws://host:port/v1/e2e`, for Wi-Fi and Tailscale. */
  url: string;
  transportByte: TransportByte;
  remoteStatic: Uint8Array;
  psk: Uint8Array;
  app: string;
  timeoutMs?: number;
  /** Test-only. */
  ephemeral?: KeyPair;
  pingIntervalMs?: number;
  pingTimeoutMs?: number;
}

/** Codes a WebSocket client may send; any other closes without one. */
const sendable = (code: number) => code === 1000 || (code >= 3000 && code <= 4999);

/** A built-in WebSocket client as a record transport. */
export function webSocketTransport(socket: WebSocket): RecordTransport {
  return {
    send: (message) => socket.send(message),
    close: (code, reason) => (sendable(code) ? socket.close(code, reason) : socket.close()),
    get bufferedAmount() {
      return socket.bufferedAmount;
    },
    // The built-in client has no drain event.
    onceDrained(listener) {
      const check = () => {
        if (socket.readyState !== WebSocket.OPEN) {
          // A closing socket never drains. Answer on a later turn: calling back
          // synchronously lets the queued writer re-enter here and recurse until the
          // stack overflows, and the close event needs a turn to arrive too.
          setTimeout(listener, DRAIN_POLL_MS);
          return;
        }
        if (socket.bufferedAmount <= SEND_BUFFER_HIGH / 4) listener();
        else setTimeout(check, DRAIN_POLL_MS);
      };
      check();
    },
  };
}

/** Rejects with SessionClosed (the close code, e.g. 4001) or a NoiseError (a hard stop). */
export function dial(options: DialOptions): Promise<E2ESession<never>> {
  const socket = new WebSocket(options.url, [DIRECT_PROTOCOL]);
  socket.binaryType = "arraybuffer";
  const transport = webSocketTransport(socket);
  return new Promise((resolve, reject) => {
    let session: E2ESession<never> | null = null;
    const timer = setTimeout(() => {
      reject(new SessionClosed(4002));
      socket.close();
    }, options.timeoutMs ?? HANDSHAKE_DEADLINE_MS);
    const start = () => {
      session = E2ESession.phone({ ...options, transport });
      session.ready.then(
        () => {
          clearTimeout(timer);
          resolve(session as E2ESession<never>);
        },
        (error: Error) => {
          clearTimeout(timer);
          reject(error);
        },
      );
    };
    socket.onopen = start;
    socket.onmessage = (event: MessageEvent) => {
      const binary = typeof event.data !== "string";
      const data = binary ? new Uint8Array(event.data as ArrayBuffer) : Buffer.from(event.data as string, "utf8");
      session?.receive(data, binary);
    };
    socket.onclose = (event: CloseEvent) => {
      clearTimeout(timer);
      if (session) session.transportClosed(event.code);
      else reject(new SessionClosed(event.code));
    };
    socket.onerror = () => {};
  });
}
