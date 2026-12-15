import type { Course, Point } from "../models/types";
import type { GroveAccent } from "./grovePresentation";

/** Short clumps on the dry side of a shore. Use existing atlas plants and
 * leave inlets open. No per-frame sampling or added gameplay obstacles. */
export function parklandReeds(course: Course, reserved: ReadonlySet<number>, limit: number): GroveAccent[] {
  if (limit < 1 || course.theme !== "parkland") return [];
  const { width, height, tiles } = course;
  const wet = (i: number) => tiles[i] === "water" || tiles[i] === "wetland";
  const options: { id: number; rank: number; source: Point }[] = [];
  const bank = new Set<number>();
  for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
    const id = y * width + x;
    if ((tiles[id] !== "rough" && tiles[id] !== "deep_rough") || reserved.has(id)) continue;
    const water = wet(id - width) ? id - width : wet(id + width) ? id + width
      : wet(id - 1) ? id - 1 : wet(id + 1) ? id + 1 : -1;
    if (water < 0) continue;
    const source = { x: water % width, y: Math.floor(water / width) };
    bank.add(id);
    // Put small coves and isolated ponds ahead of long, straight banks.
    const depth = Number(wet(water + width)) + Number(wet(water - width))
      + Number(wet(water - 1)) + Number(wet(water + 1));
    const hash = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) >>> 0;
    options.push({ id, rank: depth * 0x100000000 + hash, source });
  }
  const anchors: Point[] = [];
  const result: GroveAccent[] = [];
  for (const { id, source } of options.sort((a, b) => a.rank - b.rank || a.id - b.id)) {
    const x = id % width, y = Math.floor(id / width);
    if (anchors.some(p => (p.x - x) ** 2 + (p.y - y) ** 2 < 25)) continue;
    anchors.push({ x, y });
    let members = 0;
    for (const offset of [0, 1, -1, width, -width, width + 1, -width - 1, width - 1, 1 - width]) {
      if (!bank.has(id + offset)) continue;
      const tile = { x: (id + offset) % width, y: Math.floor((id + offset) / width) };
      const variation = ((Math.imul(id + offset, 0x9e3779b1) >>> 16) & 255) / 255;
      result.push({
        source, tile, frame: "parkland_bush_reeds", scale: (members ? .46 : .74) + .32 * variation,
        offset: { x: .12 * Math.sign(source.x - tile.x), y: .12 * Math.sign(source.y - tile.y) },
      });
      if (result.length === limit) return result;
      if (++members === 3) break;
    }
  }
  return result;
}
