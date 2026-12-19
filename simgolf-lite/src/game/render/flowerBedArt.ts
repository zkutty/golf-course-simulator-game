import { drawCoastalDesertArt } from "./coastalDesertArt";
import type { PlantId } from "../models/plantTypes";
import type { SeasonalPlantClimate } from "./seasonalPlants";

export type BedArt = {
  plant: "parkland-perennial-bed" | "links-heather-bed" | "desert-xeric-bed"
    | "links-coastal-planter" | "desert-succulent-planter";
  stage: "green" | "early" | "bloom" | "spent";
};

/** Resolve the identity before calling. An imported species responds to the
 * actual host weather and season without loading an unrelated atlas. */
export function flowerBedArt(id: PlantId | undefined, climate: SeasonalPlantClimate | undefined, bloom: number): BedArt | undefined {
  if (!climate) {
    if (id === "links-heather-bed" || id === "links-coastal-planter"
      || id === "desert-xeric-bed" || id === "desert-succulent-planter") return { plant: id, stage: "green" };
    return;
  }
  const { season, seasonProgress, weatherKind, dryness } = climate;
  const dry = weatherKind === "drought" || dryness > .78;
  if (id === "parkland-perennial-bed") {
    const spent = season === "winter" || season === "autumn" || dry;
    const early = season === "spring" && seasonProgress > .5;
    return { plant: id, stage: spent ? "spent" : season === "summer" ? "bloom" : early ? "early" : "green" };
  }
  if (id === "links-heather-bed" || id === "links-coastal-planter") {
    const inSeason = (season === "summer" && seasonProgress >= .35) || (season === "autumn" && seasonProgress < .25);
    return { plant: id, stage: dry || season === "winter" ? "spent" : inSeason ? "bloom" : "green" };
  }
  if (id === "desert-xeric-bed" || id === "desert-succulent-planter") {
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
  if (art.plant !== "parkland-perennial-bed") return drawCoastalDesertArt(ctx, art);
  oval(32, 34, 25, 10, "#48392a");
  oval(31, 32, 24, 9, "#65492f");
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
