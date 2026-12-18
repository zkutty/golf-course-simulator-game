import type { PlayerRoundCourseSnapshot } from "../../game/models/playerProTypes";
import type { Point } from "../../game/models/types";
import { decodeControlledRoundSnapshotV2 } from "../../game/rules/roundSnapshot";
import { playerWalkSample, type PlayerWalkRoute } from "../../game/playerPro/playerWalkRoute";

/** A passing twosome on the existing path. Presentation only, never a tee time.
 * Use the connected stretch nearest the tee, stopping at gaps and bridges
 * without a walkable surface in the frozen course. */
export function practicePath(course: PlayerRoundCourseSnapshot, holeIndex: number): PlayerWalkRoute | undefined {
  const { width, height, tiles, elevations, obstacles } = course;
  const hole = course.holes?.[holeIndex];
  if (!hole?.tee || !hole.pin || !Array.isArray(tiles) || !Array.isArray(obstacles)
    || !Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1
    || tiles.length !== width * height || elevations?.length !== tiles.length) return;
  const decoded = course.rulesSnapshot && decodeControlledRoundSnapshotV2(course.rulesSnapshot);
  if (decoded && (!decoded.ok || decoded.value.snapshot.width !== width || decoded.value.snapshot.height !== height)) return;
  const rules = decoded?.ok ? decoded.value : undefined;
  const blocked = new Set(obstacles.map(p => Math.round(p.y) * width + Math.round(p.x)));
  const point = (i: number) => ({ x: i % width, y: Math.floor(i / width) });
  const distance = (i: number, p: Point) => Math.hypot(i % width - p.x, Math.floor(i / width) - p.y);
  const open = (i: number) => tiles[i] === "path" && !blocked.has(i) && Number.isFinite(elevations[i])
    && (!rules || (rules.inBounds[i] && !rules.penaltyComponents[i]))
    && distance(i, hole.tee) >= 3 && distance(i, hole.pin) >= 3;
  let start = -1, nearest = 10;
  for (let y = Math.max(0, Math.floor(hole.tee.y) - 10); y < Math.min(height, hole.tee.y + 11); y++) {
    for (let x = Math.max(0, Math.floor(hole.tee.x) - 10); x < Math.min(width, hole.tee.x + 11); x++) {
      const i = y * width + x, d = distance(i, hole.tee);
      if (d < nearest && open(i)) { nearest = d; start = i; }
    }
  }
  if (start < 0) return;
  const queue = [start], parent = new Map([[start, -1]]);
  let end = start;
  for (let n = 0; n < queue.length && n < 512; n++) {
    const i = queue[n]!;
    if (distance(i, hole.pin) < distance(end, hole.pin)) end = i;
    for (const j of [i - 1, i + 1, i - width, i + width]) {
      if (parent.has(j) || Math.abs(i % width - j % width) > 1 || !open(j)
        || Math.abs(elevations[i]! - elevations[j]!) > 1) continue;
      parent.set(j, i);
      queue.push(j);
    }
  }
  const points = [];
  for (let i = end; i !== -1; i = parent.get(i)!) points.push(point(i));
  if (points.length >= 10) return { points: points.reverse(), distance: points.length - 1 };
}

export function passingPair(path: PlayerWalkRoute, seconds: number) {
  const time = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
  // The trailing walker eases off and then catches up.
  const lead = Math.min(path.distance, 2.35 + time * 1.17);
  const lag = 2.35 + Math.max(0, 1 - Math.abs(time - 12) / 3) * .74;
  const sample = (distance: number, stop: number) => ({
    ...playerWalkSample(path, distance / path.distance)!, walking: distance < stop,
  });
  return [sample(lead, path.distance), sample(Math.min(path.distance - 2.35, time * 1.17 + 2.35 - lag), path.distance - 2.35)];
}
