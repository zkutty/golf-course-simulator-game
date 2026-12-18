import { vendorPose } from "./refreshmentHandoff";
import { worldToIso } from "../../../game/render/iso";
import { describe, expect, it } from "vitest";
import { CUP_TRANSFER_PROGRESS, golferRefreshmentPose, handoffReach, handoffStep, practiceServiceProgress, serviceFrames } from "./golferRefreshment";

describe("public golfer refreshment choreography", () => {
  it("plants both feet with an empty hand while offering, then resumes the same stride", () => {
    const walker = { dx: 1, dy: -1, moving: true };
    expect(vendorPose(walker, 0, false, .39)).toMatchObject({ anim: "patrol", col: 3 });
    const stopped = { ...walker, moving: false };
    const idle = vendorPose(stopped, 0, false, .39);
    expect(idle).toEqual({ anim: "serve", col: 8, row: 0, mirror: true });
    expect(vendorPose(stopped, 0, false, .95)).toEqual(idle);
    expect(vendorPose(walker, 0, true, .12)).toEqual(idle);
    expect(vendorPose(stopped, 180, false, .39).mirror).toBe(false);
    expect(vendorPose({ ...stopped, handoffProgress: .29 }, 0, false, .39).col).toBe(3);
    expect(vendorPose({ ...stopped, handoffProgress: .30 }, 0, false, .39).col).toBe(4);
  });

  it("transfers ownership on the same frame for both actors, including reduced motion", () => {
    expect(serviceFrames(.29999, false)).toEqual({ serve: 3, drink: 3 });
    expect(serviceFrames(.30, false)).toEqual({ serve: 4, drink: 4 });
    expect(serviceFrames(.29999, true)).toEqual({ serve: 0, drink: 0 });
    expect(serviceFrames(.30, true)).toEqual({ serve: 8, drink: 11 });
    expect(serviceFrames(.64, false)).toEqual({ serve: 8, drink: 8 });
    expect(serviceFrames(.91, false, "salute")).toEqual({ serve: 7, drink: 12 });
    expect(serviceFrames(.91, true, "salute").drink).toBe(11);
  });

  it("matches the practice receipt exactly, including a restored mid-service frame", () => {
    expect([0, .5, 1].map(practiceServiceProgress)).toEqual([0, .30, 1]);
    expect(serviceFrames(practiceServiceProgress(.499), false).serve).toBe(3);
    expect(serviceFrames(practiceServiceProgress(.5), false).serve).toBe(4);
  });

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
