import { describe, expect, it } from "vitest";
import type { Course, Point } from "../models/types";
import type { Golfer, GolferRenderData, Segment } from "./types";
import { entryPoint } from "./golfer";
import { findWalkPath } from "./walkPath";
import { standingBag } from "./standingBag";
import { companyGround } from "./companyGround";
import { clubhouseCompany } from "./clubhouseCompany";

const from = { x: 10, y: 10 }, to = { x: 11, y: 10 };
function course(): Course {
  return { name: "Club", width: 20, height: 20, tiles: Array(400).fill("fairway"),
    elevations: Array(400).fill(0), obstacles: [], buildings: [], baseGreenFee: 25, condition: 1, yardsPerTile: 10,
    holes: [{ tee: { x: 3, y: 3 }, green: to, parMode: "MANUAL", parManual: 3 }] };
}
function leg(kind: Segment["kind"], start = from, end = to, club = "Putter"): Segment {
  return { kind, from: start, to: end, holeIndex: 0, dur: 1,
    motion: kind === "flight" ? { identity: { club } } as Segment["motion"] : undefined };
}
function player(id: number, segments: Segment[]) {
  return { id, segments, segIndex: 0, scoredHoles: 0, groupId: "group" } as Golfer;
}
function row(id: number, p: Point = from, segKind = "walk") {
  return { id, ...p, segKind } as GolferRenderData;
}

describe("carry bags", () => {
  it("reserves separate dry fringe spots for a foursome throughout address, putting and collection", () => {
    const c = course();
    for (let y = 9; y <= 11; y++) for (let x = 9; x <= 12; x++) c.tiles[y * c.width + x] = "green";
    const group = [4, 3, 1, 2].map(id => player(id, [
      leg("pause"), leg("flight"), leg("walk"), leg("pause"), leg("flight", to, from), leg("walk"), { ...leg("pause"), greenTask: "collect" },
    ]));
    const spots = group.map(g => standingBag(c, group, g, row(g.id))!);
    expect(new Set(spots.map(p => JSON.stringify(p))).size).toBe(4);
    for (const [i, g] of group.entries()) {
      expect(companyGround(c, spots[i])).toBe(true);
      for (const segIndex of [1, 2, 3, 4, 5, 6]) {
        g.segIndex = segIndex;
        g.lastMotionSegmentIndex = segIndex >= 5 ? 4 : 1;
        expect(standingBag(c, group, g, { ...row(g.id), shortWalk: true })).toEqual(spots[i]);
      }
    }
  });
  it("reserves different reachable bags for players sharing a tee in either roster order", () => {
    const c = course();
    const group = [4, 1, 3, 2].map(id => {
      const drive = leg("flight", from, to, "Driver");
      drive.motion = { identity: { club: "Driver", shotNumber: 1 } } as Segment["motion"];
      return player(id, [drive, leg("pause")]);
    });
    const positions = group.map(g => standingBag(c, group, g, row(g.id))!);
    for (const [i, p] of positions.entries()) {
      expect(companyGround(c, p)).toBe(true);
      for (const q of positions.slice(0, i)) {
        for (const side of [1, -1]) {
          const u = p.x - q.x, v = side * (p.y - q.y);
          expect(Math.abs(u - v) * 32 > 12 || Math.abs(u + v) * 16 > 31).toBe(true);
        }
      }
      group[i].segIndex = 1;
      expect(standingBag(c, group, group[i], row(group[i].id))).toEqual(p);
    }
    const reversed = structuredClone(group).reverse();
    expect(reversed.map(g => standingBag(c, reversed, g, row(g.id))).reverse()).toEqual(positions);
  });

  it("does not park a bag across water even if the far bank has room", () => {
    const c = course();
    c.tiles.fill("water");
    c.tiles[10 * c.width + 10] = "fairway";
    c.tiles[10 * c.width + 8] = "rough";
    const g = player(1, [leg("flight", from, to, "Driver")]);
    expect(standingBag(c, [g], g, row(1))).toBeUndefined();
  });

  it("holds at a real lie, suppresses duplicates and clears at departure or an unsafe edit", () => {
    const c = course(), g = player(1, [leg("pause"), leg("flight", from, to, "Driver"), leg("walk")]);
    const spot = standingBag(c, [g], g, row(1));
    expect(spot).toBeDefined();
    g.segIndex = 1;
    expect(standingBag(c, [g], g, row(1))).toEqual(spot);
    for (const mobilityUnitMode of ["riding_cart", "pushcart"] as const) {
      expect(standingBag(c, [g], g, { ...row(1), mobilityUnitMode })).toBeUndefined();
    }
    expect(standingBag({ ...c, tiles: Array(400).fill("water") }, [g], g, row(1))).toBeUndefined();
    g.segIndex = 2;
    expect(standingBag(c, [g], g, row(1))).toBeUndefined();
    g.segIndex = 1;
    g.segments[1].motion = undefined;
    expect(standingBag(c, [g], g, row(1))).toBeUndefined();
  });
});

