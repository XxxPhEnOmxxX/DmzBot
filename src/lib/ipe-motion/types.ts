import type { Action, Part } from "./catalog";
import type { expressions } from "./pose";

export type Activity = "idle" | "working" | "thinking" | "permission" | "waiting" | "error" | "interrupted" | "offline" | "success";
export type Expression = typeof expressions[number];
export type Surface = "full" | "list" | "map" | "history";
export type Look = { x: number; y: number };
export type Matrix = readonly [number, number, number, number, number, number];
export interface Artwork {
  parts: readonly Part[];
  actions: readonly Action[];
  preview: string;
}
export interface PoseInput extends Pick<Artwork, "parts" | "actions"> {
  time: number;
  seed: number;
  started?: number;
  clicked?: number;
  activity?: Activity;
  expression?: Expression;
  look?: Look;
  reduced?: boolean;
  reference?: boolean;
}
export type Pose = { id: string; texture: string; visible: boolean; opacity?: number; matrix: Matrix }[];
