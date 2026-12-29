import {
  forwardRef,
  memo,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { cn } from "@/lib/cn";
import { avatarMarks, type AvatarKind } from "@/lib/avatar-marks";
import { CHROME_EYES, CHROME_GRADIENT, MASCOT_COLORS, type MascotColor, type MascotMotion, type MascotState } from "@/lib/mascot";
import { artworkFor } from "@/lib/ipe-motion/artwork";
import type { Gesture, Surface } from "@/lib/ipe-motion/types";
import { ipeState, useIpeStatus, type IpeProfile } from "@/state/ipe-activity";
import { resolveAvatarId } from "../../shared/ipe-avatar";
import { IpeAvatar } from "./IpeAvatar";
import { CursorAvatar, type CursorAvatarHandle } from "./CursorAvatar";
import { ACTIVE_STATES } from "./mascot-motion";
import { MOTION_FACE, useBeatState } from "./mascot-beat";
import { avatarCropRadius, botAvatarProfile, clampAvatarFocus, clampAvatarZoom, type BotAvatarCrop } from "../../shared/bot-avatar";
import type { BotBodyId } from "../../shared/bot-body";
import { t } from "@/lib/i18n";
import { steelBodyImage } from "@/lib/steel-body";
import { useActiveLocale } from "@/lib/use-active-locale";

export const EYE_SCALE = 1.12;
export const MOUTH_WEIGHT = 11;

const POINTER_GAZE = { forward: 1, authored: 0.25 };

function mix(hex: string, toward: string, t: number): string {
  const a = Number.parseInt(hex.slice(1), 16);
  const b = Number.parseInt(toward.slice(1), 16);
  const channel = (shift: number) => {
    const va = (a >> shift) & 0xff;
    const vb = (b >> shift) & 0xff;
    return Math.round(va + (vb - va) * t);
  };
  return `#${[channel(16), channel(8), channel(0)]
    .map((part) => part.toString(16).padStart(2, "0"))
    .join("")}`;
}

const gradientFor = (color: MascotColor): [string, string, string] => {
  if (color === "chrome") return CHROME_GRADIENT;
  const fill = MASCOT_COLORS[color] ?? MASCOT_COLORS.green;
  return [mix(fill, "#ffffff", 0.55), fill, mix(fill, "#000000", 0.42)];
};

export type MascotAvatarHandle = CursorAvatarHandle;

export type MascotAvatarProps = {
  color: MascotColor;
  state?: MascotState;
  expression?: number;
  size?: number;
  label?: string;
  motion?: MascotMotion;
  motionKey?: number;
  turn?: number;
  gaze?: { x?: number; y?: number };
  glance?: { x?: number; y?: number };
  spring?: number;
  eyeScale?: number;
  showMouth?: boolean;
  mouthStroke?: number;
  forward?: boolean;
  lookAround?: number;
  trackPointer?: boolean;
  /** Left out, the mascot moves only while its state is an activity or a beat plays; at rest it holds still until the pointer comes near. */
  animated?: boolean;
  /** Whose face this is; a decorative mascot has none. */
  kind?: AvatarKind;
};

function MascotAvatarComponent(
  {
    color,
    state = "idle",
    expression,
    size = 44,
    label,
    motion = "none",
    motionKey = 0,
    turn,
    gaze,
    glance,
    spring,
    eyeScale,
    showMouth,
    mouthStroke,
    forward = true,
    lookAround,
    trackPointer = true,
    animated,
    kind,
  }: MascotAvatarProps,
  ref: React.Ref<MascotAvatarHandle>,
) {
  useActiveLocale();
  const chrome = color === "chrome";
  const inner = useRef<CursorAvatarHandle>(null);
  useImperativeHandle(ref, () => ({
    blink: () => inner.current?.blink(),
    spin: (durationMs?: number) => inner.current?.spin(durationMs),
    setExpression: (index: number) => inner.current?.setExpression(index),
  }));

  const motionState = useBeatState(motion, motionKey, animated);
  useEffect(() => {
    if (motion === "none" || animated === false) return;
    const beat = MOTION_FACE[motion];
    if (beat?.blink) inner.current?.blink();
    if (beat?.spin) inner.current?.spin(beat.spin);
  }, [motion, motionKey, animated]);

  const live = animated ?? (ACTIVE_STATES.has(state) || motionState !== null);
  return (
    <span
      {...avatarMarks(kind, "mascot")}
      className="inline-flex shrink-0"
    >
      <CursorAvatar
        ref={inner}
        state={motionState ?? state}
        expression={expression}
        size={size}
        gradient={gradientFor(color)}
        picture={chrome ? steelBodyImage("cursor", size, globalThis.devicePixelRatio ?? 1) : null}
        eyeColor={chrome ? CHROME_EYES : undefined}
        title={label ?? null}
        lookAround={lookAround ?? (forward ? 0 : 1)}
        gaze={gaze}
        glance={glance}
        turn={turn}
        spring={spring}
        eyeScale={eyeScale}
        showMouth={showMouth}
        mouthStroke={mouthStroke}
        resting={!live}
        pointerGaze={trackPointer ? (forward ? POINTER_GAZE.forward : POINTER_GAZE.authored) : 0}
      />
    </span>
  );
}

export const MascotAvatar = memo(forwardRef(MascotAvatarComponent));

export type BotAvatarProps = {
  size?: number;
  label?: string;
  state?: MascotState;
  animated?: boolean;
  /** Where it is drawn, which sets how often it moves. Left out, a place that asks for no animation gets the still picture and a small one the pace of a list. */
  surface?: Surface;
  /** Holds still unless it is at work, under the pointer or given a gesture. */
  rest?: boolean;
  gesture?: Gesture;
  bot: IpeProfile & {
    name?: string;
    avatarId?: string | null;
    color: MascotColor;
    avatarUrl?: string | null;
    avatarCrop?: BotAvatarCrop;
    avatarZoom?: number;
    avatarFocusX?: number;
    avatarFocusY?: number;
    mascotBody?: BotBodyId | null;
  };
};

export type BotAvatarOutcome = "flatImage" | "collectionAvatar";

/** Mirrored name for name by resolveBotAvatarOutcome in ios/Sources/CompanionCore/BotAvatarRendering.swift. */
export function resolveBotAvatarOutcome(params: {
  avatarCrop: BotAvatarCrop;
  hasUrl: boolean;
  imageFailed: boolean;
}): BotAvatarOutcome {
  const { avatarCrop, hasUrl, imageFailed } = params;
  if (!hasUrl) return "collectionAvatar";
  if (avatarCrop === "mascot") return "collectionAvatar";
  if (imageFailed) return "collectionAvatar";
  return "flatImage";
}

function seedOf(text: string): number {
  let seed = 0;
  for (const character of text) seed = Math.imul(seed, 31) + character.codePointAt(0)! | 0;
  return seed >>> 0;
}

function CollectionAvatar({ bot, size, label, state, surface, rest, gesture }: Required<Pick<BotAvatarProps, "bot" | "size" | "surface">> & Pick<BotAvatarProps, "label" | "state" | "rest" | "gesture">) {
  const id = resolveAvatarId(bot.avatarId, bot.mascotBody);
  const live = useIpeStatus(bot);
  const asked = ipeState(state);
  const { activity, started } = live.activity === "idle" ? { activity: asked.activity, started: undefined } : live;
  return (
    <span {...avatarMarks("bot", "mascot")} data-ipe-avatar={id} data-bot-state={state ?? "idle"} className="inline-flex shrink-0">
      <IpeAvatar art={artworkFor(id)} size={size} seed={seedOf(bot.id ?? bot.name ?? "")} label={label ?? bot.name} surface={surface}
        activity={activity} started={started} expression={activity === "idle" ? asked.expression : undefined} rest={rest} gesture={gesture} />
    </span>
  );
}

export function BotAvatar({ bot, size = 44, label, state, animated, surface = animated === false ? "history" : size < 56 ? "list" : "full", rest, gesture }: BotAvatarProps) {
  const profile = botAvatarProfile(bot);
  const [imageFailed, setImageFailed] = useState(false);

  useEffect(() => setImageFailed(false), [profile.avatarUrl]);

  const outcome = resolveBotAvatarOutcome({
    avatarCrop: profile.avatarCrop,
    hasUrl: Boolean(profile.avatarUrl),
    imageFailed,
  });

  if (outcome !== "flatImage") {
    return (
      <CollectionAvatar bot={bot} size={size} label={label} state={state} surface={surface} rest={rest} gesture={gesture} />
    );
  }

  const radius = avatarCropRadius(profile.avatarCrop);
  const zoom = clampAvatarZoom(bot.avatarZoom ?? 1);
  const focusX = clampAvatarFocus(bot.avatarFocusX ?? 0.5);
  const focusY = clampAvatarFocus(bot.avatarFocusY ?? 0.5);
  const origin = `${focusX * 100}% ${focusY * 100}%`;
  return (
    <span
      {...avatarMarks("bot", "picture")}
      data-bot-state={state ?? "idle"}
      className="relative block shrink-0 overflow-hidden bg-raised"
      style={{ width: size, height: size, borderRadius: radius }}
    >
      <img
        src={profile.avatarUrl}
        alt={label ?? (bot.name ? t("avatar.alt", { name: bot.name }) : t("avatar.altFallback"))}
        width={size}
        height={size}
        draggable={false}
        onError={() => setImageFailed(true)}
        className="block size-full max-w-none object-cover"
        style={{
          width: size,
          height: size,
          objectPosition: origin,
          transform: zoom === 1 ? undefined : `scale(${zoom})`,
          transformOrigin: origin,
        }}
      />
    </span>
  );
}

export function InitialsAvatar({
  initials,
  avatarUrl,
  size = 32,
  fallback,
  fontSize,
  className,
}: {
  initials: string;
  avatarUrl?: string;
  size?: number;
  className?: string;
  /** drawn instead of the initials, for a person with no name or email to take them from */
  fallback?: ReactNode;
  fontSize?: number;
}) {
  // A picture that is gone (a restored backup carries the address, not the file) falls back to the initials.
  const [failed, setFailed] = useState<string | null>(null);
  if (avatarUrl && failed !== avatarUrl) {
    return <img {...avatarMarks("person", "picture")} src={avatarUrl} alt="" onError={() => setFailed(avatarUrl)} className={cn("shrink-0 rounded-full object-cover", className)} style={{ width: size, height: size }} />;
  }
  return (
    <div
      {...avatarMarks("person", "initials")}
      className={cn("flex shrink-0 items-center justify-center rounded-full bg-raised text-ink-secondary font-medium", className)}
      style={{ width: size, height: size, fontSize: fontSize ?? size * 0.38 }}
    >
      {fallback ?? initials}
    </div>
  );
}
