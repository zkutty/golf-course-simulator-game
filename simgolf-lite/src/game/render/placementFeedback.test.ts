import { describe, expect, it } from "vitest";
import { DEFAULT_STATE } from "../gameState";
import { applyAction } from "../../core/reducer";
import { createNewGame } from "../gen/newGame";
import { defaultObstaclePlantId } from "../models/plantRegistry";
import type { Terrain } from "../models/types";
import { treeBeds, treeCareTiles } from "../geometry/treeFootprint";
import { movingTool, placementFeedback, placementRewardTiles, placementRewardFrame, type PlacementContext } from "./placementFeedback";

const state = { ...DEFAULT_STATE, ...createNewGame({ theme: "parkland", mode: "sandbox", courseName: "First Fairway",
  seed: 424242, experienceProfile: "classic", economicPressure: "balanced" }) };
const context: PlacementContext = { seed: 424242, multiplier: 1, reputation: 100, cash: state.world.cash,
  tool: { kind: "nature", free: false, item: { type: "tree", plantId: defaultObstaclePlantId("parkland", "tree"), origin: "player" } } };
const at = { x: 112, y: 69 };

describe("placement feedback", () => {
  it("previews the original object at zero cost and rejects occupied move destinations", () => {
    const course = { ...state.course, decorations: [{ ...at, kind: "bench" as const, rotation: 2 as const }] };
    const tool = movingTool(course, { kind: "decor", from: at })!;
    expect(tool).toMatchObject({ item: { kind: "bench", rotation: 2 }, free: true });
    const preview = { ...context, tool, movingFrom: at, cash: 0 };
    expect(placementFeedback(course, at, preview)).toMatchObject({ valid: false, cost: 0 });
    const to = { ...at, x: at.x + 1 };
    expect(placementFeedback(course, to, preview)).toMatchObject({ valid: true, cost: 0 });
    const blocked = { ...course, obstacles: [{ ...to, type: "tree" as const }] };
    expect(placementFeedback(blocked, to, preview)?.valid).toBe(false);
    expect(course.decorations[0]).toMatchObject(at);
  });
  it("quotes the accepted purchase exactly and yields to removal on the next hover", () => {
    const quote = placementFeedback(state.course, at, context);
    expect(quote?.valid).toBe(true);
    const next = applyAction(state, { type: "PLACE_OBSTACLE", ...at, obstacleType: "tree" });
    expect(state.world.cash - next.world.cash).toBe(quote?.cost);
    expect(placementFeedback(next.course, at, context)).toBeNull();
    expect(placementFeedback(state.course, at, { ...context, cash: 0 })?.valid).toBe(false);
  });
  it("respects water, locked sites and reward pricing without mutating the course", () => {
    const course = structuredClone(state.course);
    course.tiles[at.y * course.width + at.x] = "water";
    expect(placementFeedback(course, at, context)?.valid).toBe(false);
    expect(placementFeedback(course, {x:-1,y:0}, context)).toBeNull();
    expect(placementFeedback(course, at, { ...context, tool: { kind: "building", type: "snack_bar" } })?.valid).toBe(false);
    if (context.tool.kind !== "nature") throw Error("fixture");
    expect(placementFeedback(state.course, at, { ...context, cash: 0, tool: { ...context.tool, free:true } })).toMatchObject({valid:true,cost:0});
    expect(state.course.obstacles.some(o => o.x === at.x && o.y === at.y)).toBe(false);
  });
  it("shows the closest active pin for valid tree previews without changing price or restricting play", () => {
    const course = structuredClone(state.course);
    const cost = placementFeedback(course, at, context)?.cost;
    const pin = { x: at.x - 1, y: at.y + 1 };
    course.yardsPerTile = 10;
    course.activePinRotation = "B";
    course.holes = [
      { tee: null, green: at, parMode: "AUTO" },
      { tee: { x: 90, y: 70 }, green: { x: at.x + 3, y: at.y }, parMode: "AUTO" },
      { tee: { x: 90, y: 75 }, green: { x: at.x + 7, y: at.y }, pinPositions: { B: pin }, parMode: "AUTO" },
    ];
    expect(placementFeedback(course, at, context)?.valid).toBe(false);
    course.holes[0].green = null;
    expect(placementFeedback(course, at, context)).toMatchObject({ cost, valid: true, nearbyPin: { pin, holeNumber: 3, yards: 14 } });
    expect(placementFeedback(course, at, { ...context, cash: 0 })?.nearbyPin).toBeUndefined();
    expect(placementFeedback(course, at, { ...context, tool: { kind: "nature", free: true, item: { type: "rock" } } })?.nearbyPin).toBeUndefined();
    course.holes.pop();
    expect(placementFeedback(course, at, context)?.nearbyPin).toMatchObject({ holeNumber: 2, yards: 30 });
    course.holes[1].green = { x: at.x + 3, y: at.y + 2 };
    expect(placementFeedback(course, at, context)?.nearbyPin).toBeUndefined();
  });

  it("quotes the irregular fairway-tree patch that the purchase creates", () => {
    const { width } = state.course;
    const index = at.y * width + at.x;
    const tiles = state.course.tiles.slice();
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) tiles[index + dy * width + dx] = "fairway";
    tiles[index - width] = "green";
    const course = { ...state.course, tiles, obstacles: [{ x: at.x + 1, y: at.y, type: "tree" as const }] };
    const preview = placementFeedback(course, at, context);
    expect(preview?.treeBed?.ring.some((point) => point.x > at.x + 1)).toBe(true);
    expect(preview?.treeBed?.ring.every((point) => point.y >= at.y)).toBe(true);
    expect(placementFeedback(course, at, { ...context, cash: 0 })?.treeBed).toBeUndefined();
    expect(treeBeds(course).has(index)).toBe(false);

    const placed = applyAction({ ...state, course }, { type: "PLACE_OBSTACLE", ...at, obstacleType: "tree" });
    expect(placed.course.tiles).toBe(tiles);
    expect(placed.course.tiles[index]).toBe("fairway");
    expect(treeCareTiles(placed.course)[index]).toBe("rough");
    expect(treeBeds(placed.course).get(index)).toEqual(preview?.treeBed);
    expect(state.world.cash - placed.world.cash).toBe(preview?.cost);
  });

  it("shows smaller shrub beds but omits the patch for rocks and trees off fairway", () => {
    const quote = (terrain: Terrain, tool = context.tool) => {
      const tiles = [...state.course.tiles];
      tiles[at.y * state.course.width + at.x] = terrain;
      return placementFeedback({ ...state.course, tiles }, at, { ...context, tool });
    };
    for (const terrain of ["rough", "deep_rough", "green", "tee", "path", "sand", "waste_area", "water", "wetland"] as const) {
      expect(quote(terrain)?.treeBed).toBeUndefined();
    }
    expect(quote("fairway", { kind: "nature", item: { type: "bush" }, free: true })).toMatchObject({ valid: true, treeBed: { shrub: true } });
    expect(quote("fairway", { kind: "nature", item: { type: "rock" }, free: true })).toMatchObject({ valid: true, treeBed: undefined });
  });

  it("quotes the same bench and orientation that the editor commits", () => {
    const decoration = { ...at, kind:"bench" as const, rotation: 1 as const };
    const preview = placementFeedback(state.course, at, { ...context, tool: {kind:"decor", item:decoration, free:false} });
    const next = applyAction(state, { type: "PLACE_DECORATION", decoration });
    expect(preview).toMatchObject({ flip:true, width: .62, valid:true, cost:state.world.cash-next.world.cash });
  });
});


