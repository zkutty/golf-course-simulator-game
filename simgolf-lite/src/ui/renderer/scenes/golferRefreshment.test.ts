import { worldToIso } from "../../../game/render/iso";
import { describe, expect, it } from "vitest";
import { CUP_TRANSFER_PROGRESS, golferRefreshmentPose, handoffReach, handoffStep } from "./golferRefreshment";

describe("public golfer refreshment choreography", () => {
  it("steps into reach without covering the guest, then resumes the same patrol across all camera angles", () => {
    const guest = { x: 106, y: 64 };
    for (const vendor of [{ x: 106, y: 62.77 }, { x: 106.78, y: 64.95 }]) {
      for (const rotation of [0, 90, 180, 270] as const) {
        expect(handoffStep(vendor, guest, rotation, 0)).toEqual(vendor);
        const foot = handoffStep(vendor, guest, rotation, CUP_TRANSFER_PROGRESS);
        const delta = worldToIso(foot.x - guest.x, foot.y - guest.y, 0, rotation);
        expect(Math.abs(delta.x)).toBeCloseTo(21);
        expect(Math.abs(delta.y)).toBeLessThan(7.01);
        expect(handoffStep(vendor, guest, rotation, 1)).toEqual(vendor);
      }
    }
  });

  it("accepts the one cup exactly at the vendor's full reach, then lifts, sips and lowers", () => {
    const contact = { x: 17, y: -15 };
    const pose = (p: number) => golferRefreshmentPose(p, 7, false, false, contact);
    expect(handoffReach(CUP_TRANSFER_PROGRESS)).toBe(1);
    expect(pose(.29).ownsCup).toBe(false);
    expect(pose(CUP_TRANSFER_PROGRESS)).toMatchObject({ ownsCup: true, phase: "receive", hand: contact });
    expect(pose(.46).phase).toBe("lift");
    expect(pose(.64)).toMatchObject({ phase: "sip", ownsCup: true });
    expect(pose(.64).tilt).toBeGreaterThan(.5);
    expect(pose(.64).hand.y).toBeLessThan(pose(.92).hand.y - 4);
    expect(pose(.80).phase).toBe("lower");
    expect(pose(1)).toMatchObject({ phase: "settle", tilt: 0, tip: 0 });
    expect(handoffReach(.53)).toBe(0);
  });

  it("holds simulation-time poses across pause and reload, with identity-based variation", () => {
    const before = golferRefreshmentPose(.64, 7, false, true);
    expect(golferRefreshmentPose(.64, 7, false, true)).toEqual(before);
    expect(golferRefreshmentPose(.64, 8, false, true)).not.toEqual(before);
    expect(golferRefreshmentPose(NaN, 7, false, true)).toEqual(golferRefreshmentPose(0, 7, false, true));
  });

  it("keeps reduced motion still and permits a brim tip only after a flagged drink is down", () => {
    expect(golferRefreshmentPose(.4, 7, true, true)).toEqual(golferRefreshmentPose(.96, 7, true, true));
    expect(golferRefreshmentPose(.64, 7, false, true).tip).toBe(0);
    expect(golferRefreshmentPose(.94, 7, false, false).tip).toBe(0);
    expect(golferRefreshmentPose(.94, 7, false, true).tip).toBe(1);
  });
});
