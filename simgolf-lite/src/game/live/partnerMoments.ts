import type { Course, Point } from "../models/types";
import { getPinPosition } from "../models/courseSetup";
import { isValidRetainedShotMotionV1, type RetainedShotMotionV1 } from "../rules/shotMotion";
import type { Golfer, GolferRenderData, LiveState, Segment } from "./types";

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const finitePoint = (p: Point | null | undefined): p is Point => !!p && Number.isFinite(p.x) && Number.isFinite(p.y);
const validMotions = new WeakMap<RetainedShotMotionV1, boolean>();
function retained(segment: Segment | undefined) {
  const motion = segment?.kind === "flight" ? segment.motion : undefined;
  if (!motion) return null;
  let valid = validMotions.get(motion);
  if (valid === undefined) validMotions.set(motion, valid = isValidRetainedShotMotionV1(motion));
  return valid ? motion : null;
}
function sameParty(a: Golfer, b: Golfer) {
  const as = a.segments[a.segIndex], bs = b.segments[b.segIndex];
  return a.id !== b.id && !!a.groupId && a.groupId === b.groupId && a.courseId === b.courseId
    && !!as && !!bs && as.holeIndex === bs.holeIndex
    && (as.holeId ?? a.currentHoleId) === (bs.holeId ?? b.currentHoleId);
}
function firstTeeMinute(g: Golfer, holeIndex: number) {
  let minute = g.groupStartedAt ?? 0;
  for (const segment of g.segments) {
    minute += segment.dur;
    if (segment.kind === "flight" && segment.holeIndex === holeIndex && segment.motion?.identity.shotNumber === 1) return minute;
  }
  return Infinity;
}
function quiet(g: Golfer, r: GolferRenderData, greenWait = false) {
  const segment = g.segments[g.segIndex];
  return !!segment && !segment.concession && !r.shot && !r.heldForGroup && !r.steppingAside
    && !r.teeCompany?.moving && !r.socialPose && (greenWait || !r.leavingCourse)
    && (!r.preShotPose || r.preShotPose === "lean")
    && (greenWait ? r.greenExit?.phase === "waiting" : !g.finished && segment.kind === "pause" && r.segKind === "pause");
}
function face(a: GolferRenderData, b: GolferRenderData) {
  const length = distance(a, b);
  if (length < .05 || !Number.isFinite(length)) return false;
  a.dirX = (b.x - a.x) / length; a.dirY = (b.y - a.y) / length;
  b.dirX = -a.dirX; b.dirY = -a.dirY;
  a.socialPartnerId = b.id; b.socialPartnerId = a.id;
  a.preShotPose = undefined; b.preShotPose = undefined;
  a.groupAttention = undefined; b.groupAttention = undefined;
  return true;
}

/** Inspect only a retained miss that has a real stationary wait before its
 * next putt. A retained holed endpoint can corroborate a legacy course pin. */
