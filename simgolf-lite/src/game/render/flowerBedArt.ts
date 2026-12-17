import type { PlantId } from "../models/plantTypes";
import type { SeasonalPlantClimate } from "./seasonalPlants";

export type BedArt = {
  plant: "parkland-perennial-bed" | "links-heather-bed" | "desert-xeric-bed";
  stage: "green" | "early" | "bloom" | "spent";
};

/** Use named planting identities only. Keep the atlas for unrecorded or
 * imported plantings, and when no seasonal presentation is available. */
export function flowerBedArt(id: PlantId | undefined, climate: SeasonalPlantClimate | undefined, bloom: number): BedArt | undefined {
  if (!climate) return;
  const { season, seasonProgress, weatherKind, dryness } = climate;
  const dry = weatherKind === "drought" || dryness > .78;
  if (id === "parkland-perennial-bed" && climate.biome === "parkland") {
    const spent = season === "winter" || season === "autumn" || dry;
    const early = season === "spring" && seasonProgress > .5;
    return { plant: id, stage: spent ? "spent" : season === "summer" ? "bloom" : early ? "early" : "green" };
  }
  if (id === "links-heather-bed" && climate.biome === "links") {
    const inSeason = (season === "summer" && seasonProgress >= .35) || (season === "autumn" && seasonProgress < .25);
    return { plant: id, stage: dry || season === "winter" ? "spent" : inSeason ? "bloom" : "green" };
  }
  if (id === "desert-xeric-bed" && climate.biome === "desert") {
    const wet = weatherKind === "rain" || weatherKind === "heavy_rain" || (dryness < .36 && bloom > .42);
    return { plant: id, stage: dry ? "spent" : wet ? "bloom" : "green" };
  }
}

// Original 64 × 48 logical-pixel billboards. Roots sit within the same
// one-tile diamond. Draw each stage once and reuse it at every quality level.
export function drawFlowerBed(ctx: CanvasRenderingContext2D, art: BedArt) {
  const spent = art.stage === "spent";
  const bloom = art.stage === "bloom";
  function oval(x: number, y: number, rx: number, ry: number, color: string, tilt = 0) {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, tilt, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }
  function blade(x: number, y: number, dx: number, dy: number, width: number, color: string) {
    ctx.beginPath();
    ctx.moveTo(x - width, y);
    ctx.quadraticCurveTo(x + dx * .45 - width, y + dy * .8, x + dx, y + dy);
    ctx.quadraticCurveTo(x + dx * .55 + width, y + dy * .5, x + width, y);
    ctx.fillStyle = color;
    ctx.fill();
  }
  function stem(x: number, y: number, dx: number, dy: number, color: string) {
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + dx, y + dy);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.25;
    ctx.stroke();
  }
  const desert = art.plant === "desert-xeric-bed";
  oval(32, 34, 25, 10, desert ? "#946740" : "#48392a");
  oval(31, 32, 24, 9, desert ? "#d8ac75" : "#65492f");
  if (desert) {
    // Three separated rosettes, open gravel between, warm flowers in a wet spell.
    for (const [x, y] of [[13, 31], [24, 37], [40, 29], [45, 36], [33, 35], [53, 32]]) {
      oval(x, y, 2.3, 1.2, "#ae774c");
      oval(x - .5, y - .7, 1.6, .7, "#ffe0a6");
    }
    for (const [x, y, size] of [[24, 30, 1], [46, 34, .68], [32, 39, .59]]) {
      oval(x + 1, y, size * 10, size * 3.5, "#795036");
      for (const [dx, dy] of [[-11, -7], [9, -10], [-4, -15], [3, -14], [-9, -2], [10, -3], [0, -9]]) {
        blade(x, y, dx * size, dy * size, 2.9 * size, spent ? "#666641" : "#23594b");
        blade(x - .4, y - .6, dx * size, dy * size, 1.3 * size, spent ? "#c6ad63" : "#90c595");
      }
    }
    if (bloom) for (const [x, y] of [[13, 33], [42, 29], [48, 35]]) {
      stem(x, y, 1, -6, "#647744");
      oval(x + 1, y - 7, 3.2, 2.3, "#c24322");
      oval(x + .5, y - 8, 2.5, 1.4, "#ffb63d");
    }
    return;
  }
  if (art.plant === "links-heather-bed") {
    // Overlapping, wind-combed cushions with short terminal sprays.
    for (const [x, y, radius] of [[21, 29, 10], [36, 28, 12], [47, 33, 9], [17, 34, 9], [32, 36, 12]]) {
      oval(x, y, radius, 6, spent ? "#513b2f" : "#283d2e");
      oval(x - 1, y - 2, radius - 1, 5, spent ? "#945d3c" : "#5e7341");
      for (let i = -3; i <= 3; i++) {
        const px = x + i * 2.2, h = 6 + ((i + 3) * 7 + x) % 5;
        const tuft = Math.abs(x + i * 5) % 3;
        blade(px, y, 1.7 + tuft * .9, -h, 1.8,
          (spent ? ["#b57441", "#ce9357", "#86503b"] : ["#748743", "#a8b26a", "#4a602f"])[tuft]);
        if (bloom) {
          oval(px + 2.2, y - h + 2, 1.6, 3.5, "#853d78", .42);
          oval(px + 2.9, y - h + .7, 1.1, 2.3, "#ee95ce", .42);
        }
      }
    }
    return;
  }
  // Parkland has a high back row of violet spikes behind lower yellow rays.
  for (const [x, y] of [[22, 31], [38, 30], [48, 34], [15, 35], [31, 39]]) {
    oval(x, y, 9, 3.7, spent ? "#664b2e" : "#244c2d");
    for (let i = -3; i <= 3; i++) blade(x, y, i * 3.1, -8 - (x + i * i) % 5, 1.65,
      spent ? "#b58c55" : i % 2 ? "#619541" : "#9bb443");
  }
  for (const [x, y, h, lean] of [[19, 30, 18, -4], [25, 31, 25, -1], [34, 32, 20, 1], [40, 31, 24, 3]]) {
    const top = y - h * (art.stage === "green" ? .5 : art.stage === "early" ? .7 : 1);
    stem(x, y, lean, top - y, spent ? "#95663c" : "#417336");
    if (!spent) {
      blade(x + lean * .4, y - 5, -4, -6, 1.1, "#6f9a40");
      blade(x + lean * .4, y - 7, 4, -5, 1.2, "#729747");
    }
    if (bloom || spent) {
      oval(x + lean, top + 4, 2.3, 6, spent ? "#7f5234" : "#793e91", lean * .055);
      for (let j = 0; j < 4; j++) oval(x + lean + (j % 2 ? .5 : -1), top + j * 2, 1.55, 1.65,
        spent ? "#cfa461" : j < 2 ? "#f5a6ef" : "#b569cb");
    }
  }
  if (bloom || art.stage === "early") for (const [x, y] of [[12, 26], [21, 22], [28, 29], [38, 24], [49, 25], [41, 32]]) {
    stem(x - 1, y + 7, 1, -7, "#527332");
    for (let j = 0; j < 7; j++) {
      const a = j * 2 * Math.PI / 7;
      oval(x + Math.cos(a) * 2.3, y + Math.sin(a) * 1.8, 1.7, 1.3, j < 4 ? "#ffb719" : "#ffe267", a);
    }
    oval(x, y, 1.4, 1.15, "#a4541e");
  }
}
