import * as PIXI from "pixi.js";
import { overlapsPlay } from "../../../game/property/arrivalOverlap";
import { getBiomeDefinition } from "../../../game/models/biomes";
import { isoDepth, worldToIso } from "../../../game/render/iso";
import type { RenderSnapshot } from "../RenderSnapshot";
import { drawPropertyArchitecture } from "./propertyArchitecture";
import { drawPracticeDetails, drawPropertyFooting, drawSafetyDetails, drawShuttle } from "./propertyDetails";
import { drawPropertyGround } from "./propertyGround";
import { drawParkingGround, drawAccessBarrier } from "./parkingGround";
import { createParkingArtCache } from "./parkingCarArt";
import { createParkingTraffic } from "./parkingTraffic";
import { parkingLayout } from "./parkingLayout";
import { drawFirstFairwayArrival, drawClubhouseWalk, drawValet } from "./firstFairwayArrival";
import type { RenderSceneSystem } from "../SceneSystemHost";

export interface PropertyAssetsSceneSystem extends RenderSceneSystem {
  readonly id: "propertyAssets";
  contentCount(): number;
  tickParking: ReturnType<typeof createParkingTraffic>["tick"];
}

export interface PropertyAssetsSceneDependencies {
  readonly createGraphics?: () => PIXI.Graphics;
}

