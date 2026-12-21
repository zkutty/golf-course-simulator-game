import type { Container } from "pixi.js";
import { LIVE } from "../../../game/live/liveConfig";
import { isoDepth, worldToIso } from "../../../game/render/iso";
import type { RenderSnapshot } from "../RenderSnapshot";
import { createParkingCar, type createParkingArtCache } from "./parkingCarArt";
import type { ParkingLayout } from "./parkingLayout";
import { parkingVisits, visitPose, type ParkingClock, type ParkingDay } from "./parkingVisits";

interface CarEntry {
  car: ReturnType<typeof createParkingCar>;
  style: number;
  frame: number;
}

/** Driven by the existing Pixi ticker, on the same clock as the golfers.
 * Only visible vehicles have a raster. A stationary sprite keeps its texture. */
export function createParkingTraffic(objects: Container, art: ReturnType<typeof createParkingArtCache>) {
  const cars = new Map<string, CarEntry>();
  let lot: { layout: ParkingLayout; elevation: number; snapshot: RenderSnapshot } | undefined;
  let day: ParkingDay | undefined;
  let relaxed = false;
  let completed = -1, admitted = -1, frame = 0;
  let arrivals: ParkingDay["arrivals"] | undefined;
  let visits: ReturnType<typeof parkingVisits> = [];

  function clear() {
    for (const entry of cars.values()) entry.car.destroy();
    cars.clear();
    visits = [];
    lot = undefined;
    day = undefined;
    arrivals = undefined;
  }

  function setLot(snapshot: RenderSnapshot, layout: ParkingLayout, elevation: number) {
    if (lot?.snapshot.graphicsQuality !== snapshot.graphicsQuality) clear();
    lot = { layout, elevation, snapshot };
    completed = -1;
  }

  function tick(clock: ParkingClock | null, animate: boolean, left: number, right: number, top: number, bottom: number) {
    if (!lot) return;
    const { snapshot, layout, elevation } = lot;
    const { rotation, graphicsQuality, surfaceHeightAt } = snapshot;
    if (relaxed !== !!clock?.relaxed || day !== clock?.day || arrivals !== clock?.day.arrivals || admitted !== (clock?.day.nextArrivalIdx ?? 0)
      || completed !== (clock?.day.roundsFinished ?? 0)) {
      day = clock?.day;
      arrivals = day?.arrivals;
      admitted = day?.nextArrivalIdx ?? 0;
      completed = day?.roundsFinished ?? 0;
      relaxed = !!clock?.relaxed;
      visits = parkingVisits(layout, day, relaxed);
    }
    frame++;
    const seconds = (clock?.minute ?? 0) / (relaxed ? LIVE.relaxedMinuteRate : LIVE.speed["1x"]);
    for (const visit of visits) {
      const p = visitPose(visit, seconds, animate);
      if (!p || p.opacity <= 0) continue;
      let h = elevation;
      if (p.onDrive && layout.drive) {
        const d = (p.x-layout.drive.x)*layout.drive.dx + (p.y-layout.drive.y)*layout.drive.dy;
        h += (surfaceHeightAt(p.x,p.y) - elevation) * Math.min(1, Math.max(0, 2*d));
      }
      const screen = worldToIso(p.x, p.y, h, rotation);
      if (screen.x < left || screen.x > right || screen.y < top || screen.y > bottom) continue;
      const key = visit.group ?? "staff-" + visit.style;
      let entry = cars.get(key);
      if (!entry || entry.style !== visit.style) {
        entry?.car.destroy();
        const car = createParkingCar(visit.style, graphicsQuality, art);
        entry = { car, style: visit.style, frame };
        cars.set(key, entry);
        objects.addChild(car.sprite);
      }
      entry.frame = frame;
      const { car } = entry;
      car.sprite.visible = true;
      car.sprite.position.set(screen.x, screen.y);
      car.sprite.alpha = p.opacity;
      car.sprite.zIndex = isoDepth(p.x, p.y, h, rotation);
      car.pose(p.angle - rotation*Math.PI/180, p.braking, p.signaling, p.steer, p.travel,
        visit.bay.side < 0 ? -1 : 1);
    }
    for (const [id, entry] of cars) {
      if (entry.frame === frame) continue;
      entry.car.sprite.visible = false;
      // Avoid thrashing on a camera pan across the cull boundary.
      if (frame - entry.frame > 90) {
        entry.car.destroy();
        cars.delete(id);
      }
    }
  }
  return { tick, setLot, clear };
}
