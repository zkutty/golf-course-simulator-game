/** Pixel-space drawing primitives shared with the offline sprite generator. */
export type Pixel = [number, number];
export interface Portrait {
  hat: string; hair: number; skin: number; shade: number; pants: number; seam: number; trim: number;
  light?: number; sheen?: number; cap?: number;
}
export interface Painter {
  pixels: Int32Array;
  dot(p: Pixel, rx: number, ry: number, color: number): void;
  line(a: Pixel, b: Pixel, radius: number, color: number): void;
  stroke(a: Pixel, b: Pixel, radius: number, color: number, edge?: number): void;
  oval(p: Pixel, rx: number, ry: number, color: number, edge?: number): void;
}
export const ink: number, navy: number, cream: number, white: number, steel: number, gold: number;
export function canvas(width: number, height: number, strict?: boolean): Painter;
export function mix(a: Pixel, b: Pixel, t: number): Pixel;
export function move(a: Pixel, x: number, y: number): Pixel;
export function face(p: Painter, v: Portrait, head: Pixel, turn: number, away: boolean, mood: string, down: boolean): void;
export function leg(p: Painter, v: Portrait, hip: Pixel, knee: Pixel, ankle: Pixel, toe: Pixel, near: boolean): void;
export function polo(p: Painter, v: Portrait, hip: Pixel, chest: Pixel, turn: number, depth: number, shoulders: number): void;
export function sleeve(p: Painter, v: Portrait, shoulder: Pixel, elbow: Pixel, hand: Pixel, glove: boolean): void;
export function bag(p: Painter, base: Pixel, rim: Pixel): void;
export function cup(p: Painter, v: Portrait, hand: Pixel, tilt: number): void;
export const golferLooks: readonly Portrait[];
