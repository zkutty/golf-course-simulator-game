import { practiceDetours, type PracticeVendor } from "../../game/playerPro/neighborDetours";
import { sharedRound } from "../../game/livingClub/golferMemories";
import type { OpeningPlaybackFrame, OpeningShotMarker } from "../../game/onboarding/openingDemo";
import { exchange, lifePhase, neighborNeeds, settledCount } from "../../game/playerPro/neighborLife";
import type { NeighborGroup } from "../../game/playerPro/practiceNeighbors";
import type { Translator } from "../../i18n/context";
import { golferMemoryLines, serviceTripLabel } from "../courseEncounterNotes";

export function practiceLife(group: NeighborGroup, frame: OpeningPlaybackFrame, t: Translator,
  walks = practiceDetours(group), vendors: PracticeVendor[] = []) {
  const { roster, previous, index, plan } = group;
  const phase = lifePhase(group, frame);
  const spoken: string[] = [];
  const events: string[] = [];
  const heard = new Set<string>();
  function recall(entry: OpeningShotMarker, hole: number, replying: boolean) {
    const kind = exchange(entry);
    const key = hole + "/" + kind;
    if (!kind || heard.has(key)) return;
    heard.add(key);
    const hitter = Number(entry.golferId === roster[1].id);
    const call = t(`practice.life.${kind}`);
    const answer = t(kind === "rough" ? "practice.life.spotted" : kind === "sand" || kind === "penalty"
      ? "practice.life.recover" : kind === "cup" ? "practice.life.relief" : "practice.life.thanks");
    const prefix = t("practice.people.event", { hole, shot: entry.shot.shotNumber });
    const phrase = roster[1 - hitter]!.name + " · “" + call + "”";
    events.push(prefix + " · " + phrase + (replying ? " " + roster[hitter]!.name + " · “" + answer + "”" : ""));
    if (entry === plan.shots[frame.index] && (phase === "call" || phase === "reply")) {
      spoken[replying ? hitter : 1 - hitter] = replying ? answer : call;
    }
  }
  if (previous) for (const shot of previous.shots) recall(shot, previous.index + 1, true);
  for (const shot of plan.shots.slice(0, settledCount(group, frame))) {
    recall(shot, index + 1, phase !== "call" || shot !== plan.shots[frame.index]);
  }
  if (phase === "playing" && frame.index === 0 && !frame.progress && !previous) {
    const old = sharedRound(roster[0].regular, roster[1].regular, group.service.courseId);
    if (old) spoken[0] = t("practice.life.reunion", { name: roster[1].name, hole: old.hole });
  }
  const members = roster.map((guest, i) => {
    const { needs, stops, hint } = neighborNeeds(group, i, frame);
    const last = stops.at(-1);
    const current = frame.complete && last?.hole === index + 1 ? last.kind : undefined;
    const served = current === "snack" || current === "beer" || current === "refreshment";
    const records = stops.slice().reverse().map(stop => {
      const prefix = stop.shot === null ? t("live.hole", { hole: stop.hole })
        : t("practice.people.event", { hole: stop.hole, shot: stop.shot });
      return prefix + " · " + t(`practice.life.${stop.kind}`);
    });
    const memories = [...records, ...events.slice(-3).reverse(), ...golferMemoryLines(guest.regular, roster[1 - i]!.id)];
    const walk = walks.find(w => w.id === guest.id);
    const attendant = vendors.find(v => v.id === group.excursion?.vendorId)?.name;
    const trip = walk ? serviceTripLabel({ phase: walk.phase, kind: walk.item === "snack" ? "snack" : "cart", attendant }, t)
      : walks.length ? t("golfer.trip.group", { name: roster[1 - i]!.name }) : undefined;
    return { needs, memories, current, served, hint, trip };
  });
  if (phase === "detour") {
    const visitor = walks[0];
    if (visitor) spoken[Number(visitor.id === roster[1].id)] = t(visitor.item === "snack" ? "golfer.trip.break" : "golfer.trip.order");
  }
  if (phase === "first" || phase === "second") {
    const order = members.flatMap((m, i) => m.current ? [i] : []);
    const speaker = group.excursion?.walks[Number(phase === "second")]?.seat ?? order[Number(phase === "second")];
    if (speaker !== undefined) {
      const stop = members[speaker]!.current!;
      const same = speaker === 1 && stop === members[0]!.current;
      spoken[speaker] = same ? t(members[speaker]!.served ? "practice.life.together" : "practice.life.agree")
        : t(`practice.life.${stop}`);
    }
  }
  const seat = spoken.findIndex(Boolean);
  const speech = seat < 0 ? undefined : { id: roster[seat]!.id, text: spoken[seat]!, name: roster[seat]!.name };
  return { members, speech };
}
