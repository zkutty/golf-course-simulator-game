import { describe, expect, it } from "vitest";
import { LIVE } from "../../../game/live/liveConfig";
import type { Course, Point } from "../../../game/models/types";
import type { PropertyAsset } from "../../../game/property/types";
import { parkingLayout } from "./parkingLayout";
import { parkingApproach, parkingManeuver, relaxedTraffic } from "./parkingMotion";
import { parkingVisits, visitPose, type ParkingDay } from "./parkingVisits";

// Rotate the entire site, including an elbow upstream of the entrance.
function site(turns = 0, offset = 0) {
  function tile(x: number, y: number) {
    for (let i = 0; i < turns; i++) [x, y] = [(i % 2 ? 5 : 4)-y, x];
    return { x: x + 20, y: y + 20 };
  }
  const lot = { kind: "parking", x: 20, y: 20, width: turns % 2 ? 5 : 6, height: turns % 2 ? 6 : 5,
    pedestrianRoute: { points: [tile(0,4),tile(0,5)] } } as PropertyAsset;
  const road = { id: "property-road-starter", kind: "road", enabled: true,
    route: { points: [tile(10,1+offset), ...Array.from({length: 6}, (_,i) => tile(10-i,2+offset))] } };
  return parkingLayout({ property: { assets: [road,lot] } } as Course, lot);
}

const speed = LIVE.speed["1x"];
function roster(): ParkingDay {
  const arrivals = Array.from({length: 16}, (_, i) => ({
    groupId: String(i), atMinute: (50 + i * 12) * speed,
  }));
  return { arrivals: [arrivals[0], ...arrivals], groups: [{id: "0", startedAt: 50*speed, finishedAt: 134*speed}],
    roundsFinished: 4, nextArrivalIdx: 9 };
}

