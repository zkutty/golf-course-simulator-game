import { describe, expect, it } from "vitest";
import type { Course, Point, Terrain } from "../models/types";
import { mulberry32 } from "../../utils/rng";
import { ARCHETYPES } from "./archetypes";
import { createGolferCapabilities } from "./capabilities";
import { buildStrategicGolferRound } from "./m47Round";
import { rollPersonality } from "./personality";
import { liveCourseSnapshot } from "./livePhysics";
import { followUpIntent } from "./strategicOptions";

// North-facing crop of Parkland 424242. Preserve the original coordinates
// and the heights and ground cover along the approach and escape lanes.
function northCourse(): Course {
  const width = 48, height = 48;
  const tiles = new Array<Terrain>(width * height).fill("rough");
  const elevations = new Array<number>(width * height).fill(0);
  const surface: Record<string, Terrain> = {
    ".": "rough", d: "deep_rough", f: "fairway", t: "tee", g: "green", w: "water", l: "wetland", s: "sand", a: "waste_area",
  };
  const rows = [
    ["................", "3332111112333333"],
    ["................", "2222111112333333"],
    ["................", "1111111112233333"],
    ["................", "1111111111233333"],
    ["................", "1111111111223333"],
    [".......gd.......", "1111111111122333"],
    [".......fd.d.....", "1111111111112333"],
    [".......fdd......", "1111111111112233"],
    [".....d.fd.d.....", "1111111111111223"],
    ["..dd.ddfd.......", "1111111111111122"],
    ["..dddddfdd......", "1111111111111112"],
    [".dddd.dfd.......", "1111111111111111"],
    ["...dd..f........", "1111111111111111"],
    ["....dd.f........", "1111111111111111"],
    [".......f........", "1111111111111111"],
    [".......f........", "1111111111111122"],
    [".......f........", "1111111111112222"],
    [".......f........", "1111111111112222"],
    [".......f........", "1111111111112222"],
    [".......f........", "1111111111112222"],
    [".......t...d....", "1111111111112222"],
    ["..........ddddd.", "1111111111111222"],
    ["...........d.ddd", "1111111111111222"],
    [".............ddd", "1101111111111222"],
  ];
  rows.forEach(([terrain, heights], y) => {
    for (let x = 0; x < terrain.length; x++) {
      const index = (y + 19) * width + x + 17;
      tiles[index] = surface[terrain[x]];
      elevations[index] = Number(heights[x]);
    }
  });
  return {
    name: "North approach", width, height, tiles, elevations,
    holes: [{ id: "h-2", tee: { x: 24, y: 39 }, green: { x: 24, y: 24 }, parMode: "MANUAL", parManual: 3 }],
    obstacles: [
      { x: 25, y: 42, type: "bush" },
      { x: 19, y: 42, type: "bush" },
      { x: 21, y: 30, type: "tree" },
      { x: 22, y: 28, type: "tree" },
      { x: 20, y: 29, type: "tree" },
      { x: 19, y: 30, type: "tree" },
      { x: 21, y: 31, type: "tree" },
      { x: 23, y: 29, type: "tree" },
      { x: 25, y: 29, type: "tree" },
      { x: 25, y: 27, type: "tree" },
      { x: 25, y: 25, type: "tree" },
      { x: 30, y: 41, type: "tree" },
      { x: 32, y: 41, type: "tree" },
      { x: 28, y: 40, type: "tree" },
    ],
    buildings: [], yardsPerTile: 10, baseGreenFee: 60, condition: .8,
  };
}

const movement = (from: Point, rest: Point) => Math.hypot(rest.x - from.x, rest.y - from.y);

function publicRound(index: number, course = northCourse()) {
  const rng = mulberry32(424242 + index * 131);
  const archetype = Object.values(ARCHETYPES)[index % Object.values(ARCHETYPES).length];
  const personality = rollPersonality(archetype.personality, rng);
  const capabilities = createGolferCapabilities({ personality, seed: 424242 + index });
  return buildStrategicGolferRound({
    course, entry: course.holes[0].tee!, rng, personality, capabilities,
    skipPreRoundPurchases: true,
  });
}