/** Owns the deterministic M31-M33 vector footprints added directly to objects. */
export function createPropertyAssetsSceneSystem(
  objects: PIXI.Container,
  dependencies: PropertyAssetsSceneDependencies = {},
): PropertyAssetsSceneSystem {
  const createGraphics = dependencies.createGraphics ?? (() => new PIXI.Graphics());
  let graphics: PIXI.Graphics[] = [];
  let assetCount = 0;
  const parkingArt = createParkingArtCache();
  const lots = new Map<string, ReturnType<typeof createParkingTraffic>>();

  const clear = () => {
    for (const graphic of graphics) {
      graphic.parent?.removeChild(graphic);
      graphic.destroy();
    }
    graphics = [];
    assetCount = 0;
  };

  const render = (snapshot: RenderSnapshot) => {
    clear();
    const active = new Set<string>();
    const { course, rotation, surfaceHeightAt } = snapshot;
    const themeColors = {
      parkland: { access: 0x6f7775, practice: 0x78a95f, clubhouse: 0xb88c53, resort: 0x668da8, community: 0xc18c72, safety: 0x477a4d },
      links: { access: 0x777b79, practice: 0x91a65e, clubhouse: 0xa88d64, resort: 0x648ca1, community: 0xb79072, safety: 0x5d7848 },
      desert: { access: 0x81756a, practice: 0x6f9c66, clubhouse: 0xb47a4f, resort: 0x66899a, community: 0xc38162, safety: 0x61784f },
    } as const;
    const surfaceColors = { grass: 0x779567, dirt: 0x8c7156, gravel: 0x8b8b83, asphalt: 0x555b5d, paver: 0x9a8068 } as const;
    const structureOwner = getBiomeDefinition(course.theme).content.structures.buildings;
    const colors = themeColors[structureOwner];
    const shuttleAccent = { parkland: 0xf5cb63, links: 0xe0b653, desert: 0x52a19a }[structureOwner];
    const lodgingAssets = (course.property?.assets ?? []).filter((asset) => asset.enabled && ["lodge", "hotel", "cottages"].includes(asset.kind));
    for (const asset of course.property?.assets ?? []) {
      assetCount++;
      const elevation = surfaceHeightAt(
        asset.x + asset.width / 2,
        asset.y + asset.height / 2,
      );
      const graphic = createGraphics();
      if (asset.kind === "road" || asset.kind === "parking" || asset.kind === "overflow_parking" || asset.kind === "valet") {
        const open = asset.enabled && !asset.constructionDaysRemaining;
        if (asset.kind !== "road" && !overlapsPlay(course,asset)) {
          drawPropertyFooting(graphic,asset,elevation,rotation,surfaceHeightAt,structureOwner);
        }
        if (asset.kind === "road") {
          drawFirstFairwayArrival(graphic, snapshot, asset, elevation);
        } else if (asset.kind === "valet") {
          drawValet(graphic, snapshot, asset, elevation, open);
        } else {
          const layout = parkingLayout(course, asset);
          drawParkingGround(graphic, snapshot, asset, elevation, layout);
          if (asset.pedestrianRoute) drawClubhouseWalk(graphic, snapshot, asset, elevation);
          if (open && layout.bays.length) {
            const traffic = lots.get(asset.id) ?? createParkingTraffic(objects, parkingArt);
            lots.set(asset.id, traffic);
            active.add(asset.id);
            traffic.setLot(snapshot, layout, elevation);
          }
        }
        if (!open) drawAccessBarrier(graphic, snapshot, asset, elevation);
        // The long driveway is ground, even when the camera is reversed.
        // It must never cover a tree, a player item or a walking golfer.
        graphic.zIndex = -(course.width + course.height + 1);
        graphic.eventMode = "none";
        objects.addChild(graphic);
        graphics.push(graphic);
        continue;
      }
      const corners = [
        worldToIso(asset.x, asset.y, elevation, rotation),
        worldToIso(asset.x + asset.width, asset.y, elevation, rotation),
        worldToIso(asset.x + asset.width, asset.y + asset.height, elevation, rotation),
        worldToIso(asset.x, asset.y + asset.height, elevation, rotation),
      ];
      const occupied = asset.enabled && !asset.constructionDaysRemaining;
      const building = asset.category === "community" || asset.category === "resort" || asset.category === "clubhouse";
      if (occupied && asset.category !== "safety") {
        drawPropertyFooting(graphic,asset,elevation,rotation,surfaceHeightAt,structureOwner);
      }
      // Leave existing turf visible in a buffer or under a fence. Buildings
      // have their own ground treatment instead of a category-coloured plate.
      if (!occupied || !building && asset.category !== "safety") {
        graphic.poly(corners.flatMap((point) => [point.x, point.y]));
        graphic.fill({ color: asset.surface ? surfaceColors[asset.surface] : colors[asset.category], alpha: occupied ? 0.88 : 0.38 });
        graphic.stroke({ width: asset.enabled ? 1.35 : 1, color: asset.enabled ? 0x5a563b : 0x5d625e, alpha: 0.8 });
      }
      drawPropertyGround(graphic, asset, elevation, rotation, structureOwner === "desert", structureOwner === "links", snapshot.graphicsQuality !== "low",surfaceHeightAt);
      const dwellings: PIXI.Graphics[] = [];
      const residential = asset.kind === "houses" || asset.kind === "condos";
      if (building && !asset.constructionDaysRemaining) {
        const units = residential ? (course.property?.units ?? []).filter(unit => unit.assetId === asset.id) : [];
        const ratio = units.length ? units.filter(unit => unit.householdId).length / units.length : asset.tenure === "sold" ? .72 : 0;
        drawPropertyArchitecture(graphic,asset,elevation,rotation,structureOwner,ratio,snapshot.graphicsQuality !== "low",
          (u,v) => {
            const home = createGraphics();
            home.zIndex = isoDepth(asset.x+u,asset.y+v,elevation,rotation);
            home.eventMode = "none";
            if (!asset.enabled) home.alpha = .66;
            dwellings.push(home);
            return home;
          });
      }
      if (residential) {
        if (asset.tenure === "sold" || asset.tenure === "partnered" || asset.tenure === "retained") {
          for (let stripe = 0; stripe < 6; stripe++) {
            const a = corners[stripe % 4];
            const b = corners[(stripe + 1) % 4];
            const t = (stripe + 1) / 7;
            graphic.circle(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, 1.5);
          }
          graphic.fill({ color: asset.tenure === "sold" ? 0xefe2c7 : asset.tenure === "partnered" ? 0xd5c5ea : 0xb9d8e0, alpha: 0.95 });
        }
        if (asset.tenure === "reacquired") {
          const center = worldToIso(asset.x + asset.width / 2, asset.y + asset.height / 2, elevation, rotation);
          graphic.circle(center.x, center.y - 9, 8);
          graphic.stroke({ width: 2.5, color: 0x3f7750, alpha: 0.95 });
          graphic.moveTo(center.x - 8, center.y - 9);
          graphic.lineTo(center.x - 3, center.y - 14);
          graphic.lineTo(center.x - 2, center.y - 7);
          graphic.stroke({ width: 2.5, color: 0x3f7750, alpha: 0.95 });
        }
      }
      if (asset.category === "resort" && ["lodge", "hotel", "cottages", "spa"].includes(asset.kind)) {
        if (snapshot.hasResortServicePressure) {
          for (let stripe = 0; stripe < 3; stripe++) {
            graphic.moveTo(corners[0].x + stripe * 8, corners[0].y - 5);
            graphic.lineTo(corners[0].x + stripe * 8 + 10, corners[0].y + 5);
          }
          graphic.stroke({ width: 2, color: 0xfff2c4, alpha: 0.95 });
        }
      }
      if (asset.kind === "shuttle") {
        const center = worldToIso(asset.x + asset.width / 2, asset.y + asset.height / 2, elevation, rotation);
        const destination = lodgingAssets[0];
        if (destination && occupied && snapshot.surveyMode) {
          const target = worldToIso(
            destination.x + destination.width / 2,
            destination.y + destination.height / 2,
            surfaceHeightAt(
              destination.x + destination.width / 2,
              destination.y + destination.height / 2,
            ),
            rotation,
          );
          graphic.moveTo(center.x, center.y - 5);
          graphic.lineTo(target.x, target.y - 5);
          graphic.stroke({ width: 2, color: shuttleAccent, alpha: 0.78 });
        }
        if (occupied) drawShuttle(graphic,asset,elevation,rotation,structureOwner);
      }
      if (!asset.enabled) {
        graphic.alpha = .66;
        const center = worldToIso(asset.x + asset.width / 2, asset.y + asset.height / 2, elevation, rotation);
        graphic.moveTo(center.x - 10, center.y - 10);
        graphic.lineTo(center.x + 10, center.y + 10);
        graphic.moveTo(center.x + 10, center.y - 10);
        graphic.lineTo(center.x - 10, center.y + 10);
        graphic.stroke({ width: 3, color: 0xf3eee2, alpha: 0.95 });
      }
      if (asset.category === "practice" && asset.route?.points.length && (snapshot.surveyMode || asset.constructionDaysRemaining)) {
        asset.route.points.forEach((point, index) => {
          const iso = worldToIso(point.x + 0.5, point.y + 0.5, elevation, rotation);
          if (index === 0) graphic.moveTo(iso.x, iso.y);
          else graphic.lineTo(iso.x, iso.y);
        });
        graphic.stroke({ width: 2 + asset.tier * 0.4, color: 0xf7e9a8, alpha: asset.enabled ? 0.9 : 0.35 });
        for (const station of asset.stations ?? []) {
          const iso = worldToIso(station.x + 0.5, station.y + 0.5, elevation, rotation);
          graphic.circle(iso.x, iso.y, station.kind === "target" ? 4 : 3);
          graphic.fill({ color: station.kind === "target" ? 0xe9b84b : 0xfff6d7, alpha: asset.enabled ? 0.95 : 0.35 });
        }
      }
      if (asset.category === "practice") drawPracticeDetails(graphic,asset,elevation,rotation,structureOwner);
      if (asset.category === "safety") drawSafetyDetails(graphic,asset,surfaceHeightAt,rotation,structureOwner);
      if ((asset.constructionDaysRemaining ?? 0) > 0) {
        const first = worldToIso(asset.x, asset.y + asset.height, elevation, rotation);
        const second = worldToIso(asset.x + asset.width, asset.y, elevation, rotation);
        const diagonals = Math.ceil(Math.hypot(asset.width,asset.height));
        for (let i=0;i<=diagonals;i++) {
          const t = i/diagonals;
          const x = first.x+(second.x-first.x)*t, y = first.y+(second.y-first.y)*t;
          graphic.rect(x-2,y-11,4,11);
          graphic.fill({color:0x785332});
          graphic.rect(x-2,y-10,4,4);
          graphic.fill({color:0xffeac0});
        }
        graphic.moveTo(first.x, first.y - 4);
        graphic.lineTo(second.x, second.y - 4);
        graphic.stroke({ width: 4, color: 0xe0a32f, alpha: 0.9 });
      }
      graphic.eventMode = "none";
      // Roads, plot paving and cast shadows sit below every vertical object.
      // The object layer sorts each home against golfers and nearby trees.
      graphic.zIndex = dwellings.length ? -(course.width+course.height+1)
        : isoDepth(asset.x+asset.width/2,asset.y+asset.height/2,elevation,rotation);
      objects.addChild(graphic);
      graphics.push(graphic);
      for (const home of dwellings) {
        objects.addChild(home);
        graphics.push(home);
      }
    }
    for (const [id,traffic] of lots) if (!active.has(id)) {
      traffic.clear();
      lots.delete(id);
    }
    if (!lots.size) parkingArt.clear();
  };

  return {
    id: "propertyAssets",
    create: render,
    update: render,
    tickParking: (...args) => {
      for (const traffic of lots.values()) traffic.tick(...args);
    },
    destroy: () => { for (const traffic of lots.values()) traffic.clear(); lots.clear(); parkingArt.clear(); clear(); },
    contentCount: () => assetCount,
  };
}
