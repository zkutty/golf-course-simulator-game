import type { Page } from "@playwright/test";

export async function dismissReachableAchievementToast(page: Page): Promise<void> {
  // A notice can expire while Playwright waits for a pointer action. Verify
  // the hit target and invoke its normal dismissal in the same browser turn.
  await page.getByTestId("achievement-toast").first().evaluateAll(([toast]) => {
    if (!(toast instanceof HTMLElement) || !toast.checkVisibility({ checkVisibilityCSS: true })) return;
    const { left, top, width, height } = toast.getBoundingClientRect();
    if (toast.contains(document.elementFromPoint(left + width / 2, top + height / 2))) toast.click();
  });
}