function missCandidate(g: Golfer, index: number, course?: Course) {
  const wait = g.segments[index];
  if (!wait || wait.kind !== "pause" || wait.concession || wait.dur < .735) return null;
  let previous = index - 1;
  while (previous >= 0 && g.segments[previous].kind === "walk"
    && g.segments[previous].holeIndex === wait.holeIndex) previous--;
  const before = g.segments[previous], motion = retained(before);
  let following = index + 1;
  while (g.segments[following]?.kind === "pause" && !g.segments[following].concession
    && g.segments[following].holeIndex === wait.holeIndex) following++;
  const next = g.segments[following], nextMotion = retained(next);
  // A single pause directly before a flight belongs to address, not reaction.
  if (following <= index + 1 || !before || !motion || !nextMotion
    || motion.identity.club !== "Putter" || nextMotion.identity.club !== "Putter"
    || before.holeIndex !== wait.holeIndex || next.holeIndex !== wait.holeIndex
    || motion.identity.holeId !== nextMotion.identity.holeId || motion.identity.shotNumber + 1 !== nextMotion.identity.shotNumber
    || motion.reliefPosition || motion.events.some(e => e.kind === "hole_out" || e.kind === "collision")
    || motion.events.at(-1)?.kind !== "rest" || motion.groundRestTerrain && motion.groundRestTerrain !== "green"
    || distance(motion.physicalRest.point, nextMotion.from.point) > .001) return null;
  const owners = g.shotOutcomes?.filter(outcome => outcome.greenPutting?.strokes?.some(
    stroke => stroke.identity.shotId === motion.identity.shotId && stroke.identity.holeId === motion.identity.holeId
      && stroke.identity.shotNumber === motion.identity.shotNumber && distance(stroke.from.point, motion.from.point) < .001
      && distance(stroke.physicalRest.point, motion.physicalRest.point) < .001));
  let cup = owners?.length === 1 ? owners[0].greenPutting?.cup : undefined;
  if (!cup && course && nextMotion.events.at(-1)?.kind === "hole_out") {
    const hole = course.holes.find(h => h.id === motion.identity.holeId);
    const rotation = g.pinRotationsByHole?.[motion.identity.holeId] ?? g.pinRotation ?? "A";
    const pin = hole ? getPinPosition(hole, rotation) : null;
    if (pin && distance(pin, nextMotion.physicalRest.point) < .001) cup = pin;
  }
  if (!finitePoint(cup)) return null;
  const leave = distance(motion.physicalRest.point, cup) * motion.units.yardsPerTile;
  const length = distance(motion.from.point, cup) * motion.units.yardsPerTile;
  if (leave <= .01 || leave > 1.5 || length <= leave + .1) return null;
  return { index, holeIndex: wait.holeIndex, cup, score: length + Math.max(0, .5 - leave) };
}

/** One response per selected golfer/hole, favoring the group's longer near
 * misses. Ranking frozen itineraries avoids rotating a pose between partners. */
function missedPutt(g: Golfer, r: GolferRenderData, golfers: readonly Golfer[], course?: Course) {
  const wait = g.segments[g.segIndex];
  if (!wait || g.finished || r.shot || r.segKind !== "pause" || r.leavingCourse
    || r.heldForGroup || r.steppingAside || r.teeCompany?.moving || r.greenExit) return;
  const candidate = missCandidate(g, g.segIndex, course);
  if (!candidate) return;
  const cohort = g.groupId ? golfers.filter(other => other.groupId === g.groupId && other.courseId === g.courseId) : [g];
  const ranked = cohort.flatMap(other => {
    const best = other.segments.flatMap((segment, index) => {
      if (segment.holeIndex !== candidate.holeIndex || segment.kind !== "pause") return [];
      const value = missCandidate(other, index, course);
      return value ? [value] : [];
    }).sort((a, b) => b.score - a.score || a.index - b.index)[0];
    return best ? [{ g: other, ...best }] : [];
  }).sort((a, b) => b.score - a.score || a.g.id - b.g.id);
  if (!ranked.slice(0, cohort.length >= 4 ? 2 : 1).some(value => value.g.id === g.id && value.index === g.segIndex)) return;
  // Use the real wait, leaving a quiet beat before the separate address.
  // A long wait can carry a readable sigh; a short one still yields to play.
  const start = .035, duration = Math.min(1.8, wait.dur - start - .08);
  if (duration < .62 || g.segElapsed < start || g.segElapsed >= start + duration) return;
  r.preShotPose = undefined; r.groupAttention = undefined;
  const facing = distance(r, candidate.cup);
  if (facing > .001) { r.dirX = (candidate.cup.x - r.x) / facing; r.dirY = (candidate.cup.y - r.y) / facing; }
  r.socialPose = "miss"; r.socialProgress = (g.segElapsed - start) / duration;
}

/** Render-only one-on-one acknowledgements and retained-putt disappointment.
 * Cursor-derived windows stay deterministic through pause, seek and reload. */