describe("tree escape in public rounds", () => {
  it.each([
    { index: 290, from: { x: 25.23363, y: 25.035872 } },
    { index: 417, from: { x: 25.082904, y: 24.996648 } },
  ])("leaves the trunk and finishes without a stationary retry (North $index)", ({ index, from }) => {
    const outcomes = publicRound(index).shotOutcomes!;
    const at = outcomes.findIndex((shot) => movement(shot.from, from) < .00001);
    expect(at).toBeGreaterThan(0);
    const escape = outcomes[at];
    expect(escape.from).toEqual(outcomes[at - 1].rest);
    const tree = { x: 25, y: 25 };
    expect(movement(tree, escape.rest)).toBeGreaterThan(movement(tree, from) + .6);
    expect(outcomes.at(-1)?.greenPutting || outcomes.at(-1)?.holed).toBeTruthy();
    expect(escape.penaltyStrokes).toBe(0);
    expect(escape.ruling).toMatchObject({ status: "in_play", penaltyKind: "none" });
    expect(escape.relief).toMatchObject({ status: "not_required", type: "none" });
    expect(escape.sharedOutcome?.collision.kind).toBe("none");
    expect(escape.rest).toEqual(escape.sharedOutcome?.finalPosition);
    expect(escape.rest).toEqual(escape.sharedOutcome?.physicalRest);
  });

  it("stays below the branches on the return shot instead of repeating a blocked wedge", () => {
    const course = northCourse();
    const east = ({ x, y }: Point) => ({ x: course.width - y, y: x });
    const rotate = <T,>(grid: T[]) => grid.map((_, i) => {
      const x = i % course.width, y = Math.floor(i / course.width);
      return grid[((course.width - x) % course.width) * course.width + y];
    });
    course.tiles = rotate(course.tiles);
    course.elevations = rotate(course.elevations);
    course.obstacles = course.obstacles.map(tree => ({ ...tree, ...east(tree) }));
    course.holes[0].tee = east(course.holes[0].tee!);
    const shots = publicRound(563, course).shotOutcomes!;
    expect(shots[1].sharedOutcome?.collision).toMatchObject({ kind: "obstacle", obstacleType: "tree" });
    expect(shots[2].lieAfter).toBe("rough");
    expect(shots[3]).toMatchObject({ club: "Chip", lieAfter: "green", penaltyStrokes: 0 });
    expect(shots[3].sharedOutcome?.collision.kind).toBe("none");
    expect(shots[3].greenPutting).toBeDefined();
  });

  it.each(["legacy", "open"] as const)("preserves %s follow-up selection when the prior shot stalls", (mode) => {
    const course = northCourse();
    if (mode === "open") course.obstacles = [];
    const rng = mulberry32(424242 + 290 * 131);
    const personality = rollPersonality(ARCHETYPES.casual.personality, rng);
    const capabilities = createGolferCapabilities({ personality, seed: 424242 + 290 });
    const snapshot = liveCourseSnapshot({
      course, teeSet: "member", pinRotation: "A", capabilities,
      modernShotModel: mode === "open",
    });
    const from = mode === "legacy" ? { x: 25.23363, y: 25.035872 } : { x: 24, y: 35 };
    const args = {
      course, hole: course.holes[0], from, capabilities, personality, snapshot,
      lie: mode === "legacy" ? "deep_rough" : "fairway", shotNumber: 6, obstacleRecoveryContext: true,
    };
    // Both histories have the same strategic progress context; only the
    // realized travel differs enough to qualify as a physical stall.
    const moving = followUpIntent({ ...args, recentOutcomes: [{ from: { x: from.x + .31, y: from.y }, rest: from }] });
    const stalled = followUpIntent({ ...args, recentOutcomes: [{ from, rest: from }] });
    expect(stalled).toEqual(moving);
  });
});
