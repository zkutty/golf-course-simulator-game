import { readFileSync } from "node:fs";
import { PNG } from "pngjs";
import { expect, it } from "vitest";
import {
  GOLFER_ANIM_COLS, GOLFER_FRAME_H, GOLFER_FRAME_W, GOLFER_VARIANTS,
  golferFrameName, type GolferAnim,
} from "./golferSprites";

it("packs every pose and tint in the live and fallback golfer atlases without clipped or empty frames", () => {
  const root = new URL("../../../public/atlases/", import.meta.url);
  const read = (file: string) => readFileSync(new URL(file, root));
  const sheet = JSON.parse(read("biomes/manifest.json").toString()).core.golfers;
  const { frames } = JSON.parse(read("biomes/" + sheet.json).toString());
  expect(frames).toEqual(JSON.parse(read("golfers.json").toString()).frames);
  const bytes = read("biomes/" + sheet.image);
  expect(bytes.equals(read("golfers.png"))).toBe(true);
  const atlas = PNG.sync.read(bytes);
  expect(Math.max(atlas.width, atlas.height)).toBeLessThanOrEqual(4096);
  let count = 0;
  for (let variant = 0; variant < GOLFER_VARIANTS; variant++) {
    for (const anim of Object.keys(GOLFER_ANIM_COLS) as GolferAnim[]) {
      const rows = anim === "drink" || anim === "serve" || anim === "cheer" || anim === "mad" ? 1 : anim === "swing" || anim === "putt" ? 8 : 5;
      for (let row = 0; row < rows; row++) for (let col = 0; col < GOLFER_ANIM_COLS[anim]; col++) {
        const pose = { anim, row, col, mirror: false };
        const [base, tint] = [false, true].map(layer => frames[golferFrameName(variant, pose, layer)].frame);
        const offset = (x: number, y: number) => 4 * (y * atlas.width + x);
        let body = 0, shirt = 0, bottom = 0, invalid = 0;
        for (const frame of [base, tint]) {
          expect([frame.w, frame.h]).toEqual([GOLFER_FRAME_W, GOLFER_FRAME_H]);
          count++;
        }
        for (let y = 0; y < base.h; y++) for (let x = 0; x < base.w; x++) {
          const b = offset(base.x + x, base.y + y);
          const t = offset(tint.x + x, tint.y + y);
          const alpha = atlas.data[b + 3], mask = atlas.data[t + 3];
          if (!alpha && !mask) continue;
          if (alpha + mask !== 255 || x === 0 || x === base.w - 1 || y === 0 || y === base.h - 1) invalid++;
          if (mask && (atlas.data[t] !== atlas.data[t + 1] || atlas.data[t] !== atlas.data[t + 2])) invalid++;
          bottom = y;
          body += Number(!!alpha);
          shirt += Number(!!mask);
        }
        expect({ pose, invalid, visible: body > 0 && shirt > 0, grounded: bottom >= 65 })
          .toEqual({ pose, invalid: 0, visible: true, grounded: true });
      }
    }
  }
  expect(count).toBe(Object.keys(frames).length);
});

it("authors a lower reading silhouette with planted soles in every outfit and facing", () => {
  const source = new URL("../../assets/sprites/golfers/", import.meta.url);
  for (let variant = 0; variant < GOLFER_VARIANTS; variant++) {
    const bounds = (anim: "idle" | "lean" | "read" | "sight", row: number) => {
      const columns = GOLFER_ANIM_COLS[anim];
      const layers = ["", "_t"].map(tint => PNG.sync.read(readFileSync(
        new URL(`golfer${variant}_${anim}${tint}.grid${columns}x5.png`, source))));
      let top = GOLFER_FRAME_H, bottom = 0;
      for (let y = 0; y < GOLFER_FRAME_H; y++) for (let x = 0; x < GOLFER_FRAME_W; x++) {
        if (layers.some(layer => layer.data[4 * ((row * GOLFER_FRAME_H + y) * layer.width + x) + 3])) {
          top = Math.min(top, y); bottom = Math.max(bottom, y);
        }
      }
      return { top, bottom };
    };
    for (let row = 0; row < 5; row++) {
      const idle = bounds("idle", row), read = bounds("read", row);
      expect(read.top - idle.top).toBeGreaterThanOrEqual(8);
      for (const pose of ["lean", "read", "sight"] as const) {
        expect(bounds(pose, row).bottom).toBeGreaterThanOrEqual(65);
      }
    }
  }
});


it("keeps social gestures planted while the greeting opens and the missed-putt silhouette sinks", () => {
  const source = new URL("../../assets/sprites/golfers/", import.meta.url);
  for (let variant = 0; variant < GOLFER_VARIANTS; variant++) {
    const frames = (anim: "ack" | "miss", row: number) => {
      const sheets = ["", "_t"].map(tint => PNG.sync.read(readFileSync(
        new URL(`golfer${variant}_${anim}${tint}.grid4x5.png`, source))));
      return Array.from({ length: 4 }, (_, col) => {
        const pixels: number[] = [];
        let top = GOLFER_FRAME_H;
        for (let y = 0; y < GOLFER_FRAME_H; y++) for (let x = 0; x < GOLFER_FRAME_W; x++) {
          const i = 4 * ((row * GOLFER_FRAME_H + y) * sheets[0].width + col * GOLFER_FRAME_W + x);
          const layer = sheets.find(sheet => sheet.data[i + 3]);
          pixels.push(layer ? layer.data.readUInt32BE(i) : 0);
          if (layer) top = Math.min(top, y);
        }
        return { pixels, top };
      });
    };
    for (let row = 0; row < 5; row++) {
      for (const anim of ["ack", "miss"] as const) {
        const clip = frames(anim, row);
        for (const frame of clip.slice(1)) {
          expect(frame.pixels).not.toEqual(clip[0].pixels);
          expect(frame.pixels.slice(62 * GOLFER_FRAME_W)).toEqual(clip[0].pixels.slice(62 * GOLFER_FRAME_W));
        }
      }
      // Leave clear space between the raised hand and the crown at 1×.
      const greeting = frames("ack", row)[2];
      const palm = greeting.pixels.some((pixel, i) => pixel && Math.floor(i / GOLFER_FRAME_W) < 24
        && Math.abs(i % GOLFER_FRAME_W - GOLFER_FRAME_W / 2) >= 17);
      expect(palm).toBe(true);
      const miss = frames("miss", row);
      expect(miss[2].top - miss[0].top).toBeGreaterThanOrEqual(6);
      expect(miss[3].top).toBeLessThan(miss[2].top);
    }
  }
});
