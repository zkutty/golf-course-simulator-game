import { capturesPutt } from "./cup";
import { mulberry32 } from "../../utils/rng";
import type { PlayerRoundCourseSnapshot } from "../models/playerProTypes";
import type { Point } from "../models/types";
import { ELEVATION_STEP_YARDS } from "../rules/obstacleCollision";
import {
  createRetainedShotMotion, isValidRetainedShotMotionV1,
  type RetainedShotMotionV1, type ShotMotionPositionV1,
} from "../rules/shotMotion";
import {
  createGreenRolloutSurfaceSampler, GREEN_ROLLOUT_MAX_STEPS, realizedCondition, zoneFor,
  type GreenRolloutV1,
} from "./greenRollout";
import { normalizeGreenProgram } from "./greenSurface";

export type PuttOwner = { shotId: string; shotNumber: number };
/** A public golfer picks up here. No contact, ball travel or cup event occurred. */
export type Gimme = { from: Point; yardsPerTile: number };
export type PuttFallback = "stroke_limit" | "invalid_surface";

const MAX_ATTEMPTS = 6;
const DT = .1; // Seconds per GreenRolloutTimingV1 step.
const STRIDE = 5;
const MODEL = "automatic_putt_v1";

// atan2 can differ by one ULP between runtimes. Stabilize the read before
// computing launch velocity so retained motion and pickup timing agree.
function puttAngle(y: number, x: number): number {
  const angle = Math.atan2(y, x);
  // Exact cardinal bearings keep their existing behavior on tile seams.
  const magnitude = Math.abs(angle);
  return magnitude === 0 || magnitude === Math.PI / 2 || magnitude === Math.PI
    ? angle : Math.round(angle * 1e12) / 1e12;
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const attemptSeed = (seed: number, attempt: number) => (seed + Math.imul(attempt, 0x9e3779b9)) >>> 0;
const unplayable = (terrain: string) => ["water", "wetland", "out_of_bounds", "out_of_play"].includes(terrain);

const GIMME_YARDS = 6 / 3;
function withinGimme(from: Point, pin: Point, yardsPerTile: number) {
  // Compare world coordinates before rounding the displayed leave. Allow only
  // subtraction error at a tile boundary such as 50.2 - 50.
  const tolerance = Number.EPSILON * Math.max(1, Math.abs(from.x), Math.abs(from.y), Math.abs(pin.x), Math.abs(pin.y)) * 2;
  return yardsPerTile > 0 && Number.isFinite(yardsPerTile) && distance(from, pin) <= GIMME_YARDS / yardsPerTile + tolerance;
}

interface SequenceInput {
  allowPublicGimme?: boolean;
  owner: PuttOwner;
  snapshot: PlayerRoundCourseSnapshot;
  holeId: string;
  rest: Point;
  rollout?: GreenRolloutV1;
  seed: number;
  puttingSkill: number;
  consistency: number;
}

/** Read the frozen green once, then integrate in yards and seconds. */
function prepareGreen({ snapshot, holeId, rollout }: SequenceInput) {
  const pin = snapshot.holes.find((hole) => hole.id === holeId)?.pin;
  if (!pin) throw new Error("Missing automatic putting target");
  const { width, height, tiles, elevations, yardsPerTile, greenSnapshot } = snapshot;
  const sample = createGreenRolloutSurfaceSampler({
    width, height, tiles, elevations, holes: [{ id: holeId, green: pin }],
  }, greenSnapshot?.surface);
  const hole = greenSnapshot?.localState.holes.find((item) => item.holeId === holeId);
  const program = normalizeGreenProgram(greenSnapshot?.program);
  const conditions = new Map<string, ReturnType<typeof realizedCondition>>();
  const at = (point: Point) => {
    const surface = sample(point);
    const zone = zoneFor(hole, point, pin);
    let condition = conditions.get(zone.zone);
    if (!condition) {
      condition = realizedCondition({
        zone, program,
        weatherKind: rollout?.evidence.weatherKind ?? snapshot.weather?.kind ?? "unknown",
        rainInches: rollout?.evidence.rainInches ?? snapshot.weather?.rainInches ?? 0,
        drainageLevel: rollout?.evidence.drainageLevel ?? snapshot.greenDrainageLevel ?? 0,
      });
      conditions.set(zone.zone, condition);
    }
    const resistance = .62 * (9.5 / condition.speed) * (1.12 - .24 * condition.firmness) * (.92 + .28 * condition.moisture);
    const drag = surface.terrain === "green" ? resistance : surface.terrain === "fairway" ? 1.15 : 2.4;
    // Limit acceleration on discontinuous editor seams so rolling resistance can always stop a putt.
    const gradient = surface.gradient;
    const gravity = -Math.min(5.4 * ELEVATION_STEP_YARDS / yardsPerTile, .65 * drag / Math.max(1e-9, Math.hypot(gradient.x, gradient.y)));
    return {
      position: { point: { x: point.x, y: point.y }, heightYards: surface.height * ELEVATION_STEP_YARDS },
      ax: gradient.x * gravity, ay: gradient.y * gravity, drag, terrain: surface.terrain, condition, wear: zone.wear,
    };
  };
  return { pin, yardsPerTile, at, pinGradient: sample(pin).gradient };
}

type Green = ReturnType<typeof prepareGreen>;

/** Solve a local slope read with the same rolling dynamics used by the struck ball. */
function readVelocity(green: Green, from: Point, read: number, vx: number, vy: number, tx: number, ty: number) {
  const predict = (startX: number, startY: number) => {
    let x = 0, y = 0, dx = startX, dy = startY;
    for (let step = 0; step < GREEN_ROLLOUT_MAX_STEPS; step++) {
      const surface = green.at({ x: from.x + x / green.yardsPerTile, y: from.y + y / green.yardsPerTile });
      const gx = dx + surface.ax * read * DT, gy = dy + surface.ay * read * DT;
      const scale = Math.max(0, 1 - surface.drag * DT / Math.max(1e-9, Math.hypot(gx, gy)));
      const nx = gx * scale, ny = gy * scale;
      x += (dx + nx) * .5 * DT; y += (dy + ny) * .5 * DT;
      dx = nx; dy = ny;
      if (Math.hypot(dx, dy) < .001) break;
    }
    return { x, y };
  };
  let best = { vx, vy }, bestError = Infinity;
  for (let iteration = 0; iteration < 4; iteration++) {
    if (!Number.isFinite(vx + vy) || Math.hypot(vx, vy) > 8) break;
    const p = predict(vx, vy);
    const error = Math.hypot(tx - p.x, ty - p.y);
    if (error < bestError) { best = { vx, vy }; bestError = error; }
    if (error < .005) break;
    const px = predict(vx + .01, vy), py = predict(vx, vy + .01);
    const a = (px.x - p.x) / .01, b = (py.x - p.x) / .01;
    const c = (px.y - p.y) / .01, d = (py.y - p.y) / .01;
    const determinant = a * d - b * c;
    if (Math.abs(determinant) < 1e-6) break;
    vx += ((tx - p.x) * d - (ty - p.y) * b) / determinant;
    vy += ((ty - p.y) * a - (tx - p.x) * c) / determinant;
  }
  return best;
}

function playPutt(green: Green, args: SequenceInput, from: Point, attempt: number) {
  const { pin, yardsPerTile, at } = green;
  const seed = attemptSeed(args.seed, attempt);
  const rng = mulberry32(seed);
  const length = distance(from, pin) * yardsPerTile;
  const bearing = puttAngle(pin.y - from.y, pin.x - from.x);
  const ux = Math.cos(bearing);
  const uy = Math.sin(bearing);
  const start = at(from);
  const middle = at({ x: (from.x + pin.x) / 2, y: (from.y + pin.y) / 2 });
  // Estimate line and pace before striking. The moving ball only sees local slope and resistance.
  const cross = middle.ay * ux - middle.ax * uy;
  const resistance = middle.drag - middle.ax * ux - middle.ay * uy;
  const read = .9 + .1 * args.puttingSkill;
  // Distance control improves relative to length: lag errors grow in yards, not unbounded angles.
  const lagPrecision = Math.sqrt(8 / (8 + Math.max(0, length - 7)));
  const paceError = (rng() - rng()) * (.065 + .29 * (1 - args.consistency) + start.wear * .05);
  let lineError = (rng() - rng()) * (.022 + .09 * (1 - args.puttingSkill));
  let margin = Math.min(.18, length * .4);
  let pace = 1 + paceError;
  // An editor pin can sit exactly on a seam. With no yard of green
  // behind it, play for a dying roll and favor the safe side on a miss.
  const exposed = start.terrain === "fairway" || (start.terrain === "green"
    && at({ x: pin.x + ux / yardsPerTile, y: pin.y + uy / yardsPerTile }).terrain !== "green");
  if (exposed) {
    margin = 0;
    // A more uncertain read leaves a longer second putt. Keep tap-ins firm.
    pace = 1 - (.16 * Math.abs(paceError) + .65 * Math.abs(lineError)) * Math.min(1, length / 7);
    const probe = Math.min(.3, length * .05) / yardsPerTile;
    const safeSide = (offset: number) => at({
      x: pin.x - ux * probe - uy * offset, y: pin.y - uy * probe + ux * offset,
    }).terrain === "green";
    const side = Math.sign(lineError) * probe;
    lineError *= !safeSide(side) && safeSide(-side) ? -.26 : .26;
  }
  // On a breaking line, leave less run beyond the cup so the curved approach
  // still crosses its mouth rather than the straight extension of the initial bearing.
  if (!exposed && length > 1 && Math.abs(cross) > .02) margin = Math.min(margin, .05);
  if (!exposed) {
    pace = 1 + paceError * lagPrecision;
    lineError *= Math.sqrt(12 / Math.max(12, length));
  }
  const target = length * pace + margin;
  const initialSpeed = Math.sqrt(2 * resistance * target);
  const aimed = !exposed && length > 1 && length < 60
    && Math.abs(cross) + Math.abs(middle.ax * ux + middle.ay * uy) > .001
    ? readVelocity(green, from, read, ux * initialSpeed, uy * initialSpeed, ux * target, uy * target)
    : { vx: ux * initialSpeed, vy: uy * initialSpeed };
  const angle = exposed || length <= 1
    ? bearing - (.55 + .45 * args.puttingSkill) * puttAngle(cross, resistance) * .6 * length / (length + .4) + lineError
    : puttAngle(aimed.vy, aimed.vx) + lineError;
  const speed = Math.min(8, Math.hypot(aimed.vx, aimed.vy));
  let vx = Math.cos(angle) * speed;
  let vy = Math.sin(angle) * speed;
  let current = start;
  let holed = false;
  const path: ShotMotionPositionV1[] = [start.position];
  const steps = [0];
  for (let step = 1; step <= GREEN_ROLLOUT_MAX_STEPS; step++) {
    const before = Math.hypot(vx, vy);
    const { ax, ay, drag, position: { point } } = current;
    // Apply gravity, then remove rolling resistance without reversing the ball at rest.
    const gx = vx + ax * DT;
    const gy = vy + ay * DT;
    const scale = Math.max(0, 1 - drag * DT / Math.max(1e-9, Math.hypot(gx, gy)));
    const nextVx = gx * scale;
    const nextVy = gy * scale;
    const after = Math.hypot(nextVx, nextVy);
    const next = {
      x: point.x + (vx + nextVx) * .5 * DT / yardsPerTile,
      y: point.y + (vy + nextVy) * .5 * DT / yardsPerTile,
    };
    holed = capturesPutt(point, next, pin, yardsPerTile, before, after);
    current = at(holed ? pin : next);
    const terminal = holed || after < .001 || unplayable(current.terrain) || step === GREEN_ROLLOUT_MAX_STEPS;
    if (terminal || step % STRIDE === 0) {
      path.push(current.position);
      steps.push(step);
    }
    if (terminal) break;
    vx = nextVx;
    vy = nextVy;
  }
  const motion = createRetainedShotMotion({
    identity: {
      shotId: `${args.owner.shotId}-putt-${attempt}`, shotNumber: args.owner.shotNumber + attempt,
      holeId: args.holeId, seed, club: "Putter", style: "putt", modelVersion: MODEL,
    },
    yardsPerTile, from: start.position, landing: start.position, physicalRest: current.position,
    rollPath: path, rollTiming: { version: 1, steps }, groundRestTerrain: current.terrain, flight: null, holed,
  });
  if (!motion) throw new Error("Invalid automatic putt motion");
  return motion;
}

export function resolvePuttSequence(args: SequenceInput) {
  const green = prepareGreen(args);
  const start = green.at(args.rest);
  const strokes: RetainedShotMotionV1[] = [];
  let fallback: PuttFallback | undefined;
  let gimme: Gimme | undefined;
  let from = args.rest;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    if (args.allowPublicGimme && (strokes.at(-1)?.groundRestTerrain ?? start.terrain) === "green"
      && withinGimme(from, green.pin, green.yardsPerTile)) {
      gimme = { from: { ...from }, yardsPerTile: green.yardsPerTile };
      break;
    }
    const stroke = playPutt(green, args, from, attempt);
    strokes.push(stroke);
    if (stroke.events.at(-1)?.kind === "hole_out") break;
    if (unplayable(stroke.groundRestTerrain!)) {
      fallback = "invalid_surface";
      break;
    }
    if (attempt === MAX_ATTEMPTS) fallback = "stroke_limit";
    from = stroke.physicalRest.point;
  }
  return {
    pinGradient: green.pinGradient, strokes, putts: strokes.length + (gimme ? 1 : 0),
    cup: { x: green.pin.x, y: green.pin.y }, ...(fallback ? { fallback } : {}), ...(gimme ? { gimme } : {}),
    realizedSpeedFeet: start.condition.speed, effectiveMoisture: start.condition.moisture, wear: start.wear,
  };
}

