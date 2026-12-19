import { LIVE } from "../../../game/live/liveConfig";
import type { Arrival, TeeGroupState } from "../../../game/live/types";
import { parkingCarLength } from "./parkingCarArt";
import type { ParkingBay, ParkingLayout } from "./parkingLayout";
import { classicTraffic, relaxedTraffic, parkedPose, parkingApproach, parkingManeuver } from "./parkingMotion";

export interface ParkingDay {
  arrivals: readonly Pick<Arrival, "groupId" | "atMinute" | "courseId">[];
  groups?: readonly Pick<TeeGroupState, "id" | "startedAt" | "finishedAt">[];
  roundsFinished: number;
  nextArrivalIdx: number;
}
export interface ParkingClock {
  day: ParkingDay;
  minute: number;
  relaxed?: boolean;
}

type Trip = NonNullable<ReturnType<typeof parkingManeuver>>;
export interface ParkingVisit {
  bay: ParkingBay;
  style: number;
  group?: string;
  enter?: Trip;
  leave?: Trip;
  start: number;
  parked: number;
  depart: number;
  end: number;
}

export function visitPose(visit: ParkingVisit, seconds: number, animate: boolean) {
  if (seconds < visit.start || seconds >= visit.end) return;
  if (seconds < visit.parked) return animate ? visit.enter?.sample(seconds - visit.start) : undefined;
  if (seconds >= visit.depart) return animate ? visit.leave?.sample(seconds - visit.depart) : undefined;
  return parkedPose(visit.bay);
}

/** A small lot illustrates a subset of the tee sheet. Never delay a booking,
 * charge for parking, or assign gameplay capacity from a painted stall.
 * Times are absolute 1× seconds so seeking, pausing and restoring agree. */
export function parkingVisits(layout: ParkingLayout, day?: ParkingDay, relaxed = false) {
  const pace = relaxed ? relaxedTraffic : classicTraffic;
  const minuteRate = relaxed ? LIVE.relaxedMinuteRate : LIVE.speed["1x"];
  const visits: ParkingVisit[] = [];
  const approach = parkingApproach(layout);
  const bays = layout.bays;
  const available: ParkingBay[] = [];
  const staff = (bay: ParkingBay, style: number) => visits.push({
    bay, style, start: 0, parked: 0, depart: Infinity, end: Infinity,
  });
  // Keep the end stalls for parked cars. Moving cars must be able to
  // straighten on entry AND reverse clear of the opposite kerb on exit.
  for (const bay of bays) {
    if (day && parkingManeuver(layout, approach, bay, 1.055, false)
      && parkingManeuver(layout, approach, bay, 1.055, true)) available.push(bay);
  }
  const fixed = bays.filter(b => !available.includes(b));
  for (const side of [-1, 1]) {
    const row = fixed.filter(b => b.side === side);
    if (row.length) staff(side === -1 ? row[0] : row[row.length-1], side === -1 ? 0 : 4);
  }
  if (!day || !available.length) return visits;

  // Fill from the pedestrian end, sharing the two rows.
  available.sort((a, b) => b.along - a.along);
  const arrivals = new Map<string, number>();
  for (const [i, a] of day.arrivals.entries()) {
    const id = a.groupId ?? `${a.courseId ?? "course"}-solo-${i}`;
    if (!arrivals.has(id)) arrivals.set(id, a.atMinute / minuteRate);
  }
  const groups = new Map(day.groups?.map(g => [g.id, g]));
  const events: { id: string; time: number; departure: boolean }[] = [];
  // Reserve the through lane before each appointment. All bays have the
  // same lead window, so finishing a round cannot reorder earlier visits.
  const lead = (approach.at(-1)?.distance ?? 0) / pace.road + 6.4;
  for (const [id, booked] of arrivals) {
    const group = groups.get(id);

    events.push({ id, time: booked - lead, departure: false });
    if (group?.finishedAt != null) events.push({ id, time: group.finishedAt / minuteRate, departure: true });
  }
  events.sort((a, b) => a.time - b.time);
  const occupied = new Map<ParkingBay, ParkingVisit>();
  let laneClear = -Infinity, nextEntry = -Infinity;
  let index = 0;
  for (const event of events) {
    if (event.departure) {
      const visit = [...occupied.values()].find(v => v.group === event.id);
      if (!visit?.leave) continue;
      visit.depart = Math.max(event.time, laneClear);
      visit.end = visit.depart + visit.leave.duration;
      nextEntry = laneClear = visit.end + .55;
      continue;
    }
    // One maneuver in the aisle at a time. Following cars may approach on
    // the driveway, but no oncoming traffic passes a departing car.
    if (event.time < nextEntry) continue;
    const bay = available.find(b => !occupied.has(b) || occupied.get(b)!.end <= event.time);
    if (!bay) continue;
    const style = [5, 1, 2, 3, 0, 4][index++ % 6];
    const length = parkingCarLength(style);
    const enter = parkingManeuver(layout, approach, bay, length, false, pace);
    const leave = parkingManeuver(layout, approach, bay, length, true, pace);
    if (!enter || !leave) continue;
    const parked = event.time + enter.duration;
    const visit = { bay, style, group: event.id, enter, leave, start: event.time, parked, depart: Infinity, end: Infinity };
    occupied.set(bay, visit);
    visits.push(visit);
    laneClear = parked + .4;
    nextEntry = event.time + 7.5;
  }
  return visits;
}
