import { StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  EYE_SCALE,
  MascotAvatar,
  MOUTH_WEIGHT,
  type MascotAvatarHandle,
} from "@/components/Avatar";
import {
  MASCOT_COLOR_NAMES,
  MASCOT_COLORS,
  MASCOT_MOTIONS,
  PICKABLE_STATES,
  STATE_GROUPS,
  type MascotColor,
  type MascotMotion,
  type MascotState,
} from "@/lib/mascot";
import { EXPRESSION_COUNT } from "@/components/CursorAvatar";
import { IpeAvatar } from "./components/IpeAvatar";
import { expressions } from "./lib/ipe-motion/pose";
import type { Activity, Expression, Artwork } from "./lib/ipe-motion/types";
import { loadArtwork } from "./lib/ipe-motion/artwork";
import { avatarEntries } from "../packages/phone-protocol/src/ipe-catalog.generated";
import "./styles.css";
import "./mascot-preview.css";

interface ScenarioLabels extends Partial<Record<MascotState, string>> {}

const SCENARIOS: ScenarioLabels = {
  idle: "General / admin",
  happy: "Support / guide",
  curious: "Awaiting input",
  drowsy: "Overnight / async",
  working: "Code / build",
  thinking: "Research / strategy",
  listening: "Dictation / voice",
  sleeping: "Paused / stopped",
  suspicious: "Review / audit",
  proud: "Task completed",
};

const MOTION_SCENARIOS = {
  arrive: "New bot created",
  switch: "Active bot changed",
  customize: "Appearance updated",
  alert: "Needs attention",
  thinking: "Waiting for input",
  working: "Task in progress",
  launch: "Computer starting",
  success: "Step completed",
  celebrate: "Turn finished",
  blink: "New reply",
  surprise: "Unread update",
  failure: "Action failed",
} satisfies Record<Exclude<MascotMotion, "none">, string>;

const MOTION_COLORS: MascotColor[] = [
  "green", "blue", "purple", "red", "cyan", "orange",
  "teal", "green", "pink", "yellow", "coral", "red",
];

type Tuning = {
  eyeScale: number;
  mouthStroke: number;
  spring: number;
  turn: number;
  gazeX: number;
  gazeY: number;
};

const DEFAULTS: Tuning = {
  eyeScale: EYE_SCALE,
  mouthStroke: MOUTH_WEIGHT,
  spring: 14,
  turn: 0,
  gazeX: 0,
  gazeY: 0,
};

const SLIDERS: { key: keyof Tuning; min: number; max: number; step: number; hint: string }[] = [
  { key: "eyeScale", min: 0.4, max: 2, step: 0.01, hint: "eye size" },
  { key: "mouthStroke", min: 2, max: 26, step: 0.5, hint: "mouth thickness" },
  { key: "spring", min: 2, max: 20, step: 0.5, hint: "morph stiffness" },
  { key: "turn", min: -180, max: 180, step: 1, hint: "head turn — body stays still" },
  { key: "gazeX", min: -1, max: 1, step: 0.01, hint: "gaze across" },
  { key: "gazeY", min: -1, max: 1, step: 0.01, hint: "gaze up/down" },
];

