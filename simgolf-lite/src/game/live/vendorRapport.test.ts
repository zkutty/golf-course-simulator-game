import { expect, it } from "vitest";
import { refreshmentNote, vendorExchange } from "../../ui/courseEncounterNotes";
import { translateCurrent as t } from "../../i18n/core";
import { validRefreshment, type Refreshment } from "./courseEncounters";
import type { LiveState, Golfer } from "./types";
import { applyVendorRapport, vendorStyle } from "./vendorRapport";

function meet(person: number, vendor: string, archetype: Golfer["archetype"] = "casual", wallet = 20, served = true) {
  const vendorId = "main/" + vendor;
  const g = { id: person, personId: "member-" + person, courseId: "main", name: "Rae",
    personality: { spendPropensity: .5 }, archetype, wallet, spent: 8, strokes: 2 } as Golfer;
  const state = { vendors: [{ id: vendorId, courseId: "main", guestId: g.id }], concessionCollected: 8 } as LiveState;
  const receipt: Refreshment = { id: "order-" + person, courseId: "main", holeId: "first", hole: 1, minute: 25,
    vendorId, vendorName: "Kit", guestId: person, guest: g.name, result: served ? "served" : "cost",
    amount: served ? 8 : 0, item: "refreshment" };
  applyVendorRapport(state, g, receipt);
  return { g, state, receipt };
}

it("gives compatible adults occasional comic flourishes and larger staff tips, independently of the till", () => {
  const guests = Array.from({ length: 200 }, (_, i) => meet(i, "legacy-staff-2"));
  const smitten = guests.filter(v => v.receipt.reaction);
  expect(smitten.length).toBeGreaterThan(10);
  expect(smitten.length).toBeLessThan(80);
  const total = (orders: typeof guests) => orders.reduce((sum, o) => sum + (o.receipt.tip ?? 0), 0);
  expect(total(smitten) / smitten.length).toBeGreaterThan(total(guests) / guests.length);
  for (const { state, g, receipt } of guests) {
    expect(validRefreshment(receipt)).toBe(true);
    expect(meet(g.id, "legacy-staff-2").receipt).toEqual(receipt);
    applyVendorRapport(state, g, receipt);
    expect(g.wallet).toBe(20 - (receipt.tip ?? 0));
    expect(g.spent).toBe(8 + (receipt.tip ?? 0));
    expect(state.concessionCollected).toBe(8);
    expect(g.strokes).toBe(2);
    const broke = meet(g.id, "legacy-staff-2", "casual", .5);
    expect(broke.receipt.tip).toBeUndefined();
    expect(broke.g.wallet).toBe(.5);
    const junior = meet(g.id, "legacy-staff-2", "junior");
    expect(junior.receipt.reaction).toBeUndefined();
    expect(junior.receipt.tip).toBeUndefined();
    expect(meet(g.id, "legacy-staff-2", "casual", 20, false).receipt.reaction).toBeUndefined();
  }
  const order = smitten.find(o => o.receipt.tip === 2)!.receipt;
  expect(refreshmentNote(order)).toContain("tip for Kit");
  expect(refreshmentNote(order)).toContain(vendorExchange(order.vendorId!, "Kit", order.guest, 0, "reaction", t, order).text);
});

it("keeps a veteran's identity across modes and gives customers a dry comeback without charging a refusal", () => {
  expect(vendorStyle("main/helper-3")).toBe("oldTimer");
  expect(vendorStyle("helper-3")).toBe("oldTimer");
  const guests = Array.from({ length: 64 }, (_, i) => meet(i, "helper-3", "senior", 12, false));
  const scene = guests.find(o => o.receipt.reaction === "doubleTake")!;
  expect(guests.some(o => !o.receipt.reaction)).toBe(true);
  expect(guests.some(o => o.receipt.reaction === "chuckle")).toBe(true);
  const say = (phase: "offer" | "reply") => vendorExchange("main/helper-3", "Kit", "Rae", 0, phase, t, scene.receipt);
  expect(say("offer").name).toBe("Kit");
  expect(say("reply")).toEqual({ name: "Rae", text: t("golfer.vendor.dryCost") });
  expect(guests.every(o => o.g.wallet === 12 && !o.receipt.tip && validRefreshment(o.receipt))).toBe(true);
  expect(validRefreshment({ ...scene.receipt, tip: 1 })).toBe(false);
  expect(validRefreshment({ ...scene.receipt, reaction: "salute" })).toBe(false);
  expect(refreshmentNote(scene.receipt)).toContain("Offered by Kit");
  expect(refreshmentNote(scene.receipt)).toContain(say("reply").text);
  expect(refreshmentNote({ ...scene.receipt, vendorId: undefined })).not.toContain(say("reply").text);
});

it("keeps occasional thirst jokes with the same adult handoff across bubbles, memories and reloads", () => {
  const variants = new Set<string>();
  const flirt = ["thirstSmile", "thirstAgain", "thirstNumber", "thirstIce"] as const;
  const jokes = new Set(flirt.map(key => t(`golfer.vendor.${key}`)));
  for (let i = 0; i < 320; i++) {
    const { receipt } = meet(i, "legacy-staff-2");
    const line = (r: Refreshment, n = 0) => vendorExchange(r.vendorId!, "Kit", r.guest, n, "reaction", t, r).text;
    const text = line(receipt);
    expect(line(structuredClone(receipt), 51)).toBe(text);
    if (receipt.reaction) {
      variants.add(text);
      expect(refreshmentNote(receipt)).toContain(text);
    } else expect(jokes.has(text)).toBe(false);
    expect(jokes.has(line(meet(i, "legacy-staff-2", "junior").receipt))).toBe(false);
    expect(jokes.has(line(meet(i, "helper-3").receipt))).toBe(false);
    expect(jokes.has(line({ ...receipt, result: "cost" }))).toBe(false);
  }
  expect([...jokes].every(joke => variants.has(joke))).toBe(true);
  expect(variants.size).toBe(6);
});