describe("clubhouse company", () => {
  it("routes out and back through the front door when a clubhouse covers the old gate", () => {
    const c = course();
    c.buildings.push({ id: "club", type: "clubhouse", x: 0, y: 8 });
    const entry = entryPoint(c);
    expect(entry).toEqual({ x: 1, y: 11 });
    expect(findWalkPath(c, entry, to)).not.toBeNull();
    expect(findWalkPath(c, to, entry)).not.toBeNull();
  });

  const shop = { ...leg("pause"), concession: { buildingType: "pro_shop" } } as Segment;
  it("lets a shopper answer a departing partner once, with no transaction or position change", () => {
    const pair = [player(1, [leg("walk")]), player(2, [shop])];
    const original = structuredClone(pair);
    const visit = (x: number) => {
      const rows = [row(1, { x, y: 10 }), row(2, from, "pause")];
      clubhouseCompany(pair, rows, from);
      return rows;
    };
    expect(visit(12)[0].courseRemark).toBe("meetOnFirst");
    expect(visit(13.5).every(r => !r.courseRemark)).toBe(true);
    expect(visit(15)[1]).toMatchObject({ courseRemark: "getTees", socialPose: "ack", x: 10 });
    expect(visit(17).every(r => !r.courseRemark)).toBe(true);
    expect(pair).toEqual(original);
  });
  it("lets a returning guest greet another group and respects an active service", () => {
    const pair = [player(1, [leg("walk")]), { ...player(2, [leg("walk")]), groupId: "next" }];
    const a = { ...row(1), leavingCourse: true }, b = row(2, to);
    clubhouseCompany(pair, [a, { ...b, detour: "service" }], from);
    expect(a.courseRemark).toBeUndefined();
    clubhouseCompany(pair, [a, b], from);
    expect(a.courseRemark).toBe("enjoyRound");
  });
});

it("gives two real customers space to talk at one counter and releases both before departure", () => {
  const counter = { ...leg("pause"), dur: 5, concession: { buildingType: "pro_shop", buildingId: "counter" } } as Segment;
  const pair = [player(2, [counter]), player(1, [counter])];
  for (const member of pair) member.pos = { ...from };
  function visit(elapsed: number, c = course()) {
    for (const g of pair) g.segElapsed = elapsed;
    const saved = structuredClone(pair);
    const rows = [row(2, from, "pause"), row(1, from, "pause")];
    clubhouseCompany(pair, rows, from, c);
    expect(pair).toEqual(saved);
    return rows;
  }
  expect(visit(.1)[0].steppingAside).toBe(true);
  expect(visit(1)[1].courseRemark).toBe("spareBall");
  expect(visit(2.6)[0]).toMatchObject({ x: 11, socialPose: "ack", courseRemark: "spareSleeve" });
  expect(visit(4.99)[0].x).toBeCloseTo(10, 1);
  const blocked = course();
  blocked.tiles.fill("water");
  expect(visit(1, blocked).every(r => !r.courseRemark && r.x === 10)).toBe(true);
});
