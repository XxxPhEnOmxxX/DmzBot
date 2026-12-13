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
import type { Surface } from "@/lib/ipe-motion/types";
import { ipeState, useIpeStatus, type IpeProfile } from "@/state/ipe-activity";
import { resolveAvatarId } from "../../shared/ipe-avatar";
import { IpeAvatar } from "./IpeAvatar";
import { CursorAvatar, type CursorAvatarHandle } from "./CursorAvatar";
import { ACTIVE_STATES } from "./mascot-motion";
import { MOTION_FACE, useBeatState } from "./mascot-beat";
import { avatarCropRadius, botAvatarProfile, clampAvatarFocus, clampAvatarZoom, mascotBodyColorSchema, mascotFaceInk, mascotMaterialSchema, type BotAvatarCrop, type MascotFaceColor, type MascotMaterial } from "../../shared/bot-avatar";
import { MASCOT_BODIES, botMascotBody } from "../../shared/mascot-bodies";
import { isCarvedBody, type BotBodyId } from "../../shared/bot-body";
import { engineBody } from "../../shared/object-bodies";
import { t } from "@/lib/i18n";
import { CarvedAvatar, vivid } from "./CarvedAvatar";
import { ObjectAvatar } from "./ObjectAvatar";
import { steelBodyImage } from "@/lib/steel-body";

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

const gradientFor = (color: MascotColor, custom?: string): [string, string, string] => {
  if (!custom && color === "chrome") return CHROME_GRADIENT;
  const fill = custom ?? MASCOT_COLORS[color] ?? MASCOT_COLORS.green;
  return [mix(fill, "#ffffff", 0.55), fill, mix(fill, "#000000", 0.42)];
};

/** A bot's own body colour when it picked one, else undefined. */
const customFill = (value: unknown): string | undefined => mascotBodyColorSchema.safeParse(value).data;

const roomGradients = new Map<MascotColor, [string, string, string]>();

/** One array per colour, so a memoised mascot drawn with it does not draw again. */
export function roomAvatarGradient(color: MascotColor): [string, string, string] {
  let gradient = roomGradients.get(color);
  if (!gradient) {
    const fill = `var(--identity-${color})`;
    roomGradients.set(color, (gradient = [`color-mix(in srgb, ${fill} 82%, #ffffff)`, fill, `color-mix(in srgb, ${fill} 82%, #000000)`]));
  }
  return gradient;
}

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
  bodyId?: BotBodyId;
  gradient?: [string, string, string];
  faceColor?: MascotFaceColor | null;
  /** A custom `#rrggbb` body colour; it wins over `color` for the body only. */
  bodyColor?: string | null;
  /** The finish (matte, metallic or fluffy fur) of a body the engine draws (the shapes and objects); festival bodies stay flat. A flat cursor keeps its gradient renderer, and a finish moves it onto the engine. */
  material?: MascotMaterial | null;
  /** Whose face this is; a decorative mascot has none. */
  kind?: AvatarKind;
};

function MascotAvatarComponent(props: MascotAvatarProps, ref: React.Ref<MascotAvatarHandle>) {
  const { bodyId, color, size, state, motion, motionKey, gaze, trackPointer, animated, label, kind } = props;
  if (isCarvedBody(bodyId)) {
    return (
      <CarvedAvatar
        ref={ref}
        body={bodyId}
        color={color}
        faceColor={props.faceColor}
        size={size}
        state={state}
        motion={motion}
        motionKey={motionKey}
        gaze={gaze}
        trackPointer={trackPointer}
        animated={animated}
        label={label}
        kind={kind}
      />
    );
  }
  const definition = engineBody(bodyId);
  const material = mascotMaterialSchema.safeParse(props.material).data;
  const flatCursor = bodyId === "cursor" && !material;
  if (definition && !flatCursor) {
    return (
      <ObjectAvatar
        definition={definition}
        fill={customFill(props.bodyColor) ?? vivid(MASCOT_COLORS[color] ?? MASCOT_COLORS.green)}
        material={material}
        faceColor={props.faceColor}
        size={size}
        state={state}
        trackPointer={trackPointer}
        animated={animated}
        label={label}
        kind={kind}
      />
    );
  }
  return <GradientAvatar ref={ref} {...props} />;
}

function GradientAvatarComponent(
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
    bodyId,
    gradient,
    faceColor,
    bodyColor,
    kind,
  }: MascotAvatarProps,
  ref: React.Ref<MascotAvatarHandle>,
) {
  const silhouette = MASCOT_BODIES[botMascotBody(bodyId)];
  const custom = customFill(bodyColor);
  const chrome = color === "chrome" && !custom;
  const paint = custom ? gradientFor(color, custom) : gradient ?? gradientFor(color);
  const faceInk = mascotFaceInk(faceColor);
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
        silhouette={silhouette}
        gradient={paint}
        picture={chrome && !faceInk ? steelBodyImage(silhouette.id, size, globalThis.devicePixelRatio ?? 1) : null}
        eyeColor={faceInk ?? (chrome ? CHROME_EYES : undefined)}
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

const GradientAvatar = forwardRef(GradientAvatarComponent);

export const MascotAvatar = memo(forwardRef(MascotAvatarComponent));

export type BotAvatarProps = Omit<MascotAvatarProps, "color" | "gradient"> & {
  /** Where it is drawn, which sets how often it moves. Left out, a place that asks for no animation gets the still picture and a small one the pace of a list. */
  surface?: Surface;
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
    mascotFaceColor?: MascotFaceColor | null;
    mascotBodyColor?: string | null;
    mascotMaterial?: MascotMaterial | null;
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

function CollectionAvatar({ bot, size, label, state, surface }: Required<Pick<BotAvatarProps, "bot" | "size" | "surface">> & Pick<BotAvatarProps, "label" | "state">) {
  const id = resolveAvatarId(bot.avatarId, bot.mascotBody);
  const live = useIpeStatus(bot);
  const asked = ipeState(state);
  const { activity, started } = live.activity === "idle" ? { activity: asked.activity, started: undefined } : live;
  return (
    <span {...avatarMarks("bot", "mascot")} data-ipe-avatar={id} data-bot-state={state ?? "idle"} className="inline-flex shrink-0">
      <IpeAvatar art={artworkFor(id)} size={size} seed={seedOf(bot.id ?? bot.name ?? "")} label={label ?? bot.name} surface={surface}
        activity={activity} started={started} expression={activity === "idle" ? asked.expression : undefined} />
    </span>
  );
}

export function BotAvatar({ bot, size = 44, label, state, animated, surface = animated === false ? "history" : size < 56 ? "list" : "full" }: BotAvatarProps) {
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
      <CollectionAvatar bot={bot} size={size} label={label} state={state} surface={surface} />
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