describe("committed landscape reward", () => {
  it("covers both ends of a long drag with bounded work and leaves the receipt unchanged", () => {
    const tiles = Array.from({ length: 2000 }, (_, x) => ({ x, y: 7 }));
    const receipt = { x: 1999, y: 7, cost: 250, at: 0, tiles };
    const before = structuredClone(receipt);
    const reward = placementRewardTiles(receipt);
    expect(reward).toHaveLength(64);
    expect(reward[0]).toEqual(tiles[0]);
    expect(reward.at(-1)).toEqual(tiles.at(-1));
    expect(receipt).toEqual(before);
    expect(placementRewardTiles({ x: 2, y: 3, cost: 0, at: 0 })).toEqual([{ x: 2, y: 3 }]);
  });
  it("uses only committed points and settles completely, with static reduced motion feedback", () => {
    const tiles = [{ x: 1, y: 2 }, { x: 4, y: 5 }];
    expect(placementRewardTiles({ x: 4, y: 5, cost: 1, at: 0, tiles })).toEqual(tiles);
    expect(placementRewardFrame(-1, true)).toBeNull();
    expect(placementRewardFrame(760, true)).toBeNull();
    expect(placementRewardFrame(0, true)!.alpha).toBeGreaterThan(placementRewardFrame(600, true)!.alpha);
    expect(placementRewardFrame(0, false)).toEqual(placementRewardFrame(600, false));
    expect(placementRewardFrame(600, false)!.progress).toBe(0);
  });
});
