import { describe, expect, it } from "vitest";
import { selectFlagAction, type FlagActionState } from "./flagActionModel";

const local: FlagActionState = {
  canPractice: true,
  admission: { canOpen: true, blockers: [] },
  practiceBusy: false,
  firstPublicTee: false,
  watchAvailable: false,
  publicOpen: false,
  selectedOnRoute: true,
  threeHolePreview: false,
  validHoles: 1,
  layoutClosed: false,
};

describe("landscape flag action", () => {
  it("offers local practice with admission even before public opening is unlocked", () => {
    expect(selectFlagAction(local)).toEqual({ kind: "practice", target: 9 });
    expect(selectFlagAction({ ...local, threeHolePreview: true })).toEqual({ kind: "practice", target: 3 });
  });

  it("uses admission to route an unsafe local hole back to repair", () => {
    expect(selectFlagAction({ ...local, admission: { canOpen: false, blockers: ["Move the flag onto your land."] } }))
      .toEqual({ kind: "repair", target: 9 });
    expect(selectFlagAction({ ...local, admission: null })).toBeNull();
    expect(selectFlagAction({ ...local, canPractice: false })).toBeNull();
  });

  it("suppresses competing actions while a pair is playing or starting", () => {
    expect(selectFlagAction({ ...local, practiceBusy: true })).toBeNull();
    expect(selectFlagAction({ ...local, practiceBusy: true, publicOpen: true, firstPublicTee: true, watchAvailable: true }))
      .toBeNull();
  });

  it("watches the first real public group only for its eligible published route", () => {
    const publicTee = { ...local, publicOpen: true, firstPublicTee: true, watchAvailable: true };
    expect(selectFlagAction(publicTee)).toEqual({ kind: "watch", target: 9 });
    expect(selectFlagAction({ ...publicTee, selectedOnRoute: false })).toBeNull();
    expect(selectFlagAction({ ...publicTee, watchAvailable: false })).toBeNull();
    expect(selectFlagAction({ ...publicTee, firstPublicTee: false })).toBeNull();
    expect(selectFlagAction({ ...publicTee, publicOpen: false })).toEqual({ kind: "practice", target: 9 });
  });

  it("never advertises local practice during the public availability refresh", () => {
    expect(selectFlagAction({ ...local, publicOpen: true })).toBeNull();
    expect(selectFlagAction({ ...local, publicOpen: true, admission: { canOpen: false, blockers: ["Repair the route."] } }))
      .toBeNull();
  });

  it("opens routing for a closed layout only after the existing public target is met", () => {
    expect(selectFlagAction({ ...local, layoutClosed: true, validHoles: 3 })).toEqual({ kind: "practice", target: 9 });
    expect(selectFlagAction({ ...local, layoutClosed: true, validHoles: 3, threeHolePreview: true }))
      .toEqual({ kind: "routing", target: 3 });
    expect(selectFlagAction({ ...local, layoutClosed: true, validHoles: 9 })).toEqual({ kind: "routing", target: 9 });
    expect(selectFlagAction({ ...local, validHoles: 9 })).toEqual({ kind: "practice", target: 9 });
    expect(selectFlagAction({ ...local, canPractice: false, layoutClosed: true, validHoles: 9 }))
      .toEqual({ kind: "routing", target: 9 });
  });

  it("repairs the selected hole before offering routing on an otherwise complete layout", () => {
    expect(selectFlagAction({ ...local, layoutClosed: true, validHoles: 9,
      admission: { canOpen: false, blockers: ["Move the tee."] } })).toEqual({ kind: "repair", target: 9 });
  });
});