describe("parking at the clubhouse", () => {
  it("reserves one stall per represented party and clears the drive before admitting oncoming cars", () => {
    const day = roster();
    const visits = parkingVisits(site(), day);
    const booked = visits.filter(v => v.group);
    const first = booked[0];
    expect(booked.filter(v => v.group === "0")).toHaveLength(1);
    expect(first.depart).toBeGreaterThanOrEqual(134);
    expect(first.end).toBeLessThan(Infinity);
    expect(booked.some(v => v.bay === first.bay && v.start > first.end)).toBe(true);
    expect(booked.filter(v => v.start < first.end && v.parked > first.depart)).toHaveLength(0);
    expect(visitPose(first, first.start - .1, true)).toBeUndefined();
    expect(visitPose(first, first.start + .1, false)).toBeUndefined();
    expect(visitPose(first, first.parked, false)).toMatchObject({x: first.bay.x, y: first.bay.y});
    expect(visitPose(first, first.end, true)).toBeUndefined();
    const restored = parkingVisits(site(), structuredClone(day)).find(v => v.group === "0")!;
    expect(visitPose(restored, first.depart + 1, true)).toEqual(visitPose(first, first.depart + 1, true));
    expect(parkingVisits(site()).filter(v => !v.group)).toHaveLength(2);
  });

  it.each([0,1,2,3])("keeps the full-size pickup continuous in both directions at orientation %i", turns => {
    const lot = site(turns);
    const path = parkingApproach(lot);
    const trips = parkingVisits(lot, roster()).filter(v => v.group);
    expect(trips.length).toBeGreaterThanOrEqual(4);
    for (const {bay} of trips) for (const leaving of [false,true]) {
      const trip = parkingManeuver(lot,path,bay,1.055,leaving)!;
      const parked = trip.sample(leaving ? 0 : trip.duration);
      expect(parked.x).toBeCloseTo(bay.x, 6);
      expect(parked.y).toBeCloseTo(bay.y, 6);
      expect(Math.cos(parked.angle-bay.angle)).toBeCloseTo(1, 6);
      let prev = trip.sample(0), stopped = 0, step = 0, rotation = 0, gap = Infinity;
      const neighbors = lot.bays.filter(b => b !== bay);
      for (let i = 1; i <= trip.duration * 120; i++) {
        const p = trip.sample(i/120);
        const d = Math.hypot(p.x-prev.x, p.y-prev.y);
        step = Math.max(step, d);
        rotation = Math.max(rotation, Math.acos(Math.cos(p.angle-prev.angle)));
        if (d < 1e-8) stopped++;
        for (const other of neighbors) gap = Math.min(gap, separation(p,other));
        prev = p;
      }
      expect(step).toBeLessThan(.018);
      expect(rotation).toBeLessThan(.04);
      expect(gap).toBeGreaterThan(0);
      if (leaving) expect(stopped).toBeGreaterThan(48);
    }
  });

  it("merges a half-tile centre offset without losing the near row or jumping at the kerb", () => {
    const lot = {kind:"parking",x:105, y:61, width:6, height:5, pedestrianRoute:{points:[{x:107,y:65},{x:107,y:66}]}} as PropertyAsset;
    const road = {id:"property-road-starter", kind:"road", enabled:true,
      route:{points:Array.from({length:27}, (_,i) => ({x:107, y:35+i}))}};
    const layout = parkingLayout({property:{assets:[road,lot]}} as Course,lot);
    const visits = parkingVisits(layout,roster());
    expect(visits.filter(v => v.enter)).toHaveLength(7);
    expect(visits.filter(v => !v.group)).toHaveLength(2);
    for (const {enter,leave} of visits) for (const trip of [enter,leave]) {
      if (!trip) continue;
      let prev = trip.sample(0), step = 0;
      for (let i = 1; i <= trip.duration*120; i++) {
        const p = trip.sample(i/120);
        step = Math.max(step,Math.hypot(p.x-prev.x,p.y-prev.y));
        prev = p;
      }
      expect(step).toBeLessThan(.018);
    }
  });

  it.each([0, 1, 2, 3])("paces the drive, aisle and turn against a real walker at orientation %i", turns => {
    const day = roster();
    const lot = site(turns);
    const walk = LIVE.relaxedMinuteRate / LIVE.pace.walkPerTile;
    const visit = parkingVisits(lot, day, true).find(v => v.group === "0")!;
    expect(visit.parked).toBeLessThan(day.arrivals[0].atMinute / LIVE.relaxedMinuteRate);
    expect(visit.depart).toBeCloseTo(day.groups![0].finishedAt! / LIVE.relaxedMinuteRate, 6);
    for (const trip of [visit.enter!, visit.leave!]) {
      let prev = trip.sample(0), cruise = 0, turning = 0, hold = 0;
      for (let i = 1; i <= trip.duration * 120; i++) {
        const p = trip.sample(i / 120);
        const velocity = Math.hypot(p.x - prev.x, p.y - prev.y) * 120;
        if (p.onDrive) cruise = Math.max(cruise, velocity);
        if (Math.abs(p.steer) > .1) turning = Math.max(turning, velocity);
        if (velocity < 1e-8) hold++;
        expect(velocity).toBeLessThanOrEqual(relaxedTraffic.road + .001);
        prev = p;
      }
      expect(cruise).toBeGreaterThan(walk * 2);
      expect(turning).toBeGreaterThan(walk * .4);
      expect(turning).toBeLessThan(walk * .6);
      if (trip === visit.leave) expect(hold).toBeGreaterThan(48);
    }
  });

  it("reserves the path opening and the turning apron of a corner driveway", () => {
    const plan = site(0, 2);
    expect(plan.bays.every(b => b.side > 0 || b.along > 2.12)).toBe(true);
    expect(plan.footway).toBeDefined();
    expect(plan.bays.every(b => Math.hypot(b.x-plan.walk!.x,b.y-plan.walk!.y) > 1.25)).toBe(true);
    expect(parkingVisits(plan, roster()).some(v => v.enter)).toBe(true);
  });
});

// Separating axes for two pickup footprints with a little mirror clearance.
function separation(a: Point & {angle: number}, b: Point & {angle: number}) {
  let gap = -Infinity;
  for (const t of [a.angle,b.angle,a.angle+Math.PI/2,b.angle+Math.PI/2]) {
    const r = (angle: number) => Math.abs(Math.cos(t-angle))*.54 + Math.abs(Math.sin(t-angle))*.25;
    gap = Math.max(gap, Math.abs((a.x-b.x)*Math.cos(t)+(a.y-b.y)*Math.sin(t))-r(a.angle)-r(b.angle));
  }
  return gap;
}
