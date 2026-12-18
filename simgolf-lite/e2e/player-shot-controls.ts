import { expect, type Page } from "@playwright/test";

export async function showShotOptions(page: Page, open = true, touch = false) {
  const more = page.getByTestId("player-shot-more-shots");
  if (await more.evaluate(node => (node as HTMLDetailsElement).open) !== open) {
    const summary = more.locator("summary").first();
    if (touch) await summary.tap();
    else await summary.click();
  }
}

export async function selectIllustratedShot(page: Page, style: string, touch = false) {
  const shot = page.getByTestId(`player-shot-style-${style}`);
  if (!await shot.isVisible()) await showShotOptions(page, true, touch);
  if (touch) await shot.tap();
  else await shot.click();
  await expect(shot).toHaveAttribute("aria-pressed", "true");
}

export async function manualPower(page: Page, touch = false) {
  const input = page.getByTestId("player-shot-power");
  if (!await input.isVisible()) {
    const toggle = page.getByTestId("player-shot-power-toggle");
    if (touch) await toggle.tap();
    else await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
  }
  return input;
}