export function applyPartnerMoments(state: LiveState, display: GolferRenderData[], course?: Course): void {
  for (const r of display) { r.socialPose = undefined; r.socialProgress = undefined; r.socialPartnerId = undefined; }
  const rows = new Map(display.map(r => [r.id, r]));
  const players = state.golfers.filter(g => rows.has(g.id)).sort((a, b) => a.id - b.id);
  for (const g of players) missedPutt(g, rows.get(g.id)!, state.golfers, course);
  const paired = new Set<number>();
  for (const g of players) {
    const r = rows.get(g.id)!;
    if (paired.has(g.id)) continue;
    const green = r.greenExit?.phase === "waiting";
    if (!quiet(g, r, green)) continue;
    const wait = g.segments[g.segIndex];
    const previous = g.segments[g.segIndex - 1];
    const tee = r.teeCompany?.role === "clearing" && previous?.kind === "flight"
      && previous.motion?.identity.shotNumber === 1 && previous.holeIndex === wait.holeIndex;
    if (!green && !tee) continue;
    const cohort = state.golfers.filter(other => !!g.groupId && other.groupId === g.groupId && other.courseId === g.courseId)
      .sort((a, b) => a.id - b.id);
    let teePartner: number | undefined;
    if (green) {
      // Ordered exit pairs may wait in succession. The party shares one tip,
      // from its stable first member, rather than repeating it for every pair.
      if (cohort[0]?.id !== g.id) continue;
    } else {
      const turns = cohort.map(other => ({ id: other.id, minute: firstTeeMinute(other, wait.holeIndex) }))
        .filter(turn => Number.isFinite(turn.minute));
      const first = turns.slice().sort((a, b) => a.minute - b.minute || a.id - b.id)[0];
      if (first?.id !== g.id) continue;
      // The last-to-play partner is a stable, unhurried watcher. If that
      // actor is unavailable, skip this exchange instead of swapping peers.
      teePartner = turns.filter(turn => turn.id !== g.id).sort((a, b) => b.minute - a.minute || a.id - b.id)[0]?.id;
    }
    const greenPartner = green ? r.greenExit?.partnerId ?? cohort.find(other => other.id !== g.id)?.id : undefined;
    const elapsed = green ? r.greenExit?.waitElapsed : g.segElapsed;
    const total = green ? (r.greenExit?.waitElapsed ?? NaN) + (r.greenExit?.waitRemaining ?? NaN) : wait.dur;
    const start = green ? .02 : .45;
    // Anchor the partner's available time to the start of this exchange, not
    // the current frame. Both cursors advance together, keeping progress and
    // the endpoint stable as the gesture unfolds.
    const peer = teePartner === undefined ? undefined : state.golfers.find(other => other.id === teePartner);
    const peerWait = peer?.segments[peer.segIndex];
    const peerBudget = peer && peerWait ? peerWait.dur - peer.segElapsed + (elapsed ?? 0) - start - .4 : Infinity;
    const duration = Math.min(2.2, total - start - (green ? .02 : .08), peerBudget);
    if (elapsed === undefined || !Number.isFinite(elapsed + total) || duration < .62
      || elapsed < start || elapsed >= start + duration || total < start + duration + .02) continue;
    const remaining = start + duration - elapsed;
    const partners = players.filter(other => {
      const peer = rows.get(other.id)!;
      if (paired.has(other.id) || !sameParty(g, other) || !quiet(other, peer, green)
        || distance(r, peer) < .6 || distance(r, peer) > 4) return false;
      if (green) return other.id === greenPartner && peer.greenExit?.phase === "waiting"
        && (r.greenExit?.partnerId === undefined || r.greenExit.partnerId === other.id)
        && (peer.greenExit.partnerId === undefined || peer.greenExit.partnerId === g.id)
        && (peer.greenExit.waitRemaining ?? 0) >= remaining - .001;
      return other.id === teePartner && peer.teeCompany?.role === "waiting" && other.segments[other.segIndex].dur - other.segElapsed >= remaining + .4 - .001;
    }).sort((a, b) => a.id - b.id);
    const partner = partners[0];
    if (!partner || !face(r, rows.get(partner.id)!)) continue;
    r.socialPose = "ack"; r.socialProgress = (elapsed - start) / duration;
    paired.add(g.id); paired.add(partner.id);
  }
}

