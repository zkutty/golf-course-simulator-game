import { stepEffort } from "../presentation/walking";
import type { Course, Point } from "../models/types";
import { FIXED_GAME_STEP_MINUTES } from "./clock";
import { LIVE } from "./liveConfig";
import { isCartTravel } from "./mixedCompany";
import type { GolferRenderData } from "./types";
import type { VendorFrame } from "./vendorPatrol";

type Population = { golfers: readonly GolferRenderData[]; vendors: readonly VendorFrame[] };
const tickMs = FIXED_GAME_STEP_MINUTES * 1000 / LIVE.speed["1x"];
const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
const walking = (g: GolferRenderData) => (g.segKind === "walk" || g.steppingAside || g.teeCompany?.moving)
  && !g.heldForGroup && !g.bridgeWaiting && g.greenExit?.phase !== "waiting";

// The public sprite is smaller than an invited guest. A level fairway
// step covers a little over one standing height per second at 1×.
export function publicStepMs(course: Course, from: Point, to: Point) {
  return stepEffort(course, from, to) * 930;
}

function response(course: Course, a: GolferRenderData, b: GolferRenderData) {
  const ball = a.ballMotion;
  if (!ball || b.ballMotion?.active || b.shot || b.greenAction || b.socialPose || b.detour || b.vendorOffer) return;
  const collected = a.greenAction?.kind === "pickup" && b.scoredHoles > a.scoredHoles;
  if (!ball.active && !collected) return;
  if (b.ballMotion && b.ballMotion.identity.shotId !== ball.identity.shotId) return;
  const end = ball.events.at(-1)?.kind;
  // A composed player tips their cap for a routine putt. A long shot
  // dropping straight in still earns a full celebration.
  if (end === "hole_out") {
    if (ball.identity.club !== "Putter") return collected ? undefined : "cheer";
    // Wait for the score and the actual lift from the cup, including a
    // short walk between the putt and the pickup.
    if (!(b.scoredHoles > a.scoredHoles)) return;
    return b.lastHoleDelta > 0 || b.lastHoleDelta === 0 && (b.patience ?? .5) >= .65 ? "ack" : "cheer";
  }
  if (end !== "rest" || ball.identity.club === "Putter") return;
  const stop = b.ballMotion?.pose.point;
  const lie = ball.groundRestTerrain ?? (stop && course.tiles[Math.round(stop.y) * course.width + Math.round(stop.x)]);
  if (lie === "sand" || lie === "water" || lie === "wetland" || lie === "deep_rough") return "miss";
  if (lie === "green" && course.tiles[Math.round(a.y) * course.width + Math.round(a.x)] !== "green") return "ack";
}

/** Borrow the two consecutive fixed-step snapshots only until the next tick.
 * Contact, score, sales and route choices stay entirely in stepLive. */
export function followInterval(course: Course, id: number, before: Population, after: Population) {
  const a = before.golfers.find(g => g.id === id), b = after.golfers.find(g => g.id === id);
  if (!a || !b || a.personId !== b.personId || isCartTravel(b) || isCartTravel(a)) return;
  if (distance(a, b) > 1.5) return;
  const reaction = response(course, a, b);
  const patience = b.patience ?? .5;
  const hold = reaction === "cheer" ? 860 : reaction === "miss" ? 680 + (.5 - patience) * 440
    : reaction ? 680 : 0;
  // Never bridge a camera cut, relief placement or change of player.
  const move = (walking(a) || walking(b)) && !b.shot
    ? Math.max(0, publicStepMs(course, a, b) / (b.gait?.speed ?? 1) - tickMs) : 0;
  // The playing partner can take a turn between arrival and address.
  // Cross into a real swing once, including after a wait at the same lie.
  const arrived = a.segKind === "walk" ? !a.shortWalk :
    a.segKind === "pause" && !a.shot && !a.greenAction && !a.socialPose && !a.vendorOffer && !a.teeCompany?.moving;
  const choose = arrived && !a.detour && !a.heldForGroup
    && a.mobilityUnitMode !== "riding_cart" && a.mobilityUnitMode !== "pushcart"
    && b.segKind === "pause" && b.shot === "swing" && b.readyClub && !b.teeCompany?.moving
    && !b.greenAction && !b.detour && !b.heldForGroup && !b.vendorOffer ? 940 : 0;
  if (!hold && !move && !choose) return;
  const old = new Map(before.golfers.map(g => [g.id, g]));
  const golfers = after.golfers.slice();
  const movers = after.golfers.flatMap((g, i) => {
    const prior = old.get(g.id);
    if (!prior || prior.personId !== g.personId || distance(prior, g) > 1.5
      || (!walking(g) && !walking(prior) && !(g.id === id && (reaction || choose)))) return [];
    const out = golfers[i] = { ...g };
    if (g.id === id) out.followStep = true;
    return [{ prior, out, g }];
  });
  const vendors = after.vendors.map(v => ({ ...v }));
  const hosts = new Map(before.vendors.map(v => [v.id, v]));
  const duration = hold + move + choose;
  return {
    id, duration, after, elapsed: 0,
    sample(ms: number) {
      const t = ms < hold ? 0 : move ? Math.min(1, (ms - hold) / move) : 1;
      for (const { prior, out, g } of movers) {
        out.x = prior.x + (g.x - prior.x) * t;
        out.y = prior.y + (g.y - prior.y) * t;
        if (g.id === id && choose) out.clubProgress = Math.min(1, ms / choose);
        if (g.id === id && reaction) {
          out.standingBag = ms < hold ? prior.standingBag : g.standingBag;
          out.followReaction = ms < hold ? { kind: reaction, progress: ms / hold } : undefined;
        }
      }
      for (const [i, v] of vendors.entries()) {
        const prior = hosts.get(v.id), next = after.vendors[i]!;
        if (!prior || distance(prior, next) > 1.5) continue;
        v.x = prior.x + (next.x - prior.x) * t;
        v.y = prior.y + (next.y - prior.y) * t;
        v.distance = prior.distance + (next.distance - prior.distance) * t;
      }
      return { golfers, vendors };
    },
  };
}
