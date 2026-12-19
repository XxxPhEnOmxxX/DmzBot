import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { Composer } from "../../src/components/Composer";
import { DesktopCapabilitiesProvider } from "../../src/components/DesktopCapabilities";
import { setLocale } from "../../src/lib/i18n";
import { StoreProvider, useStore } from "../../src/state/store";
import "../../src/styles.css";

setLocale("en");

// Browser dictation without a microphone or a provider: a synthetic MediaStream stands in for getUserMedia, and the
// page's own POST /api/tts/transcribe is answered here. `?hearing=0` leaves the server's flag off; `?mic=0` removes getUserMedia.
const params = new URLSearchParams(location.search);
const hearing = params.get("hearing") !== "0";
const hasMic = params.get("mic") !== "0";

let loud = false;
let opened = 0;
let live = 0;
let uploads = 0;
let held = false;
let pending: Array<() => void> = [];
const texts: string[] = [];
let context: AudioContext | undefined;
let gain: GainNode | undefined;

function syntheticStream(): MediaStream {
  context ??= new AudioContext({ sampleRate: 16_000 });
  const oscillator = context.createOscillator();
  gain = context.createGain();
  gain.gain.value = loud ? 0.5 : 0;
  const sink = context.createMediaStreamDestination();
  oscillator.frequency.value = 220;
  oscillator.connect(gain).connect(sink);
  oscillator.start();
  const stream = sink.stream;
  live += 1;
  opened += 1;
  for (const track of stream.getTracks()) {
    const stop = track.stop.bind(track);
    let open = true;
    track.stop = () => { stop(); if (open) { open = false; live -= 1; } };
  }
  return stream;
}

if (hasMic) {
  Object.defineProperty(navigator.mediaDevices, "getUserMedia", { configurable: true, value: async () => syntheticStream() });
} else if (navigator.mediaDevices) {
  Object.defineProperty(navigator.mediaDevices, "getUserMedia", { configurable: true, value: undefined });
}

const realFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (!new URL(url, location.href).pathname.endsWith("/api/tts/transcribe")) return realFetch(input, init);
  uploads += 1;
  const text = texts.shift() ?? "";
  if (held) await new Promise<void>(resolve => pending.push(resolve));
  return new Response(JSON.stringify({ text }), { status: 200, headers: { "content-type": "application/json" } });
};

Object.assign(window, { dictationFixture: {
  /** Whether the synthetic microphone is loud (speech) or silent. */
  speak: (on: boolean) => { loud = on; if (gain) gain.gain.value = on ? 0.5 : 0; },
  /** The text the next transcription answers with. */
  nextText: (text: string) => { texts.push(text); },
  /** Keeps transcription answers back until `release()`. */
  hold: (on: boolean) => { held = on; },
  release: () => { const waiting = pending; pending = []; waiting.forEach(resolve => resolve()); },
  stats: () => ({ opened, capturing: live > 0, uploads, held: pending.length }),
} });

function Fixture() {
  const { state, dispatch } = useStore();
  const bot = state.bots.find(candidate => !candidate.hidden);
  useEffect(() => {
    if (state.config && Boolean((state.config as { hearing?: boolean }).hearing) !== hearing) {
      dispatch({ type: "configStatus", config: { ...state.config, hearing } as typeof state.config });
    }
  }, [state.config, dispatch]);
  return <main className="mx-auto max-w-xl p-4">
    <h1>Synthetic dictation fixture — no microphone</h1>
    {bot && <Composer bot={bot} />}
  </main>;
}
const root = createRoot(document.getElementById("root")!);
root.render(<StoreProvider><DesktopCapabilitiesProvider><Fixture /></DesktopCapabilitiesProvider></StoreProvider>);
if (import.meta.hot) import.meta.hot.dispose(() => root.unmount());
