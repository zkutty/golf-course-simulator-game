import { inviteReturningPair } from "./courseEncounters";
import type { Course, World } from "../models/types";
import { mulberry32 } from "../../utils/rng";
import { LIVE } from "./liveConfig";
import {
  archetypeAppeal,
  courseProfile,
  pickArchetypeFrom,
  plannedGolfersForDay,
} from "./demand";
import type { Arrival } from "./types";
import { activeCourseLayout, operatingCourseViews } from "../models/courseLayouts";
import { courseOperations, PACE_PRESETS } from "./pace";
import { resolveSystemControlPolicy } from "../experience/systemControl";
import { recallBookedPair, sameEncounter } from "../livingClub/golferMemories";
import { normalizeLivingClub } from "../livingClub/livingClub";
import { activeWeather, charterBenefits, seasonalState, weatherModifiers } from "../seasons/seasons";

// Re-exported so callers/tests keep a single import surface for spawning.
export { plannedGolfersForDay } from "./demand";

// Build the day's arrival schedule (times + archetypes), deterministic per seed.
// The archetype mix is drawn from the course's personality-appeal distribution,
// so a premium, challenging, high-reputation course pulls in more pros and
// low-handicappers while a cheap, scenic, easy one skews casual/tourist.
export function planDay(course: Course, world: World, seed: number, dayIndex = 0): Arrival[] {
  const seasonal = seasonalState(world, course, dayIndex);
  const weather = activeWeather(world, course, dayIndex);
  const demandMultiplier = weatherModifiers(weather, seasonal.operations.drainageLevel).demandMultiplier
    * charterBenefits(world, course, dayIndex).demandMultiplier;
  const count = Math.max(0, Math.floor(plannedGolfersForDay(course, world) * demandMultiplier));
  const rng = mulberry32(seed);
  const appeal = archetypeAppeal(courseProfile(course, world));
  const arrivals: Arrival[] = [];
  const { firstArrivalMinute, lastArrivalMinute } = LIVE.day;
  const layout = activeCourseLayout(course);
  const operations = courseOperations(course, layout.id);
  let golferIndex = 0;
  let groupIndex = 0;
  let slotMinute = firstArrivalMinute;
  while (golferIndex < count && slotMinute <= lastArrivalMinute) {
    const remaining = count - golferIndex;
    const desired = 1 + Math.floor(rng() * operations.maxGroupSize);
    const groupSize = Math.min(remaining, operations.maxGroupSize, Math.max(1, desired));
    const groupId = `${layout.id}-g${groupIndex + 1}`;
    for (let member = 0; member < groupSize; member++) {
      arrivals.push({ atMinute: slotMinute, archetype: pickArchetypeFrom(appeal, rng()), courseId: layout.id, groupId });
      golferIndex++;
    }
    groupIndex++;
    slotMinute += operations.teeIntervalMinutes;
    if (operations.starterGapEveryGroups > 0 && groupIndex % operations.starterGapEveryGroups === 0) slotMinute += operations.teeIntervalMinutes;
  }
  arrivals.sort((a, b) => a.atMinute - b.atMinute);
  return arrivals;
}

/** A preset selects defaults. Explicit control of Pace or of this sheet wins. */
export function starterSheetPolicy(course: Course, world: World) {
  const layout = activeCourseLayout(course);
  const built = course.holes.filter(hole => hole.tee && hole.green).length;
  const policy = resolveSystemControlPolicy(world);
  const operations = courseOperations(course, layout.id);
  const defaults = PACE_PRESETS[operations.preset];
  const fullRoute = (built === 9 || built === 18) && layout.publishedHoleIds.length === built;
  const eligible = policy.profile === "relaxed" && !layout.legacyPartial
    && built >= 3 && (built < 9 || fullRoute);
  const automated = policy.systems.some(system => system.id === "pace" && system.mode === "automated");
  const presetSheet = operations.preset !== "brisk"
    && operations.teeIntervalMinutes === defaults.teeIntervalMinutes
    && operations.starterGapEveryGroups === defaults.starterGapEveryGroups
    && operations.maxGroupSize === defaults.maxGroupSize
    && operations.lastTeeMinute === defaults.lastTeeMinute
    && operations.daylightPolicy === defaults.daylightPolicy;
  const adaptive = eligible && automated && (operations.starterSpacing === "adaptive"
    || (operations.starterSpacing == null && presetSheet));
  const history = world.paceOperations?.courses[layout.id]?.samples;
  const previous = history?.[history.length - 1];
  // Do not feed yesterday's queue back into tomorrow's service time.
  const clearances = previous?.holes.filter(h => h.visits >= 3)
    .map(h => (h.occupancyMinutes - h.queueMinutes) / h.visits) ?? [];
  // Occupancy does not include the whole approach from the clubhouse. Keep
  // the observed starter-route floor and extend it for slower bottlenecks.
  const clearance = Math.min(45, Math.max(33, ...clearances));
  const measured = clearances.length ? Math.max(0, ...clearances) : undefined;
  // Allow 21 game minutes per hole for the final party on a full route.
  // Using queued durations here would compress the next day's sheet again.
  // See the 18-hole daylight trials in docs/RELAXED_ECONOMY.md.
  const finishReserve = fullRoute ? built * 21 : 0;
  return { adaptive, eligible, automated, clearance, measured, previous, built, operations, finishReserve };
}

