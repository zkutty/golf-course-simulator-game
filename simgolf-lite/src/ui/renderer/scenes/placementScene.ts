import { fallbackFoliage, importedCrownScale, nativeCrownScale } from "./nativeFoliage";
import { naturalPropScale } from "../../../game/render/naturalProps";
import { plantedDecor, plantingTextures } from "./plantedDecor";
import { seasonalPlantClimate } from "../../../game/render/seasonalPlants";
import { holePlacement, markerSiteIssue } from "../../../game/editor/holePlacement";
import { localHoleEligibility } from "../../../game/onboarding/localHole";
import { computeTerrainChangeCost } from "../../../game/models/terrainEconomics";
import { buildingArtPosition } from "./buildingFooting";
import { drawCactus, importedCactus, importedPlantArt, specimenFrame, trunkAnchor } from "./plantingArt";
import { drawCrossing } from "./timberCrossing";
import * as PIXI from "pixi.js";
import { translateCurrent as t } from "../../../i18n/core";
import { formatCurrency } from "../../../i18n/format";
import { getPropFrame } from "../../../render/atlas";
import { terrainColor } from "../../../accessibility/terrainPalettes";
import { treeBeds } from "../../../game/geometry/treeFootprint";
import { frontCorner, placeObject } from "../../../game/render/objectPlacement";
import { placementFeedback, placementRewardTiles, placementRewardFrame, type PlacementFeedback } from "../../../game/render/placementFeedback";
import { TILE_W, tileCenterIso, tileDiamondCorners, worldToIso } from "../../../game/render/iso";
import type { Point } from "../../../game/models/types";
import { decorationLift, naturalFootLip } from "./propGround";
import { firstFairwayPropScale } from "./firstFairwayProps";
import type { OverlaysDiagnosticsLayers, OverlayTickInput } from "./overlaysDiagnosticsScene";

