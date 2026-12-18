import type { OpeningPlaybackFrame } from "../../game/onboarding/openingDemo";
import type { NeighborGroup } from "../../game/playerPro/practiceNeighbors";
import type { Point } from "../../game/models/types";
import type { Translator } from "../../i18n/context";
import { openingGolferKit } from "../openingGolferKit";
import type { PracticeGolferDetail } from "./PracticeGolferInspector";
import { practiceLife } from "./practiceLife";
import { lieLabel } from "./lieLabel";

export interface PracticeTarget {
  id: string;
  foot: Point;
  ball?: Point;
  serviceContext?: Point[];
  head: Point;
  base: Point;
}

export interface PracticeGallery {
  roundId: string | null;
  panel?: { right: number; bottom: number };
  targets: PracticeTarget[];
  selected: string | null;
  publish: (people: PracticeGolferDetail[]) => void;
}

export function pickPracticeGolfer(targets: PracticeTarget[], point: Point) {
  let nearest: string | undefined;
  let distance = Infinity;
  for (const { id, head, base } of targets) {
    // Test the rendered body segment, including a sensible minimum touch
    // radius at wide zoom. Overlapping targets go to the closest golfer.
    const dx = base.x - head.x, dy = base.y - head.y;
    const length = dx * dx + dy * dy;
    const t = Math.min(1, Math.max(0, ((point.x - head.x) * dx + (point.y - head.y) * dy) / (length || 1)));
    const d = Math.hypot(point.x - head.x - t * dx, point.y - head.y - t * dy);
    if (d <= Math.max(10, Math.sqrt(length) * .23) && d < distance) {
      nearest = id;
      distance = d;
    }
  }
  return nearest;
}

const hex = (n: number) => "#" + n.toString(16).padStart(6, "0");

/** Only settled shots are public. The live club is visible at address, but
 * the lie, penalty, score and log stay on the last observed result. */
export function practiceDetails(group: NeighborGroup, marker: OpeningPlaybackFrame, t: Translator, life = practiceLife(group, marker, t)): PracticeGolferDetail[] {
  const { roster, course, plan, cursor } = group;
  const walkingToTee = cursor.transferProgress !== undefined;
  const hole = group.index + 1;
  const visible = plan.shots.slice(0, cursor.turn + Number(marker.progress === 1 && !marker.complete));
  return roster.map((person, i) => {
    const { id, name, skill, archetype, status, regular } = person;
    const kit = openingGolferKit(String(i), group.slot === 1);
    const completed = (cursor.card ?? []).flatMap(row => {
      const strokes = row.strokes[i];
      return row.index === group.index || strokes == null ? [] : [{ hole: row.index + 1, strokes, par: row.par }];
    });
    const played = visible.filter(entry => entry.golferId === id);
    const last = played.at(-1)?.shot;
    const finished = last?.motion?.events.at(-1)?.kind === "hole_out";
    const active = !walkingToTee && !marker.complete && marker.progress < 1 && marker.golferId === id;
    const strokes = played.reduce((sum, entry) => sum + 1 + entry.shot.penaltyStrokes, 0);
    const favorite = regular?.favoriteHoleId && course.holes.findIndex(row => row.id === regular.favoriteHoleId);
    function log(entries: typeof played, number: number) {
      let count = 0;
      return entries.map(({ shot }) => {
        const ordinal = count + 1;
        count += 1 + shot.penaltyStrokes;
        const result = shot.penaltyStrokes ? t("playerPro.shot.ruling.legacyPenalty", { strokes: shot.penaltyStrokes })
          : lieLabel(shot.lieAfter, t);
        return { hole: number, shot: ordinal, text: shot.club + " · " + result };
      });
    }
    const prior = group.previous;
    const events = [...(prior ? log(prior.shots.filter(s => s.golferId === id), prior.index + 1) : []),
      ...log(played, hole)].slice(-3);
    return {
      trip: life.members[i]!.trip, hint: life.members[i]!.hint, needs: life.members[i]!.needs, memories: life.members[i]!.memories,
      activity: life.speech && life.speech.name + " · " + life.speech.text,
      id, name, status, archetype, skill, hole, par: group.par, partner: roster[1 - i]!.name,
      color: hex(kit.shirt), skin: hex(kit.skin), cap: hex(kit.cap),
      completed, events, strokes, shot: finished ? strokes : strokes + 1, finished, walkingToTee, pickedUp: marker.complete && !finished,
      club: active ? marker.shot.club : undefined,
      lie: walkingToTee ? undefined : lieLabel(last?.lieAfter ?? "tee", t),
      favoriteHole: typeof favorite === "number" && favorite >= 0 ? favorite + 1 : undefined,
      visits: regular?.visits, best: regular?.rounds && regular.bestToPar !== 99 && Number.isFinite(regular.bestToPar) ? regular.bestToPar : undefined,
      mood: regular?.history.at(-1)?.mood,
      // A reaction is derived from the entire hole, including the score.
      // Do not reveal it to a spectator before this guest has holed out.
      thought: finished ? plan.evidence.group[i]?.thought : prior?.thoughts[i] ?? regular?.recentThoughts[0],
    };
  });
}
