import { companionE2EMessage, createE2EIdentity, readE2EIdentity, withE2EIdentity } from "./e2e-identity.mjs";

const RECHECK_MS = 30_000;
/** A legacy phone (paired before the encrypted connection) still needs the tunnel while it was seen this recently. */
export const LEGACY_DEVICE_WINDOW_MS = 30 * 24 * 60 * 60 * 1_000;

/** Paired devices with and without the encrypted connection: no identifiers. */
export function deviceCounts(state) {
  const devices = Array.isArray(state?.devices) ? state.devices : [];
  const e2e = devices.filter((device) => Number.isSafeInteger(device?.e2eAt)).length;
  return { e2e: Math.min(e2e, 100), legacy: Math.min(devices.length - e2e, 100) };
}

/** The end-to-end connection for the desktop app: the transport key, and what the sidecar is told. The key is made the
 * first time the phone link runs, and from then on the encrypted connection stays on, so phones that pinned it never
 * lose Wi-Fi and Tailscale. */
export function createCompanionE2E({
  readCredentials,
  updateCredentials,
  companionState,
  post,
  setTimer = setInterval,
  clearTimer = clearInterval,
  log = () => {},
  onState = () => {},
}) {
  let identity = readE2EIdentity(readCredentials());
  let interval = null;
  let creating = null;

  const sync = () => {
    if (identity) post(companionE2EMessage(identity));
  };

  async function create() {
    const created = createE2EIdentity();
    await updateCredentials((credentials) => (readE2EIdentity(credentials) ? credentials : withE2EIdentity(credentials, created)));
    identity = readE2EIdentity(readCredentials()) ?? created;
    log("e2e: connection key created");
    sync();
  }

  async function reconcile() {
    const state = await companionState().catch(() => null);
    onState(state);
    if (identity || state?.enabled !== true || state.error) return;
    identity = readE2EIdentity(readCredentials());
    if (identity) return sync();
    creating ??= create()
      .catch((error) => log(`e2e: connection key unavailable: ${error?.message ?? error}`))
      .finally(() => {
        creating = null;
      });
    await creating;
  }

  return {
    get enabled() {
      return identity !== null;
    },
    get publicKey() {
      return identity?.publicKey ?? null;
    },
    /** For a new sidecar: null while the encrypted connection is off. */
    message: () => (identity ? companionE2EMessage(identity) : null),
    start() {
      interval ??= setTimer(() => void reconcile(), RECHECK_MS);
      interval.unref?.();
      return reconcile();
    },
    stop() {
      if (interval) clearTimer(interval);
      interval = null;
    },
    /** A pairing window opened, a device changed or a person is about to pair: the key is on before the code shows. */
    reconcile,
    /** A fresh sidecar knows nothing yet. */
    spawned: sync,
  };
}
