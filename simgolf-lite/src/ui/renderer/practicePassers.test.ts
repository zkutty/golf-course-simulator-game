import { describe, expect, it } from "vitest";
import type { PlayerRoundCourseSnapshot } from "../../game/models/playerProTypes";
import { passingPair, practicePath } from "./practicePassers";
import { practiceResponse } from "./practiceConversation";
import type { PlayerShotOutcomeBeat } from "../../game/playerPro/playerPuttReaction";

function course() {
  const tiles = Array(240).fill("rough");
  for (let x = 2; x < 22; x++) tiles[x + 24 * 6] = "path";
  return { width: 24, height: 10, tiles, elevations: Array(240).fill(0), obstacles: [],
    holes: [{ tee: { x: 2, y: 2 }, pin: { x: 21, y: 2 } }] } as unknown as PlayerRoundCourseSnapshot;
}

describe("a passing practice group", () => {
  it("follows only the connected path and waits at the far end without wrapping", () => {
    const source = course(), path = practicePath(source, 0)!;
    expect(path.distance).toBe(19);
    for (let t = 0; t <= 30; t += .1) {
      const [a, b] = passingPair(path, t);
      expect(a!.point.x - b!.point.x).toBeGreaterThan(2);
      expect(a!.point.y).toBe(6);
      expect(b!.point.y).toBe(6);
    }
    expect(passingPair(path, 300)).toEqual(passingPair(path, 90));
    expect(passingPair(path, 300).every(p => !p.walking)).toBe(true);
  });

  it("rejects gaps, obstacles, cliffs, nearby disconnected paths and missing geometry", () => {
    const source = course(), index = 6 * 24 + 8;
    source.tiles[index] = "water";
    expect(practicePath(source, 0)).toBeUndefined();
    source.tiles[index] = "path";
    source.obstacles.push({ x: 8, y: 6, type: "tree" });
    expect(practicePath(source, 0)).toBeUndefined();
    source.obstacles = [];
    source.elevations[index] = 3;
    expect(practicePath(source, 0)).toBeUndefined();
    expect(practicePath(source, 1)).toBeUndefined();
    expect(practicePath({ ...source, tiles: [] }, 0)).toBeUndefined();
  });
});

describe("practice conversation", () => {
  const beat = (kind: PlayerShotOutcomeBeat["kind"], progress = .5, make = "normal") =>
    ({ kind, progress, make }) as PlayerShotOutcomeBeat;

  it("delays a partner response, keeps tap-ins quiet and never reacts after the beat", () => {
    expect(practiceResponse(undefined)).toBeUndefined();
    for (const t of [-1, 0, .15, 1, NaN]) expect(practiceResponse(beat("approach", t))).toBeUndefined();
    expect(practiceResponse(beat("holed"))).toBeUndefined();
    expect(practiceResponse(beat("holed", .55, "long"))?.pose.socialPose).toBe("ack");
    expect(practiceResponse(beat("bunker"), true)?.line).toBe("practice.chat.sameSand");
    expect(practiceResponse(beat("bunker"))?.line).toBe("practice.chat.sand");
    expect(practiceResponse(beat("bunker"), false, .8)?.line).toBe("practice.chat.splash");
    expect(practiceResponse(beat("bunker"), true, .8)?.line).toBe("practice.chat.sameSand");
    expect(practiceResponse(beat("approach"), false, .72)?.line).toBe("practice.chat.leave");
    expect(practiceResponse(beat("near_miss"), false, .72)?.line).toBe("practice.chat.line");
    expect(practiceResponse(beat("approach"))?.line).toBe("practice.chat.close");
    for (const kind of ["near_miss", "bunker", "penalty_area", "out_of_bounds"] as const) {
      expect(practiceResponse(beat(kind))?.pose).toEqual({ preShotPose: "lean" });
    }
  });
});