// The partner has to be at rest when the ball stops. Compare the two
// cursors at that instant so a late arrival cannot take over the gesture.
export function greenGallery(players: readonly Golfer[], rows: GolferRenderData[], course: Course) {
  for (const row of rows) row.greenResponse = undefined;
  for (const [i, player] of players.entries()) {
    const index = player.lastMotionSegmentIndex;
    if (!player.groupId || index == null || index >= player.segIndex || player.segElapsed >= 1.1
      || rows[i].shot || rows[i].detour || rows[i].heldForGroup || player.finished) continue;
    const stroke = player.segments[index];
    if (stroke?.motion?.identity.club !== "Putter" || stroke.holeIndex !== player.segments[player.segIndex]?.holeIndex) continue;
    let elapsed = player.segElapsed;
    for (let j = index + 1; j < player.segIndex && elapsed < 1.1; j++) elapsed += player.segments[j].dur;
    if (elapsed >= 1.1) continue;
    const motion = retained(stroke);
    if (!motion || motion.reliefPosition || motion.events.some(e => e.kind === "collision")) continue;
    const end = motion.events.at(-1)?.kind;
    const hole = course.holes.find(h => h.id === motion.identity.holeId);
    const cup = hole && getPinPosition(hole, player.pinRotationsByHole?.[motion.identity.holeId] ?? player.pinRotation);
    if (!cup || (end !== "rest" && end !== "hole_out")) continue;
    const leave = distance(motion.physicalRest.point, cup) * motion.units.yardsPerTile;
    const yards = distance(motion.from.point, cup) * motion.units.yardsPerTile;
    if (end === "rest" && (leave > 1.5 || leave < .01 || yards <= leave + .1
      || motion.groundRestTerrain && motion.groundRestTerrain !== "green")) continue;
    if (end === "hole_out" && leave > .01) continue;
    let watcher = -1;
    for (const [j, peer] of players.entries()) {
      const row = rows[j];
      if (!sameParty(player, peer) || peer.segElapsed < elapsed - .001 || peer.detour || peer.vendorOffer
        || peer.segments[peer.segIndex].kind !== "pause" || peer.segments[peer.segIndex].concession
        || distance(row, cup) > 4.5 || peer.segments[peer.segIndex].dur - peer.segElapsed + elapsed < .34) continue;
      if (watcher < 0 || peer.id < players[watcher].id) watcher = j;
    }
    if (watcher < 0) continue;
    const peer = players[watcher], row = rows[watcher];
    if (!quiet(peer, row) || row.greenAction || row.greenResponse || row.groupAttention || row.bridgeWaiting
      || row.courseRemark || row.vendorOffer || row.detour || row.greenExit || row.mobilityTravelMode === "riding_cart") continue;
    const kind = end === "rest" ? "wince" : yards < 1 ? "nod" : yards >= 5 ? "salute" : "clap";
    const duration = Math.min(kind === "wince" ? .42 : kind === "nod" ? .52 : 1.1,
      peer.segments[peer.segIndex].dur - peer.segElapsed + elapsed - .04);
    if (elapsed >= duration) continue;
    // Reserve words for a long make or a ball which very nearly dropped.
    // Pick once from the shot and witness, independent of the render rate.
    const measured = peer.personality.patience + (motion.identity.seed % 3 - 1) * .12 >= .6;
    const past = (motion.physicalRest.point.x - cup.x) * (cup.x - motion.from.point.x)
      + (motion.physicalRest.point.y - cup.y) * (cup.y - motion.from.point.y) > 0;
    const long = measured ? ["longRead", "fineTouch", "longWalk"] as const : ["wayOut", "rollIn", "nailedIt"] as const;
    const close = measured ? ["oneTurn", "closeCall", "heldBreath"] as const : ["almostIn", "heldBreath", "closeCall"] as const;
    const line = stroke.holeIndex % 3;
    const remark = kind === "salute" ? long[line]
      : kind === "wince" && leave <= .25 ? past ? "pastCup" : close[line] : undefined;
    row.greenResponse = { kind, remark, progress: elapsed / duration,
      target: end === "hole_out" ? stroke.from : cup, partnerId: player.id, shotId: motion.identity.shotId };
  }
}
