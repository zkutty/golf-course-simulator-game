import { describe, expect, it } from "vitest";
import type { PlayerPlayableRound, PlayerShotTrace } from "../../game/models/playerProTypes";
import { createRetainedShotMotion } from "../../game/rules/shotMotion";
import { playerShotPlaybackFrame } from "../../game/playerPro/shotPlayback";
import { playerPuttCloseUpFocus } from "./playerPuttCloseUp";

function fixture(partner = false) {
  const at = (x: number) => ({ point: { x, y: 5 }, heightYards: 5 });
  const putt = (from: number, to: number) => createRetainedShotMotion({
    identity: { shotId: "putt", holeId: "h1", shotNumber: 2, seed: 1, club: "Putter", style: "putt", modelVersion: "club_styles_v1" },
    yardsPerTile: 10, from: at(from), landing: at(from), physicalRest: at(to), flight: null,
    rollPath: [at(from), at(to)], holed: false,
  })!;
  const shot = { id: partner ? "partner-shot-1" : "s1", holeId: "h1", club: "7 Iron",
    greenPutting: { strokes: [putt(8, 9), putt(9, 10)] } } as unknown as PlayerShotTrace;
  const round = { phase: "flight", pendingShot: shot,
    practicePartner: partner ? { status: "playing" } : undefined,
    course: { width: 20, elevations: [], holes: [{ id: "h1", pin: { x: 10, y: 5 } }] },
  } as unknown as PlayerPlayableRound;
  const frame = { ...playerShotPlaybackFrame(shot.id, .3), strokeIndex: 1, strokeProgress: 0 };
  return { shot, round, frame };
}

describe("playerPuttCloseUpFocus", () => {
  it.each([false, true])("frames retained putts before contact for partner=%s and stays fixed between putts", (partner) => {
    const { round, frame } = fixture(partner);
    const focus = playerPuttCloseUpFocus(round, frame);
    expect(focus?.points).toContainEqual({ x: 8.5, y: 5.5, elevation: 2 });
    expect(focus?.points).toContainEqual({ x: 10.5, y: 5.5, elevation: 0 });
    expect(playerPuttCloseUpFocus(round, { ...frame, strokeIndex: 2, motionProgress: .7 })).toBe(focus);
  });

  it("ignores approach, stale, completed, skipped and missing retained frames", () => {
    const { round, frame } = fixture();
    expect(playerPuttCloseUpFocus(round, { ...frame, strokeIndex: 0 })).toBeNull();
    expect(playerPuttCloseUpFocus(round, { ...frame, shotId: "old" })).toBeNull();
    expect(playerPuttCloseUpFocus(round, { ...frame, complete: true })).toBeNull();
    expect(playerPuttCloseUpFocus({ ...round, phase: "hole_complete" }, frame)).toBeNull();
    expect(playerPuttCloseUpFocus(round, { ...frame, strokeIndex: 3 })).toBeNull();
    expect(playerPuttCloseUpFocus(round, null)).toBeNull();
  });

  it("supports a direct putter swing and excludes invalid retained strokes even after caching", () => {
    const { round, shot, frame } = fixture();
    const putts = shot.greenPutting!.strokes!;
    const invalid = { ...putts[1], version: 2 };
    const direct = { ...shot, club: "Putter", sharedOutcome: { motion: putts[0] },
      greenPutting: { strokes: [invalid] } } as unknown as PlayerShotTrace;
    const directRound = { ...round, pendingShot: direct };
    expect(playerPuttCloseUpFocus(directRound, { ...frame, strokeIndex: 0 })).not.toBeNull();
    expect(playerPuttCloseUpFocus(directRound, { ...frame, strokeIndex: 1 })).toBeNull();
  });
});
