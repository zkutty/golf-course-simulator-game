/** Run from simgolf-lite with node scripts/flower-bed-sheet.mjs. */
import { chromium } from "playwright";
import { build } from "esbuild";
import { mkdir } from "node:fs/promises";

const source = await build({
  entryPoints: ["src/game/render/flowerBedArt.ts"], bundle: true,
  globalName: "beds", write: false, format: "iife",
});
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1110, height: 686 } });
  await page.setContent('<body style="margin:0"><canvas width="1110" height="686"></canvas></body>');
  await page.addScriptTag({ content: source.outputFiles[0].text });
  await page.evaluate(() => {
    const canvas = document.querySelector("canvas"), ctx = canvas.getContext("2d");
    function label(text, x, y, style = "15px system-ui", color = "#243a30") {
      ctx.fillStyle = color;
      ctx.font = style;
      ctx.fillText(text, x, y);
    }
    ctx.fillStyle = "#f5f2e9";
    ctx.fillRect(0, 0, 1110, 686);
    label("CourseCraft   /   Planted borders", 34, 52, "bold 28px system-ui");
    label("Each frame appears at one tile (61 px wide) and at 2× for inspection, before scene lighting.", 34, 84);
    const rows = [
      ["parkland-perennial-bed", "Parkland", "Blazing star & coreopsis", "Upright spikes and yellow rays", "#82965b",
        [["green", "Early spring"], ["early", "Late spring"], ["bloom", "Summer"], ["spent", "Seedheads"]]],
      ["links-heather-bed", "Links", "Heather bed", "Low, wind-combed cushions", "#afa468",
        [["green", "Spring"], ["green", "Early summer"], ["bloom", "Late summer"], ["spent", "Winter bronze"]]],
      ["desert-xeric-bed", "Desert", "Xeric flower bed", "Open gravel and rosettes", "#d9ad7f",
        [["green", "Dry interval"], ["bloom", "After rain"], ["green", "Settled"], ["spent", "Drought"]]],
    ];
    rows.forEach(([plant, biome, name, habit, ground, columns], row) => {
      const y = 113 + row * 184;
      label(biome, 35, y + 54, "bold 20px system-ui");
      label(name, 35, y + 83, "bold 15px system-ui");
      label(habit, 35, y + 107, "13px system-ui");
      columns.forEach(([stage, description], column) => {
        const x = 270 + column * 205;
        ctx.fillStyle = ground;
        ctx.fillRect(x, y, 200, 133);
        const frame = document.createElement("canvas");
        frame.width = 128;
        frame.height = 96;
        const art = frame.getContext("2d");
        art.scale(2, 2);
        window.beds.drawFlowerBed(art, { plant, stage });
        ctx.drawImage(frame, x + 5, y + 50, 60.8, 45.6);
        ctx.drawImage(frame, x + 70, y + 10, 121.6, 91.2);
        label(description, x + 4, y + 157, "bold 14px system-ui");
      });
    });
  });
  await mkdir("test-results", { recursive: true });
  await page.screenshot({ path: "test-results/flower-bed-sheet.png" });
} finally {
  await browser.close();
}