/**
 * Respace only admitted guests. Keep parties intact, at the same fees and
 * with the same first start. A three-hole starter route clears one group
 * roughly every half hour, much slower than the ten-minute booking minimum.
 * Keep all actual blocking and walk/shot timing in the live simulation.
 */
export function spaceStarterSheet(arrivals: Arrival[], course: Course, world: World, seatSingles = false): Arrival[] {
  if (world.experienceProfile !== "relaxed" || arrivals.length < 2) return arrivals;
  const { adaptive, clearance, operations: ops, finishReserve, built } = starterSheetPolicy(course, world);
  if (!adaptive) return arrivals;
  const groups = new Map<string, Arrival[]>();
  for (const guest of arrivals) {
    if (!guest.groupId || guest.tournament) return arrivals;
    const group = groups.get(guest.groupId) ?? [];
    group.push(guest);
    groups.set(guest.groupId, group);
  }
  if (groups.size < 2) return arrivals;
  const slots = [...groups.values()];
  // Reserve one minute for the fixed-step clock crossing the inclusive cutoff.
  const last = Math.min(ops.lastTeeMinute, LIVE.day.lastArrivalMinute, LIVE.day.closeMinute - finishReserve) - 1;
  // When a full 18 cannot clear one party per slot before the last start,
  // let adjacent parties share a tee time. Only the unassigned public draw
  // reaches this path. Reuse the original slots, including starter breaks.
  let bookings = slots;
  if (built === 18 && slots[0][0].atMinute + (slots.length - 1) * clearance > last
      && !arrivals.some(guest => guest.personId || guest.invitedPartner)) {
    bookings = [];
    for (const party of slots) {
      const previous = bookings.at(-1);
      if (!previous || previous.length + party.length > ops.maxGroupSize) bookings.push([]);
      bookings[bookings.length - 1].push(...party);
    }
    // A lone player can repeatedly catch a foursome ahead.
    // Offer a vacant seat within two starts, before publishing any times.
    // Larger parties never move past one another or give up a member.
    if (seatSingles && !arrivals.some(guest => guest.name || guest.publicDrawIndex != null)) {
      for (const [i, party] of bookings.entries()) {
        if (party.length !== 1) continue;
        const host = [i - 1, i + 1, i - 2, i + 2].map(j => bookings[j])
          .find(group => group && group.length >= 2 && group.length < ops.maxGroupSize);
        if (host) {
          host.push(party[0]);
          bookings[i] = [];
        }
      }
    }
    const draw = new Map(arrivals.map((guest, i) => [guest, i]));
    let seat = 0;
    bookings = bookings.filter(group => group.length).map((group, i) => group.map(guest => {
      const original = draw.get(guest)!;
      const position = seat++;
      return { ...guest, atMinute: slots[i][0].atMinute, groupId: slots[i][0].groupId,
        ...(original !== position && { publicDrawIndex: original }) };
    }));
  }
  const slack = last - bookings[bookings.length - 1][0].atMinute;
  if (slack <= 0 || bookings.length === 1) return bookings === slots ? arrivals : bookings.flat();
  // Staged larger parties need more time, but all groups share walking and
  // setup overhead. Compress only the extra spacing when daylight runs out.
  const extras = bookings.slice(0, -1).map(group =>
    Math.max(0, clearance * (0.6 + group.length * 0.2) - ops.teeIntervalMinutes));
  const scale = Math.min(1, slack / extras.reduce((sum, minutes) => sum + minutes, 0));
  let added = 0;
  return bookings.flatMap((group, i) => {
    const offset = Math.round(added);
    added += (extras[i] ?? 0) * scale;
    return group.map(guest => ({ ...guest, atMinute: guest.atMinute + offset }));
  });
}

