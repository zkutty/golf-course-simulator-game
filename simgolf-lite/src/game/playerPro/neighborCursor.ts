import { MAX_ESTATE_HOLES } from "../models/courseLayouts";
import type { NeighborCursor } from "../models/playerProTypes";

export const GAP = 5200;
export const INVITATION_MS = 4000;
export const MAX_VISITS = 100000;

const fraction = (v: number) => Number.isFinite(v) && v >= 0 && v <= 1;
const validClock = (v: number) => Number.isFinite(v) && v >= 0 && v < Number.MAX_SAFE_INTEGER;
const stops = new Set(["snack", "refreshment", "beer", "expensive", "thirsty", "hungry", "limit"]);
const point = (p: {x: number; y: number}) => !!p && Number.isFinite(p.x) && Number.isFinite(p.y);
const validId = (id: string) => typeof id === "string" && id.length > 0 && id.length <= 512;

export function validNeighbor(cursor: NeighborCursor) {
  if (!cursor || !validId(cursor.holeId)
    || !Number.isSafeInteger(cursor.visit) || cursor.visit < 1 || cursor.visit > MAX_VISITS
    || !Number.isSafeInteger(cursor.turn) || cursor.turn < 0 || cursor.turn > 256
    || !fraction(cursor.phase) || !Number.isFinite(cursor.waitMs) || cursor.waitMs < 0 || cursor.waitMs > GAP) return false;
  const { slot, golferIds, card, legacy, transferProgress } = cursor;
  const { patrol, detour } = cursor;
  if (patrol !== undefined && (!patrol || slot !== 0 || !validClock(patrol.elapsed) || !Array.isArray(patrol.walkers)
    || patrol.walkers.length > 128 || !patrol.walkers.every(w => w && validId(w.id) && validClock(w.distance))
    || new Set(patrol.walkers.map(w => w.id)).size !== patrol.walkers.length)) return false;
  if (cursor.midBreakTurn !== undefined && (!Number.isInteger(cursor.midBreakTurn) || cursor.midBreakTurn < 0 || cursor.midBreakTurn > cursor.turn)) return false;
  if (cursor.drinks !== undefined && (!Array.isArray(cursor.drinks) || cursor.drinks.length > MAX_ESTATE_HOLES * 256
    || !cursor.drinks.every(r => r && validId(r.holeId) && Number.isInteger(r.leg) && r.leg >= 0 && r.leg < MAX_ESTATE_HOLES
      && Number.isInteger(r.turn) && r.turn >= 0 && r.turn < 256 && Number.isInteger(r.shot) && r.shot > 0 && r.shot <= 256
      && (r.seat === 0 || r.seat === 1) && validClock(r.minute) && (r.item === "refreshment" || r.item === "beer")
      && (r.vendorName === undefined || validId(r.vendorName)))
    || new Set(cursor.drinks.map(r => `${r.leg}:${r.turn}:${r.seat}`)).size !== cursor.drinks.length)) return false;
  const invite = cursor.invitation;
  if (invite !== undefined && (!invite || !validId(invite.vendorId) || (invite.seat !== 0 && invite.seat !== 1)
    || !["satisfied", "cost", "limit"].includes(invite.result) || detour !== undefined || slot === undefined
    || transferProgress !== undefined || !cursor.turn || cursor.phase || !card?.length || cursor.waitMs <= GAP - INVITATION_MS)) return false;
  if (detour !== undefined) {
    if (!detour || !validClock(detour.elapsed) || detour.elapsed > 60000
      || (detour.vendorId !== undefined && !validId(detour.vendorId))
      || (detour.vendorName !== undefined && !validId(detour.vendorName))
      || transferProgress !== undefined || slot === undefined
      || (detour.midHole !== undefined && detour.midHole !== true)) return false;
    if (detour.midHole ? cursor.phase !== 1 || cursor.waitMs !== 0 || cursor.midBreakTurn !== cursor.turn
      : !cursor.turn || cursor.phase || cursor.waitMs !== GAP || !card?.length) return false;
    if (detour.walks !== undefined || detour.duration !== undefined || detour.midHole) {
      if (!Array.isArray(detour.walks) || detour.walks.length < 1 || detour.walks.length > 2
        || !validClock(detour.duration!) || detour.duration! > 60000 || detour.elapsed >= detour.duration!
        || new Set(detour.walks.map(w => w.seat)).size !== detour.walks.length
        || !detour.walks.every(w => w && (w.seat === 0 || w.seat === 1)
          && (w.item === "refreshment" || w.item === "beer" || (!detour.midHole && w.item === "snack"))
          && Array.isArray(w.path) && w.path.length >= 2 && w.path.length <= 64 && w.path.every(point) && point(w.face)
          && validClock(w.start) && w.start < w.arrive && w.arrive <= w.servedAt && w.servedAt < w.back
          && w.back < w.done && w.done <= detour.duration!)) return false;
    }
  }
  // Pre-scorecard saves carry the original visitors' turn and phase only.
  if (slot === undefined) return golferIds === undefined && card === undefined && legacy === undefined && transferProgress === undefined
    && cursor.drinks === undefined && cursor.midBreakTurn === undefined;
  if ((slot !== 0 && slot !== 1) || (legacy !== undefined && legacy !== true)
    || !Array.isArray(golferIds) || golferIds.length !== 2 || !golferIds.every(validId) || golferIds[0] === golferIds[1]
    || !Array.isArray(card) || card.length > MAX_ESTATE_HOLES
    || (transferProgress !== undefined && (!fraction(transferProgress) || !card.length || cursor.turn || cursor.phase || cursor.waitMs))) return false;
  return card.every(row => row && validId(row.holeId) && Number.isInteger(row.index) && row.index >= 0 && row.index < MAX_ESTATE_HOLES
    && Number.isInteger(row.par) && row.par > 0 && row.par <= 10
    && (row.stops === undefined || (Array.isArray(row.stops) && row.stops.length === 2 && row.stops.every(s => s === null || stops.has(s))))
    && Array.isArray(row.strokes) && row.strokes.length === 2
    && row.strokes.every(s => s === null || (Number.isInteger(s) && s > 0 && s <= 256)));
}
