import { describe, expect, it } from "vitest";
import { DEFAULT_STATE } from "../gameState";
import { applyAction } from "../../core/reducer";
import { createNewGame } from "../gen/newGame";
import { defaultObstaclePlantId } from "../models/plantRegistry";
import { placementFeedback, type PlacementContext } from "./placementFeedback";

const state = { ...DEFAULT_STATE, ...createNewGame({ theme: "parkland", mode: "sandbox", courseName: "First Fairway",
  seed: 424242, experienceProfile: "classic", economicPressure: "balanced" }) };
const context: PlacementContext = { seed: 424242, multiplier: 1, reputation: 100, cash: state.world.cash,
  tool: { kind: "nature", free: false, item: { type: "tree", plantId: defaultObstaclePlantId("parkland", "tree"), origin: "player" } } };
const at = { x: 112, y: 69 };

describe("placement feedback", () => {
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
  it("quotes the same bench and orientation that the editor commits", () => {
    const decoration = { ...at, kind:"bench" as const, rotation: 1 as const };
    const preview = placementFeedback(state.course, at, { ...context, tool: {kind:"decor", item:decoration, free:false} });
    const next = applyAction(state, { type: "PLACE_DECORATION", decoration });
    expect(preview).toMatchObject({ flip:true, valid:true, cost:state.world.cash-next.world.cash });
  });
});
