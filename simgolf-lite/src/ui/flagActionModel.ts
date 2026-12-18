export interface FlagActionState {
  canPractice: boolean;
  admission: { canOpen: boolean; blockers: string[] } | null;
  practiceBusy: boolean;
  firstPublicTee: boolean;
  watchAvailable: boolean;
  publicOpen: boolean;
  selectedOnRoute: boolean;
  threeHolePreview: boolean;
  validHoles: number;
  layoutClosed: boolean;
}

export interface FlagAction {
  kind: "practice" | "watch" | "repair" | "routing";
  target: 3 | 9;
}

/** Presentation only: admission, routing and public permissions remain authoritative. */
export function selectFlagAction(state: FlagActionState): FlagAction | null {
  if (state.practiceBusy) return null;
  const target = state.threeHolePreview ? 3 : 9;
  if (state.firstPublicTee && state.watchAvailable && state.publicOpen && state.selectedOnRoute) {
    return { kind: "watch", target };
  }
  // An opened public route cannot also offer the local practice exception,
  // including the render before the live hook refreshes canPractice.
  if (state.publicOpen) return null;
  if (state.canPractice && state.admission && !state.admission.canOpen) {
    return { kind: "repair", target };
  }
  if (state.layoutClosed && state.validHoles >= target) return { kind: "routing", target };
  if (state.canPractice && state.admission?.canOpen) return { kind: "practice", target };
  return null;
}
