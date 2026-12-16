import type { Terrain } from "../models/types";

export function mixColor(color: number, target: number, amount: number): number {
  const t = Math.max(0, Math.min(1, amount));
  const mix = (shift: number) => Math.round(
    ((color >> shift) & 0xff) * (1 - t) + ((target >> shift) & 0xff) * t,
  );
  return (mix(16) << 16) | (mix(8) << 8) | mix(0);
}

export const colorCss = (color: number, alpha = 1) => {
  const r = (color >> 16) & 0xff;
  const g = (color >> 8) & 0xff;
  const b = color & 0xff;
  return `rgba(${r},${g},${b},${alpha})`;
};

export function terrainMaterialSeed(terrain: Terrain, color: number): number {
  let seed = color ^ 0x9e3779b9;
  for (let index = 0; index < terrain.length; index++) {
    seed = Math.imul(seed ^ terrain.charCodeAt(index), 0x45d9f3b);
  }
  return seed >>> 0;
}
