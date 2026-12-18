import { Container, Graphics } from "pixi.js";
import { describe, expect, it, vi } from "vitest";
import { PROPERTY_ASSET_SPECS } from "../../../game/property/property";
import type { PropertyAsset, PropertyAssetKind } from "../../../game/property/types";
import { ISO_ROTATIONS, isoDepth, worldToIso, type IsoRotation } from "../../../game/render/iso";
import type { LandTheme } from "../../../game/models/types";
import type { RenderSnapshot } from "../RenderSnapshot";
import { createPropertyAssetsSceneSystem } from "./propertyAssetsScene";
import { drawPropertyFooting, drawSafetyDetails } from "./propertyDetails";
import { propertyBuildings } from "./propertyGround";

function asset(kind: PropertyAssetKind): PropertyAsset {
  const spec = PROPERTY_ASSET_SPECS[kind];
  return { id:kind, kind, category:spec.category, name:spec.label, tier:2, condition:1, enabled:true,
    x:12, y:7, width:spec.footprint[0], height:spec.footprint[1], price:0, capacity:spec.baseCapacity };
}

function render(assets:PropertyAsset[], theme:LandTheme, rotation:IsoRotation, surveyMode=false) {
  const objects = new Container();
  const scene = createPropertyAssetsSceneSystem(objects);
  scene.create?.({course:{theme,property:{assets},width:120,height:90},
    surfaceHeightAt:()=>2, rotation, graphicsQuality:"high", surveyMode} as unknown as RenderSnapshot);
  const results = objects.children.map(obj => {
    const g = obj as Graphics;
    const colors = g.context.instructions.map(i => "style" in i.data && typeof i.data.style === "object" ? i.data.style.color : undefined);
    const {minX,maxX,minY,maxY} = g.getLocalBounds();
    return {colors,minX,maxX,minY,maxY,depth:g.zIndex};
  });
  scene.destroy?.();
  expect(objects.children).toHaveLength(0);
  return results;
}

describe("property art on the parcel", () => {
  const kinds = Object.values(PROPERTY_ASSET_SPECS)
    .filter(spec=>spec.category !== "access" || spec.kind === "shuttle").map(s=>s.kind);
  it.each(["parkland","links","desert"] as const)("keeps all 25 non-parking facilities anchored in %s", theme => {
    const parcels = kinds.map(k=>Object.freeze(asset(k)));
    expect(parcels).toHaveLength(25);
    for (const rotation of ISO_ROTATIONS) {
      const draws = render(parcels,theme,rotation);
      expect(draws.length).toBe(parcels.length);
      draws.forEach(({minX,maxX,minY,maxY,depth,colors},i)=>{
        const a = parcels[i];
        expect(depth).toBe(isoDepth(a.x+a.width/2,a.y+a.height/2,2,rotation));
        expect([minX,maxX,minY,maxY].every(Number.isFinite)).toBe(true);
        expect(maxX).toBeGreaterThan(minX);
        expect(maxY).toBeGreaterThan(minY);
        if (["community","resort","clubhouse"].includes(a.category)) {
          expect(colors).toContain(0x1c291f);
          expect(colors).toContain(0x473527);
          const sites = propertyBuildings(a);
          expect(sites.length).toBeGreaterThan(0);
          expect(sites.every(p=>p.u>0 && p.u<a.width && p.v>0 && p.v<a.height)).toBe(true);
        }
      });
    }
  });

  it("keeps main and overflow cars independent through closure, resurfacing and removal", () => {
    const objects = new Container();
    const scene = createPropertyAssetsSceneSystem(objects);
    const main = asset("parking");
    const overflow = { ...asset("overflow_parking"), x: 26 };
    const snapshot = (assets: PropertyAsset[]) => ({
      course: { theme: "links", property: { assets }, width: 120, height: 90, tiles: Array(120 * 90).fill("rough") },
      surfaceHeightAt: () => 2, rotation: 0, graphicsQuality: "high",
    } as unknown as RenderSnapshot);
    const cars = () => {
      scene.tickParking(null, true, -10000, 10000, -10000, 10000);
      return objects.children.filter(child => child.label?.startsWith("parking-car:"));
    };
    scene.create?.(snapshot([main, overflow]));
    expect(cars()).toHaveLength(4);
    scene.update?.(snapshot([{ ...main, enabled: false }, overflow]));
    const overflowCars = cars();
    expect(overflowCars).toHaveLength(2);
    scene.update?.(snapshot([{ ...main, constructionDaysRemaining: 1 }, overflow]));
    expect(cars().every(car => overflowCars.includes(car))).toBe(true);
    scene.update?.(snapshot([{ ...main, surface: "paver" }]));
    expect(cars()).toHaveLength(2);
    expect(overflowCars.every(car => car.destroyed)).toBe(true);
    scene.destroy?.();
    expect(objects.children).toHaveLength(0);
  });

  it("keeps operational connections out of the landscape and uses saved stations when available", () => {
    const lodge = {...asset("lodge"), x:65};
    const shuttle = asset("shuttle");
    const plot = asset("putting_green");
    const [bus,,empty] = render([shuttle,lodge,plot],"parkland",0);
    expect(bus.colors).not.toContain(0xf5cb63);
    expect(empty.colors.filter(c=>c===0x38382c)).toHaveLength(2);
    plot.stations = [{id:"cup",kind:"cup",capacity:2,x:14,y:10}];
    const [surveyBus,,cup] = render([shuttle,lodge,plot],"parkland",0,true);
    expect(surveyBus.colors).toContain(0xf5cb63);
    expect(cup.colors.filter(c=>c===0x38382c)).toHaveLength(1);
  });

  it("draws the exposed side of a graded plot only on the downhill edge", () => {
    for (const rotation of ISO_ROTATIONS) {
      const g = new Graphics();
      const fill = vi.spyOn(g,"fill");
      const lot = asset("spa");
      drawPropertyFooting(g,lot,2,rotation,()=>3,"parkland");
      expect(fill).not.toHaveBeenCalled();
      drawPropertyFooting(g,lot,2,rotation,()=>1,"parkland");
      expect(fill).toHaveBeenCalledTimes(lot.width+lot.height);
      g.destroy();
    }
  });

  it("connects the net to each post on a sloping plot in every camera direction", () => {
    const net = asset("netting");
    const spans = Math.ceil(net.width/1.8);
    const grade = (x:number,y:number) => Math.sin(x) + y/2;
    for (const rotation of ISO_ROTATIONS) {
      const g = new Graphics();
      const line = vi.spyOn(g,"lineTo");
      drawSafetyDetails(g,net,grade,rotation,"parkland");
      for (let i=1;i<=spans;i++) {
        const x = net.x+net.width*i/spans, y = net.y+net.height*i/spans;
        const p = worldToIso(x,y,grade(x,y),rotation);
        expect(line).toHaveBeenCalledWith(p.x,p.y-18-net.tier*2);
      }
      g.destroy();
    }
  });

  it("leaves an unfinished site in construction until architecture is available", () => {
    const bar = asset("bar");
    const [building] = render([bar],"links",0);
    const [construction] = render([{...bar,constructionDaysRemaining:1}],"links",0);
    expect(building.colors).toContain(0x473527);
    expect(construction.colors).not.toContain(0x473527);
    expect(construction.colors).toContain(0xe0a32f);
  });
});