/** Build one deterministic tee sheet per open published course. */
export function planEstateDay(
  course: Course,
  world: World,
  seed: number,
  views = operatingCourseViews(course),
  dayIndex = 0,
): Arrival[] {
  const arrivals = views.flatMap(({ layout, course: view }, index) =>
    // A single route owns the whole guest sequence. Interleaved estates
    // keep their established order across courses.
    spaceStarterSheet(planDay(view, world, seed + index * 104729, dayIndex).slice(0, layout.roundLength * 4),
      view, world, views.length === 1).map((arrival) => ({ ...arrival, courseId: layout.id }))
  );
  // Persistent regulars reuse their stable person identity and appearance when
  // they revisit. They replace a bounded share of the ordinary tee sheet, so
  // living-club continuity never creates extra demand or duplicate customers.
  const club = normalizeLivingClub(world.livingClub);
  const regulars = club.regulars
    .filter((regular) => !regular.favoriteCourseId || views.some(({ layout }) => layout.id === regular.favoriteCourseId))
    .sort((a, b) => b.loyalty - a.loyalty || a.id.localeCompare(b.id))
    .slice(0, Math.min(4, Math.floor(arrivals.length / 5)));
  const claimedArrivalIndices = new Set<number>();
  regulars.forEach((regular, index) => {
    const eligibleIndices = arrivals
      .map((arrival, arrivalIndex) => ({ arrival, arrivalIndex }))
      .filter(({ arrival, arrivalIndex }) =>
        !claimedArrivalIndices.has(arrivalIndex) &&
        !arrival.tournament &&
        (!regular.favoriteCourseId || arrival.courseId === regular.favoriteCourseId)
      )
      .map(({ arrivalIndex }) => arrivalIndex);
    if (!eligibleIndices.length) return;
    const chosenIndex = eligibleIndices[(hashCode(`${seed}:${regular.id}`) + index * 7) % eligibleIndices.length];
    claimedArrivalIndices.add(chosenIndex);
    arrivals[chosenIndex] = {
      ...arrivals[chosenIndex],
      personId: regular.id,
      returningPersonality: regular.guestPersonality,
      returningSeed: regular.guestSeed,
      lastSharedShot: regular.history.slice().reverse().find(v => v.sharedShot)?.sharedShot,
      name: regular.name,
      archetype: regular.archetype,
    };
  });
  const host = recallBookedPair(arrivals, regulars);
  inviteReturningPair(arrivals, club.regulars, host);
  claimedArrivalIndices.clear();
  arrivals.forEach((a, i) => { if (a.personId) claimedArrivalIndices.add(i); });
  // Bring back a small number of known first-timers in existing public
  // spaces. A recorded playing pair can return together, but their booking
  // says nothing about friendship, an invitation, or acceptance.
  const available = club.candidates.filter(c => c.personId && c.visits === 1 && c.firstVisit
    && (c.lastWeek < world.week || c.lastWeek === world.week && c.lastDay < dayIndex)
    && !club.regulars.some(r => r.id === c.personId))
    .sort((a, b) => b.loyalty - a.loyalty || a.key.localeCompare(b.key));
  const used = new Set<string>();
  const limit = Math.min(4, Math.floor(arrivals.length / 5));
  for (const guest of available) {
    if (used.size >= limit) break;
    if (used.has(guest.personId!)) continue;
    const partner = available.find(c => !used.has(c.personId!)
      && sameEncounter(guest.personId, guest.firstVisit?.sharedShot, c.personId, c.firstVisit?.sharedShot));
    const eligible = arrivals.flatMap((a, i) => !claimedArrivalIndices.has(i) && !a.tournament
      && a.courseId === guest.firstVisit?.courseId ? [i] : []);
    if (!eligible.length) continue;
    const first = eligible[hashCode(seed + ":" + guest.personId) % eligible.length];
    const place = (i: number, c: typeof guest) => {
      used.add(c.personId!);
      claimedArrivalIndices.add(i);
      arrivals[i] = { ...arrivals[i], personId: c.personId, name: c.name, archetype: c.archetype,
        lastSharedShot: c.firstVisit?.sharedShot, returningPersonality: c.guestPersonality, returningSeed: c.guestSeed };
    };
    place(first, guest);
    const second = eligible.find(i => i !== first && arrivals[i].groupId === arrivals[first].groupId);
    if (second !== undefined && partner && used.size < limit) place(second, partner);
  }
  arrivals.sort((a, b) => a.atMinute - b.atMinute || (a.courseId ?? "").localeCompare(b.courseId ?? ""));
  return arrivals;
}

function hashCode(value: string): number {
  let hash = 0;
  for (let index = 0; index < value.length; index++) hash = (Math.imul(hash, 31) + value.charCodeAt(index)) | 0;
  return Math.abs(hash);
}
