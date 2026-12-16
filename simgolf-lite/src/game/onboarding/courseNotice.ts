export function courseNotice({
  blocked, inspecting, milestone, achievement, teeOffer, placingMarker, advisor,
}: {
  blocked: boolean;
  inspecting: boolean;
  milestone: 3 | 6 | 9 | undefined;
  achievement: boolean;
  teeOffer: boolean;
  placingMarker: boolean;
  advisor: "warning" | "ordinary" | null;
}): "milestone" | "achievement" | "tee" | "advisor" | null {
  if (blocked) return null;
  if (advisor === "warning") return "advisor";
  if (inspecting) return null;
  if (milestone) return "milestone";
  if (achievement) return "achievement";
  if (placingMarker) return null;
  if (teeOffer) return "tee";
  return advisor ? "advisor" : null;
}

export function pendingCourseMilestone(
  receipts: readonly (3 | 6 | 9)[],
  frontNinePending: boolean,
  frontNineAcknowledged: boolean,
): 3 | 6 | 9 | undefined {
  if (!frontNineAcknowledged && (frontNinePending || receipts.includes(9))) return 9;
  return receipts.find((holes) => holes !== 9);
}
