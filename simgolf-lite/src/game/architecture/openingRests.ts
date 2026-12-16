import type { ArchitectureShotEvidence as Shot } from "../livingClub/types";

// Relief can move the playable ball. Never call a drop the original lie.
export function openingLie(shot: Shot) {
  const stop = shot.physicalRest;
  return stop && stop.x === shot.rest.x && stop.y === shot.rest.y ? shot.lieAfter : undefined;
}

export function openingRests(evidence: readonly Shot[], current: string) {
  const cohorts = new Map<string, Map<string, Shot>>();
  for (const shot of evidence) {
    if (shot.shotNumber !== 1) continue;
    const key = JSON.stringify([shot.courseId, shot.holeId, shot.teeSet, shot.pinRotation, shot.geometryVersion]);
    const samples = cohorts.get(key) ?? new Map<string, Shot>();
    samples.set(JSON.stringify([shot.source, shot.roundId, shot.golferId]), shot);
    cohorts.set(key, samples);
  }
  return Array.from(cohorts, ([key, samples]) => {
    const shots = [...samples.values()];
    const lies = shots.map(openingLie).filter(Boolean);
    const aims = shots.flatMap(s => s.aim ? [Math.round(s.aim.x) + "," + Math.round(s.aim.y)] : []);
    const latest = shots[shots.length - 1];
    const example = shots.slice().reverse().find(s => s.holeThought && openingLie(s)) ?? latest;
    return { key, example, current: latest.geometryVersion === current,
      total: shots.length, known: lies.length, sand: lies.filter(lie => lie === "sand").length,
      aims: new Set(aims).size, aimed: aims.length };
  }).reverse().sort((a, b) => Number(b.current) - Number(a.current));
}
