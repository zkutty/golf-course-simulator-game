import { describe, expect, it } from "vitest";
import { advanceNeeds, relieveNeeds } from "./golferNeeds";
import { refreshmentDemand } from "./refreshmentDemand";

const thirsty = { hunger: 25, thirst: 76 };
const population = Array.from({ length: 1000 }, (_, seed) => seed);
const orders = (thirst: number, price: number, spend = .4, minutesSinceDrink?: number) => population.filter(seed => {
  const order = refreshmentDemand({ hunger: 25, thirst }, spend, { seed, minutesSinceDrink });
  return order.wants && order.budget >= price;
});

describe("personal refreshment demand", () => {
  it("reconstructs the same choice across repeated checks and reloads", () => {
    const context = { seed: 1234, minutesSinceDrink: 44 };
    const decision = refreshmentDemand(thirsty, .4, context);
    for (let i = 0; i < 50; i++) expect(refreshmentDemand(structuredClone(thirsty), .4, { ...context })).toEqual(decision);
    expect(refreshmentDemand(thirsty, .4, { ...context, seed: 1235 })).not.toEqual(decision);
  });

  it("keeps ordinary prices attainable while reducing premium purchases", () => {
    const cheap = orders(60, 3), regular = orders(60, 8), premium = orders(60, 12);
    expect(cheap.length).toBeGreaterThan(600);
    expect(regular.length).toBeGreaterThan(0);
    expect(regular.length).toBeLessThan(cheap.length);
    expect(premium.length).toBeGreaterThan(100);
    expect(premium.length).toBeLessThan(regular.length);
    expect(orders(100, 40, 1)).toEqual([]);
    expect(orders(76, 3, 0).length).toBe(1000);
  });

  it("uses personal appetite instead of guaranteeing every inexpensive offer", () => {
    expect(orders(48, 3).length).toBeGreaterThan(0);
    expect(orders(48, 3).length).toBeLessThan(500);
    expect(orders(10, 1, 1)).toEqual([]);
    expect(orders(60, 8, .8).length).toBeGreaterThan(orders(60, 8, .2).length);
  });

  it("lets heat and elapsed play increase demand with the same personal identities", () => {
    const start = { hunger: 20, thirst: 30 };
    const cool = advanceNeeds(start, 30, 55), hot = advanceNeeds(start, 30, 96);
    const buy = (needs: typeof start) => population.filter(seed => {
      const choice = refreshmentDemand(needs, .4, { seed });
      return choice.wants && choice.budget >= 8;
    }).length;
    expect(buy(hot)).toBeGreaterThan(buy(cool));
    expect(buy(advanceNeeds(cool, 30, 55))).toBeGreaterThan(buy(cool));
  });

  it("lets a drink last, with later genuine thirst permitting another purchase", () => {
    expect(orders(100, 3, .4, 27)).toEqual([]);
    expect(orders(100, 3, .4, 90).length).toBe(1000);
    const relieved = relieveNeeds(thirsty, "refreshment");
    for (const seed of population) expect(refreshmentDemand(relieved, .4, { seed, minutesSinceDrink: 45 }).wants).toBe(false);
    expect(orders(54, 3, .4, 60).length).toBeLessThan(orders(54, 3).length);
  });
});