function Tuner({
  tuning,
  setTuning,
  state,
  setState,
  expression,
  setExpression,
  color,
  setColor,
  forward,
  setForward,
}: {
  tuning: Tuning;
  setTuning: (t: Tuning) => void;
  state: MascotState;
  setState: (s: MascotState) => void;
  expression: number | undefined;
  setExpression: (e: number | undefined) => void;
  color: MascotColor;
  setColor: (c: MascotColor) => void;
  forward: boolean;
  setForward: (v: boolean) => void;
}) {
  const handle = useRef<MascotAvatarHandle>(null);
  const changed = (Object.keys(DEFAULTS) as (keyof Tuning)[]).filter(
    (k) => tuning[k] !== DEFAULTS[k],
  );

  return (
    <section className="tuner">
      <div className="tuner-stage">
        <MascotAvatar
          ref={handle}
          color={color}
          state={state}
          expression={expression}
          size={300}
          label={`${state} maus`}
          eyeScale={tuning.eyeScale}
          mouthStroke={tuning.mouthStroke}
          spring={tuning.spring}
          turn={tuning.turn}
          forward={forward}
          gaze={{ x: tuning.gazeX, y: tuning.gazeY }}
        />
        <div className="tuner-readout">
          <strong>{state}</strong>
          <span>{expression === undefined ? "drifting" : `pinned ${expression}`}</span>
        </div>
        <div className="tuner-buttons">
          <button type="button" onClick={() => handle.current?.blink()}>Blink</button>
          <button type="button" onClick={() => handle.current?.spin(900)}>Spin</button>
          <button
            type="button"
            className={forward ? "on" : ""}
            onClick={() => setForward(!forward)}
          >
            Forward
          </button>
          <button type="button" onClick={() => setTuning(DEFAULTS)}>Reset</button>
        </div>
      </div>

      <div className="tuner-controls">
        <div className="tuner-block">
          <h3>Geometry</h3>
          {SLIDERS.map(({ key, min, max, step, hint }) => (
            <label className="tuner-slider" key={key}>
              <span className="tuner-slider-name">
                {key}
                <em>{hint}</em>
              </span>
              <input
                type="range"
                min={min}
                max={max}
                step={step}
                value={tuning[key]}
                onChange={(e) => setTuning({ ...tuning, [key]: Number(e.target.value) })}
              />
              <output>{tuning[key]}</output>
            </label>
          ))}
        </div>

        <div className="tuner-block">
          <h3>Values to keep</h3>
          <pre className="tuner-code">
            {changed.length === 0
              ? "// defaults — nothing to change"
              : changed.map((k) => `${k}: ${tuning[k]},`).join("\n")}
          </pre>

          <h3>Colour</h3>
          <div className="chips">
            {MASCOT_COLOR_NAMES.map((c) => (
              <button
                key={c}
                type="button"
                className={c === color ? "on" : ""}
                onClick={() => setColor(c)}
              >
                <span className="swatch" style={{ background: MASCOT_COLORS[c] }} />
                {c}
              </button>
            ))}
          </div>

          <h3>Expression pin</h3>
          <div className="chips">
            <button
              type="button"
              className={expression === undefined ? "on" : ""}
              onClick={() => setExpression(undefined)}
            >
              auto
            </button>
            {Array.from({ length: EXPRESSION_COUNT }, (_, i) => (
              <button
                key={i}
                type="button"
                className={expression === i ? "on" : ""}
                onClick={() => setExpression(i)}
              >
                {String(i).padStart(2, "0")}
              </button>
            ))}
          </div>

          {Object.entries(STATE_GROUPS).map(([group, names]) => (
            <div key={group}>
              <h3>{group}</h3>
              <div className="chips">
                {names.map((name) => (
                  <button
                    key={name}
                    type="button"
                    className={state === name ? "on" : ""}
                    onClick={() => {
                      setState(name);
                      setExpression(undefined);
                    }}
                  >
                    {name}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function MotionCard({
  motion,
  index,
  replayAll,
  color,
}: {
  motion: Exclude<MascotMotion, "none">;
  index: number;
  replayAll: number;
  color: MascotColor;
}) {
  const [replayOne, setReplayOne] = useState(0);

  return (
    <article className="motion-card">
      <div className="motion-stage">
        <MascotAvatar
          color={color ?? MOTION_COLORS[index]}
          state="idle"
          size={172}
          motion={motion}
          motionKey={replayAll * 100 + replayOne}
          label={`${motion} motion`}
        />
      </div>
      <footer className="motion-meta">
        <div>
          <span className="motion-number">{String(index + 1).padStart(2, "0")}</span>
          <h2>{motion}</h2>
          <p>{MOTION_SCENARIOS[motion]}</p>
        </div>
        <button type="button" onClick={() => setReplayOne((value) => value + 1)}>
          Replay
        </button>
      </footer>
    </article>
  );
}

function Preview() {
  const [replayAll, setReplayAll] = useState(0);
  const [tuning, setTuning] = useState<Tuning>(DEFAULTS);
  const [state, setState] = useState<MascotState>("idle");
  const [expression, setExpression] = useState<number | undefined>(undefined);
  const [color, setColor] = useState<MascotColor>("green");
  const [forward, setForward] = useState(true);

  useEffect(() => {
    const interval = window.setInterval(() => setReplayAll((value) => value + 1), 4600);
    return () => window.clearInterval(interval);
  }, []);

  return (
    <main className="preview-shell">
      <header className="preview-header">
        <div>
          <p className="eyebrow">Morphing face engine · 25 expressions · 39 states</p>
          <h1>Mascot motion library</h1>
          <p className="intro">
            The app&rsquo;s lit body with the face engine behind it. Expressions morph on a
            spring, blink on each state&rsquo;s own rhythm, and the eyes wrap around an implied
            sphere so a turn reads as a head turning — the silhouette itself never rotates.
          </p>
        </div>
        <button className="replay-all" type="button" onClick={() => setReplayAll((v) => v + 1)}>
          <span aria-hidden="true">↻</span>
          Replay all motions
        </button>
      </header>

      <Tuner
        tuning={tuning}
        setTuning={setTuning}
        state={state}
        setState={setState}
        expression={expression}
        setExpression={setExpression}
        color={color}
        setColor={setColor}
        forward={forward}
        setForward={setForward}
      />

      <section className="motion-grid" aria-label="Mascot motion library">
        {MASCOT_MOTIONS.map((motion, index) => (
          <MotionCard
            key={motion}
            motion={motion}
            index={index}
            replayAll={replayAll}
            color={MOTION_COLORS[index]}
          />
        ))}
      </section>

      <section className="expression-library" aria-labelledby="expression-heading">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Identity system · 100 combinations</p>
            <h2 id="expression-heading">Colors and states</h2>
          </div>
          <p>Move your pointer over any mascot to test the responsive eyes.</p>
        </div>

        <div className="matrix-wrap">
          <div className="matrix">
            <div className="corner-label">Color ↓ / state →</div>
            {PICKABLE_STATES.map((s) => (
              <div className="column-label" key={s}>
                <strong>{s}</strong>
                <span>{SCENARIOS[s]}</span>
              </div>
            ))}

            {MASCOT_COLOR_NAMES.map((c) => (
              <div className="matrix-row" key={c}>
                <div className="row-label">
                  <span className="swatch" style={{ background: MASCOT_COLORS[c] }} />
                  <strong>{c}</strong>
                  <code>{MASCOT_COLORS[c]}</code>
                </div>
                {PICKABLE_STATES.map((s) => (
                  <div className="mascot-cell" key={`${c}-${s}`}>
                    <MascotAvatar color={c} state={s} size={86} label={`${c} ${s} maus`} />
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}

type Sample = { name: string; art: Artwork; reference?: string };

function Choices<T extends string | number>({ title, options, value, choose }: {
  title: string; options: readonly T[]; value: T; choose: (value: T) => void;
}) {
  return <fieldset><legend>{title}</legend>
    {options.map((item) => <button key={item} aria-pressed={value === item} onClick={() => choose(item)}>{item}</button>)}
  </fieldset>;
}

export function MotionPreview({ items }: { items: Sample[] }) {
  const [selection, select] = useState(items[0].name);
  const [theme, setTheme] = useState("Midnight");
  const [width, setWidth] = useState("Auto");
  const [motion, setMotion] = useState("Full");
  const [count, setCount] = useState(1);
  const [size, setSize] = useState(320);
  const [speed, setSpeed] = useState(1);
  const [expression, express] = useState<"auto" | Expression>("auto");
  const [activity, setActivity] = useState<Activity>("idle");
  const [started, start] = useState(0);
  const [frozen, freeze] = useState(false);
  const [time, setTime] = useState(0);
  const [reference, setReference] = useState(false);
  const [hidden, hide] = useState(new Set<string>());
  const [direction, point] = useState("Follow");
  const stats = useRef<HTMLOutputElement>(null);
  const samples = useRef<number[]>([]);
  const last = useRef(0);
  const current = items.find(({ name }) => name === selection)!;
  const { art, name } = current;
  const measure = (ms: number) => { samples.current.push(ms); };
  useEffect(() => {
    samples.current = [];
    last.current = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      const batch = samples.current.splice(0).sort((a,b) => a-b);
      const fps = batch.length * 1000 / ((now - last.current) * count);
      last.current = now;
      if (stats.current) stats.current.textContent = `${fps.toFixed(1)} fps  ·  p50 ${(batch[Math.floor(batch.length * .5)] ?? 0).toFixed(2)} ms  ·  p95 ${(batch[Math.floor(batch.length * .95)] ?? 0).toFixed(2)} ms`;
    }, 1000);
    return () => clearInterval(timer);
  }, [count, selection, motion, frozen]);

  const look = direction === "Follow" ? undefined : {
    x: direction === "Left" ? -1 : direction === "Right" ? 1 : 0,
    y: direction === "Up" ? -1 : direction === "Down" ? 1 : 0,
  };
  const inspect = { look, time: frozen ? time : undefined, speed, reference, hidden, onFrame: measure };
  const px = count === 1 ? size : count <= 10 ? 96 : 48;
  const chooseActivity = (next: Activity) => {
    start(frozen ? 0 : performance.now());
    setActivity(next);
    express("auto");
    setReference(false);
  };
  return <main className="ipe-lab" data-skin={theme.toLowerCase()} data-width={width}>
    <header><h1>Estação Ipê</h1>
      <button onClick={() => setTheme(theme === "Midnight" ? "Daylight" : "Midnight")}>{theme === "Midnight" ? "Daylight" : "Midnight"}</button>
      <button onClick={() => setWidth(width === "Auto" ? "390" : "Auto")}>{width === "Auto" ? "390 px" : "Auto width"}</button>
    </header>
    <Choices title="Avatar" value={name} options={items.map((item) => item.name)} choose={(next) => { select(next); hide(new Set()); }} />
    <div className="ipe-layout">
      <section className="ipe-stage">
        <div className="ipe-pair" data-many={count > 1}>
          <figure><img src={current.reference ?? art.preview} width={size} height={size} alt={name + " reference"} /><figcaption>Reference</figcaption></figure>
          <figure><div className="ipe-scenes">
            {Array.from({ length: count }, (_, index) => <IpeAvatar key={index} art={art} label={name}
              seed={index + 12} activity={activity} started={started} motion={motion === "Off" ? "off" : motion === "Reduced" ? "reduced" : "full"}
              expression={expression === "auto" ? undefined : expression} size={px} inspect={inspect} />)}
          </div><figcaption>Ipê Motion</figcaption></figure>
        </div>
        <div className="ipe-transport">
          <button aria-pressed={reference} onClick={() => setReference(!reference)}>Rest pose</button>
          <button onClick={() => freeze(!frozen)}>{frozen ? "Play" : "Freeze"}</button>
          <button onClick={() => chooseActivity("success")}>Celebrate</button>
        </div>
        {frozen && <label>Time · {time} ms<input type="range" aria-label="Time" min={0} max={6000} step={10} value={time} onChange={(e) => setTime(+e.target.value)} /></label>}
        <output aria-live="off" ref={stats} />
        <fieldset><legend>Layers</legend>
          {art.parts.map(({ id, parent, z }) => <button key={id} title={`${parent ?? "root"} · z ${z}`} aria-pressed={!hidden.has(id)}
            onClick={() => { const next = new Set(hidden); if (next.has(id)) next.delete(id); else next.add(id); hide(next); }}>{id}</button>)}
        </fieldset>
      </section>
      <aside>
        <Choices title="Activity" value={activity} options={["idle","working","thinking","permission","waiting","error","interrupted","offline","success"] as const} choose={chooseActivity} />
        <Choices title="Expression" value={expression} options={["auto", ...expressions] as const} choose={express} />
        <Choices title="Gaze" value={direction} options={["Follow","Left","Center","Right","Up","Down"]} choose={point} />
        <Choices title="Motion" value={motion} options={["Full","Reduced","Off"]} choose={setMotion} />
        <Choices title="Speed" value={speed} options={[.25,.5,1,1.5,2]} choose={setSpeed} />
        <Choices title="Size (px)" value={size} options={[32,64,128,256,320,512]} choose={setSize} />
        <Choices title="Instances" value={count} options={[1,10,18,50,100]} choose={setCount} />
      </aside>
    </div>
  </main>;
}

const mount = document.getElementById("root");
if (mount) createRoot(mount).render(
  <StrictMode>
    {location.search === "?legacy" ? <Preview /> : <MotionPreview items={avatarEntries.map((entry) => ({
      name: entry.family + " " + entry.variant, art: loadArtwork(entry.id),
      reference: entry.id === "estacao-ipe.luma.original" ? "/artwork/avatars/estacao-ipe/luma-approved.png"
        : entry.id === "estacao-ipe.joca.original" ? "/artwork/avatars/estacao-ipe/joca-reference.png"
        : entry.id === "estacao-ipe.lupi.original" ? "/artwork/avatars/estacao-ipe/lupi-reference.png" : undefined,
    }))} />}
  </StrictMode>,
);