/** A single pointer-transparent preview, with no course or atlas ownership. */
export function createPlacementScene(layers: OverlaysDiagnosticsLayers) {
  const foliage = fallbackFoliage();
  const textures = plantingTextures();
  const root = new PIXI.Container();
  root.label = "placement-preview";
  root.eventMode = "none";
  const footprint = new PIXI.Graphics(), prop = new PIXI.Sprite(), puff = new PIXI.Graphics();
  const deck = new PIXI.Graphics();
  root.addChild(footprint, prop, puff, deck);
  layers.fx.addChild(root);
  const label = new PIXI.Text({ text: "", style: { fontFamily: "system-ui", fontSize: 14, fontWeight: "bold",
    fill: 0xfff8d6, stroke: { color: 0x193227, width: 4, join: "round" } } });
  label.anchor.set(.5, 0);
  label.eventMode = "none";
  label.label = "placement-cost";
  layers.screenOverlay.addChild(label);
  let quote: PlacementFeedback | null = null;
  let wizard: { label: string; valid: boolean } | null = null;
  let treeLie = false;
  let shrubLie = false;
  let previousPlacement: OverlayTickInput["placement"];
  const redraw = (input: OverlayTickInput, tile: Point | null) => {
    footprint.clear();
    deck.clear();
    wizard = null;
    const bed = tile && treeBeds(input.course).get(tile.y * input.course.width + tile.x);
    treeLie = !!bed;
    shrubLie = !!bed?.shrub;
    if (tile && input.placement?.tool.kind === "hole") {
      const { tool, multiplier, cash } = input.placement;
      const { x, y } = tile;
      const course = input.course;
      const site = markerSiteIssue(course, tile);
      if (site) wizard = { label: site, valid: false };
      else if (tool.tee && x === tool.tee.x && y === tool.tee.y) {
        // The pointer is still resting on the just-placed tee. Prompt the
        // next action here. A second click still runs the normal validation.
        wizard = { label: t("designStudio.aim"), valid: true };
      } else if (tool.tee) {
        const plan = holePlacement(course, tool.index, tool.tee, tile, multiplier, cash);
        const yards = Math.round(Math.hypot(x - tool.tee.x, y - tool.tee.y) * course.yardsPerTile);
        if (plan.error !== null) wizard = { label: plan.error, valid: false };
        else {
          const result = localHoleEligibility(plan.course, tool.index);
          const details = [yards + " yd", result.par && "Par " + result.par, formatCurrency(plan.cost)].filter(Boolean).join(" · ");
          wizard = { label: result.canOpen ? details : details + "\n" + result.blockers[0], valid: result.canOpen };
        }
      } else {
        const cost = computeTerrainChangeCost(course.tiles[y * course.width + x], "tee", multiplier, course.theme).net;
        wizard = { label: (cost > cash ? "Need " : "Tee · ") + formatCurrency(cost), valid: cost <= cash };
      }
      const color = wizard.valid ? 0xd5ff9e : 0xff9476;
      const height = input.surfaceHeightAt(x + .5, y + .5);
      const ring = tileDiamondCorners(x, y, height, input.rotation);
      footprint.poly(ring.flatMap(p => [p.x, p.y])).fill({ color, alpha: .65 }).stroke({ color, width: 2 });
      if (tool.tee && (tool.tee.x !== x || tool.tee.y !== y)) {
        const c = tileCenterIso(x, y, height, input.rotation);
        footprint.moveTo(c.x, c.y).lineTo(c.x, c.y - 25).stroke({ width: 2, color: 0xffffff });
        footprint.poly([c.x, c.y - 25, c.x + 14, c.y - 21, c.x, c.y - 16]).fill({ color: 0xd54633 });
      }
    }
    prop.visible = false;
    quote = tile && input.placement ? placementFeedback(input.course, tile, input.placement) : null;
    if (!quote || !input.placement) return;
    const { fp, valid, frame, anchor, flip, width } = quote;
    const tool = input.placement.tool;
    const color = valid ? 0xf7e7a2 : 0xff907b;
    const corner = frontCorner(fp, input.rotation);
    // A single-tile prop samples its own grade. Only a building uses
    // the engineered support height at the front of a wider footprint.
    const specimen = tool.kind === "decor" ? specimenFrame(tool.item, input.course.theme) : undefined;
    const cactus = tool.kind === "decor" && importedCactus(tool.item, input.course.theme);
    const location = tool.kind === "nature" || specimen || cactus
      ? tileCenterIso(fp.x, fp.y, input.surfaceHeightAt(fp.x + .5, fp.y + .5), input.rotation)
      : placeObject(fp, tool.kind === "decor" ? input.surfaceHeightAt(fp.x + .5, fp.y + .5)
        : quote.grade ?? input.surfaceHeightAt(corner.x, corner.y), input.rotation).position;
    if (quote.treeBed) {
      const outline = quote.treeBed.ring.flatMap(({ x, y }) => {
        const point = worldToIso(x, y, input.surfaceHeightAt(x, y), input.rotation);
        return [point.x, point.y];
      });
      footprint.poly(outline).fill({ color: terrainColor(input.colorVision, "rough"), alpha: .66 })
        .stroke({ color, width: 2.2, join: "round" });
    } else {
      for (let x = fp.x; x < fp.x + fp.w; x++) for (let y = fp.y; y < fp.y + fp.d; y++) {
        if (x < 0 || y < 0 || x >= input.course.width || y >= input.course.height) continue;
        const ring = tileDiamondCorners(x, y, input.surfaceHeightAt(x+.5,y+.5), input.rotation);
        footprint.poly(ring.flatMap(p=>[p.x,p.y])).fill({ color, alpha: .22 }).stroke({ color, width: 1.8 });
      }
    }
    if (quote.nearbyPin) {
      const { pin } = quote.nearbyPin;
      const center = (x: number, y: number) => tileCenterIso(x, y, input.surfaceHeightAt(x + .5, y + .5), input.rotation);
      const start = center(fp.x, fp.y);
      const end = center(pin.x, pin.y);
      const steps = Math.ceil(Math.hypot(start.x - end.x, start.y - end.y) / 8);
      for (let i = 1; i < steps; i++) {
        const u = i / steps;
        footprint.circle(start.x + u * (end.x - start.x), start.y + u * (end.y - start.y), 1.25);
      }
      footprint.fill({ color, alpha: .92 });
      footprint.ellipse(end.x, end.y, 7, 3.5).stroke({ color, width: 1.4 });
    }
    if (tool.kind === "decor" && (tool.item.kind === "bridge" || tool.item.kind === "boardwalk")) {
      drawCrossing(deck, tool.item.kind, fp, input.rotation, input.surfaceHeightAt, input.course.theme);
      deck.tint = valid ? 0xffffff : 0xff8875;
      deck.alpha = valid ? .7 : .48;
      return;
    }
    const imported = tool.kind === "nature" || tool.kind === "decor"
      ? importedPlantArt(input.course.theme, tool.item) : undefined;
    const painted = imported && foliage.get(imported.frame);
    if (cactus && !painted) {
      drawCactus(deck, location, flip);
      deck.tint = valid ? 0xffffff : 0xff8875;
      deck.alpha = valid ? .7 : .48;
      return;
    }
    const planting = tool.kind === "decor" && (tool.item.kind === "flower_bed" || tool.item.kind === "planter")
      ? plantedDecor(input.course, input.effectiveTiles, { ...tool.item, x: fp.x, y: fp.y }, seasonalPlantClimate(input.seasonalVisualState))
      : undefined;
    const texture = painted ?? (planting?.art && textures.get(planting.art))
      ?? getPropFrame(input.course.theme, input.graphicsQuality, specimen ?? frame)
      ?? foliage.get(specimen ?? frame);
    if (!texture) return;
    const natureScale = tool.kind !== "nature" ? 1
      : input.firstFairway && input.course.theme === "parkland" ? firstFairwayPropScale(tool.item.type) : nativeCrownScale(frame);
    prop.texture = texture;
    const shownFrame = painted ? imported.frame : specimen ?? frame;
    const shownWidth = painted && tool.kind === "nature"
      ? .72 * naturalPropScale(imported, input.placement.seed, { ...tool.item, x: fp.x, y: fp.y }) * importedCrownScale(imported)
      : (tool.kind === "decor" && shownFrame === "desert_tree_saguaro" ? .55 : width) * natureScale;
    const scale = shownWidth * TILE_W / texture.width;
    prop.scale.set((flip ? -1 : 1) * scale, scale);
    const rootAnchor = trunkAnchor(shownFrame) ?? (painted && tool.kind === "nature" ? imported.anchor : anchor);
    prop.anchor.set(rootAnchor[0], rootAnchor[1]);
    const lift = tool.kind === "decor" ? decorationLift(tool.item.kind) : 0;
    const lip = tool.kind === "nature" && tool.item.type !== "tree" ? naturalFootLip(texture.width * scale) : 0;
    const art = tool.kind === "building" ? buildingArtPosition(tool.type, location) : location;
    prop.position.set(art.x, art.y + lip - lift);
    if (planting) {
      prop.scale.x *= planting.seasonal.scaleX;
      prop.scale.y *= planting.seasonal.scaleY;
    }
    prop.tint = valid ? planting?.seasonal.tint ?? 0xffffff : 0xff8875;
    prop.alpha = valid ? .7 : .48;
    prop.visible = true;
  };
  let lastReceipt: OverlayTickInput["placed"];
  let rewardTiles: readonly Point[] = [];
  let rewardVisible = false;
  puff.label = "placement-ground-reward";
  return {
    tick(input: OverlayTickInput, tile: Point | null, dirty: boolean) {
      if (dirty || previousPlacement !== input.placement) {
        redraw(input, tile);
        previousPlacement = input.placement;
      }
      const receipt = input.placed;
      const age = receipt ? performance.now() - receipt.at : Infinity;
      const settled = receipt && age >= 0 && age < 940 ? receipt : null;
      const stillOnItem = !tile || (tile.x === settled?.x && tile.y === settled?.y);
      const paid = settled && settled.kind !== "markers" && (stillOnItem || !quote) ? settled : null;
      const hover = input.paintHover;
      const brush = input.terrainStrokePreview ?? (hover && tile && hover.tile.x === tile.x && hover.tile.y === tile.y
        && hover.preview.changedCount > 0 ? hover.preview : null);
      const inspectLie = treeLie && !wizard && !paid && !quote && !brush
        && !input.playerShotPreview && !input.playerShotPlayback;
      const point = wizard ? tile : paid ?? (quote || brush || inspectLie ? tile : null);
      if (point) {
        const at = input.worldPointToScreen(point.x+.5, point.y+.5, input.surfaceHeightAt(point.x+.5, point.y+.5));
        const valid = wizard ? wizard.valid : inspectLie || paid || (quote ? quote.valid : brush?.affordable && brush.changedCount > 0);
        const price = paid?.cost ?? quote?.cost ?? brush?.net ?? 0;
        const priceText = !valid ? "× " + (price ? formatCurrency(price) : "") :
          (paid ? "✓ " : "") + (price < 0 ? "+" : "") + formatCurrency(Math.abs(price));
        const near = !paid && quote?.nearbyPin;
        const priceWithDistance = near
          ? priceText + " · " + t("treeSiting.distance", { yards: near.yards, hole: near.holeNumber })
          : priceText;
        const text = wizard ? wizard.label : inspectLie ? t(shrubLie ? "treeSiting.shrubLie" : "treeSiting.roughLie")
          : !paid && quote?.treeBed ? `${priceWithDistance}\n${t("treeSiting.roughPreview")}` : priceWithDistance;
        if (label.text !== text) label.text = text;
        label.tint = valid ? 0xffffff : 0xff9990;
        label.alpha = paid && !input.reducedMotion ? Math.min(1, (940-age)/280) : 1;
        const size = input.viewportSize;
        const rise = paid && !input.reducedMotion ? 10 * age / 940 : 0;
        // Keep the full quote inside the canvas at side edges.
        const inset = size ? Math.min(size.width / 2, label.width / 2 + 7) : 0;
        const x = size ? Math.max(inset, Math.min(size.width - inset, at.x)) : at.x;
        const y = size && at.y + 24 + label.height > size.height ? at.y - 19 - label.height : at.y + 19;
        label.position.set(x, y - rise);
      }
      label.visible = !!point;
      if (receipt !== lastReceipt) {
        rewardTiles = receipt ? placementRewardTiles(receipt) : [];
        lastReceipt = receipt;
      }
      const animated = !input.reducedMotion && input.animationsEnabled !== false;
      const reward = receipt && placementRewardFrame(age, animated);
      if (reward || rewardVisible) puff.clear();
      rewardVisible = !!reward;
      if (reward) {
        const { progress, alpha } = reward;
        // Settle light into the actual changed ground, including the whole drag.
        // Sampling is bounded and cached; this never reads pricing or modifies land.
        for (let i = 0; i < rewardTiles.length; i++) {
          const tile = rewardTiles[i];
          const height = input.surfaceHeightAt(tile.x + .5, tile.y + .5);
          const ring = tileDiamondCorners(tile.x, tile.y, height, input.rotation);
          puff.poly(ring.flatMap(p => [p.x, p.y]))
            .fill({ color: 0xe4f4ba, alpha })
            .stroke({ color: 0xf6e6ad, width: 1.2, alpha: alpha * 1.7 });
          if (animated && i % 3 === 0) {
            const center = tileCenterIso(tile.x, tile.y, height, input.rotation);
            const phase = i * 2.39996;
            const spread = 5 + progress * 15;
            // Seed-like flecks lift briefly then settle, without obscuring the prop.
            const lift = 14 * Math.sin(progress * Math.PI);
            puff.ellipse(center.x + Math.cos(phase) * spread,
              center.y + Math.sin(phase) * spread * .45 - lift,
              2 * (1 - progress) + .5, 1.1)
              .fill({ color: i % 2 ? 0xf4df9b : 0xe5edbd, alpha: alpha * 2 });
          }
        }
        if (animated && receipt && receipt.kind === "landscape") {
          const center = tileCenterIso(receipt.x, receipt.y,
            input.surfaceHeightAt(receipt.x + .5, receipt.y + .5), input.rotation);
          // The back of a full ring cuts across the trunk. Keep the glint
          // on the near ground, open around the newly planted object.
          const radius = 15 + progress * 21;
          for (let step = 0; step <= 16; step++) {
            const angle = Math.PI * (step / 12 - 1 / 6);
            const x = center.x + Math.cos(angle) * radius;
            const y = center.y + Math.sin(angle) * radius * .48;
            if (!step) puff.moveTo(x, y);
            else puff.lineTo(x, y);
          }
          puff.stroke({ width: 2 * (1 - progress), color: 0xffefbb, alpha: alpha * 2 });
        }
      }
    },
    destroy() { root.destroy({ children: true }); label.destroy(); textures.destroy(); foliage.destroy(); },
  };
}