export function validPuttSequence(
  strokes: unknown, cup: Point | undefined, seed: number, putts: number, fallback: PuttFallback | undefined, gimme?: Gimme,
): strokes is RetainedShotMotionV1[] {
  if (!Array.isArray(strokes) || strokes.length + (gimme ? 1 : 0) !== putts || putts < 1 || putts > MAX_ATTEMPTS
    || !cup || Array.isArray(cup) || Object.keys(cup).length !== 2 || !Number.isFinite(cup.x) || !Number.isFinite(cup.y)
    || (fallback !== undefined && fallback !== "stroke_limit" && fallback !== "invalid_surface")
    || (fallback === "stroke_limit" && putts !== MAX_ATTEMPTS)) return false;
  if (gimme !== undefined && (!gimme || fallback || !gimme.from || !Number.isFinite(gimme.from.x)
    || !Number.isFinite(gimme.from.y) || !withinGimme(gimme.from, cup, gimme.yardsPerTile))) return false;
  let previous: RetainedShotMotionV1 | undefined;
  let ownerId = "";
  for (const [index, stroke] of strokes.entries()) {
    if (!isValidRetainedShotMotionV1(stroke)) return false;
    const last = index === putts - 1;
    const made = last && !fallback;
    const id = stroke.identity;
    const steps = stroke.groundTiming?.steps;
    if (!steps || steps.length < 2 || steps.some((step, i) => i === steps.length - 1
      ? step > i * STRIDE : step !== i * STRIDE)) return false;
    if (!previous) ownerId = id.shotId.slice(0, -"-putt-1".length);
    if (!ownerId || id.modelVersion !== MODEL || id.club !== "Putter" || id.style !== "putt"
      || id.shotId !== `${ownerId}-putt-${index + 1}` || id.seed !== attemptSeed(seed, index + 1)
      || id.shotNumber < 2 || stroke.flight || stroke.reliefPosition || stroke.rebound
      || stroke.facts.launchAngleDegrees !== null || stroke.facts.landingAngleDegrees !== null || stroke.facts.spin !== null
      || !stroke.groundRestTerrain || unplayable(stroke.groundRestTerrain) !== (last && fallback === "invalid_surface")
      || stroke.events.at(-1)?.kind !== (made ? "hole_out" : "rest")
      || (distance(stroke.physicalRest.point, cup) === 0) !== made) return false;
    if (previous && (previous.identity.holeId !== id.holeId || previous.identity.shotNumber + 1 !== id.shotNumber
      || previous.units.yardsPerTile !== stroke.units.yardsPerTile || previous.physicalRest.heightYards !== stroke.from.heightYards
      || distance(previous.physicalRest.point, stroke.from.point) !== 0)) return false;
    previous = stroke;
  }
  return !gimme || !previous || (previous.groundRestTerrain === "green"
    && previous.units.yardsPerTile === gimme.yardsPerTile && distance(previous.physicalRest.point, gimme.from) === 0);
}
