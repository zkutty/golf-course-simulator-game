import {describe,it,expect} from "vitest";
import {DEFAULT_WORLD} from "../models/defaults";
import type {Course,Terrain} from "../models/types";
import {createLiveState,stepLive,reconcileGolfers} from "./simulation";
import {advanceGolfer} from "./golfer";
import {restoreLiveSimulation,snapshotLiveSimulation} from "./persistence";
import {recordLivingClubRound,normalizeLivingClub} from "../livingClub/livingClub";
import {canonicalJson} from "../../utils/canonical";
import type {Golfer,LiveState} from "./types";
import type {CompletedRound} from "../retention/types";
import {frozenCompletedPin,requestedPinForHole} from "./pinSetup";
import {M47_MAX_OUTCOMES} from "./m47Types";

function course():Course {
  const width=60,height=24,tiles:Terrain[]=Array(width*height).fill("fairway");
  const holes=[5,12,19].map((y,index)=>{
    const tee={x:4,y},green={x:50,y};tiles[y*width+4]="tee";
    for(let dy=-2;dy<=2;dy++)for(let dx=-3;dx<=3;dx++)tiles[(y+dy)*width+50+dx]="green";
    return {id:`pin-hole-${index+1}`,name:`Hole ${index+1}`,tee,green,parMode:"AUTO" as const,pinPositions:{A:green,B:{x:49,y},C:{x:51,y}}};
  });
  return {name:"Daily pin reconciliation proof",width,height,tiles,elevations:Array(width*height).fill(0),holes,buildings:[],obstacles:[],yardsPerTile:10,condition:.8,baseGreenFee:65,activePinRotation:"A"};
}
function spawned(tournament = false) {
  const initial=course(),live=createLiveState(initial,{...DEFAULT_WORLD,runSeed:1142},0);
  // Apply event rules before planning. Public rounds can already contain
  // conceded putts by the time a golfer reaches the first tee.
  live.arrivals=[{atMinute:0,archetype:"casual", tournament: tournament
    ? {eventId:"frozen-event",entrantId:"frozen-entrant",name:"Pat",skill:.5} : undefined}];
  live.nextArrivalIdx=0;live.nextTeeFreeAt=0;
  stepLive(live,initial,1);const golfer=live.golfers[0];expect(golfer).toBeDefined();
  return {initial,live,golfer};
}
function advanceToScored(golfer:Golfer,count:number,condition:number) {
  let guard=0;while(golfer.scoredHoles<count&&!golfer.finished&&guard++<10000)advanceGolfer(golfer,2,condition);
  expect(golfer.scoredHoles).toBe(count);expect(golfer.finished).toBe(false);
}
function scoredBytes(golfer:Golfer) {
  const plans=golfer.holePlans?.slice(0,golfer.scoredHoles)??[],ids=new Set(plans.map(plan=>plan.holeId));
  return canonicalJson({par:golfer.holePar.slice(0,golfer.scoredHoles),strokes:golfer.holeStrokes.slice(0,golfer.scoredHoles),scoreToPar:golfer.scoreToPar,
    plans,reactions:golfer.holeReactions?.slice(0,golfer.scoredHoles),outcomes:golfer.shotOutcomes?.filter(outcome=>ids.has(outcome.holeId))});
}
function snapshot(live:LiveState) {return snapshotLiveSimulation({state:live,pendingCash:0,speed:"paused",selectedGolferId:null});}
describe("ZK1142 midday daily-pin reconciliation",()=>{
  it.each(["geometry","daily-pin"] as const)("retains modern scored motion without replay or archive growth through repeated %s replans",(reason)=>{
    for(const tournament of [false,true]){
      const {initial,live,golfer}=spawned(tournament);
      expect(golfer.tournamentId).toBe(tournament ? "frozen-event" : undefined);
      advanceToScored(golfer,1,initial.condition);
      // Enter an actual partial flight on the unscored hole before restarting.
      let guard=0;while(!(golfer.segments[golfer.segIndex]?.motion&&golfer.segElapsed>0)&&guard++<10000)advanceGolfer(golfer,.05,initial.condition);
      expect(golfer.scoredHoles).toBe(1);expect(golfer.segElapsed).toBeGreaterThan(0);
      const history=scoredBytes(golfer),strokes=golfer.strokes,score=golfer.scoreToPar;
      const completedIds=new Set(golfer.holePlans!.slice(0,1).map(plan=>plan.holeId));
      const historical=golfer.shotOutcomes!.filter(outcome=>completedIds.has(outcome.holeId)&&outcome.sharedOutcome?.motion);
      const retainedIds = historical.flatMap(shot => [shot.id, ...(shot.greenPutting?.strokes ?? []).map(putt => putt.identity.shotId)]);
      expect(historical.length).toBeGreaterThan(0);
      for(let repeat=0;repeat<6;repeat++){
        const edited={...initial,activePinRotation:(repeat%2?"C":"B") as "B"|"C"};
        reconcileGolfers(live,edited,reason);
        expect(scoredBytes(golfer)).toBe(history);expect(golfer.strokes).toBe(strokes);expect(golfer.scoreToPar).toBe(score);
        expect(golfer.segIndex).toBe(retainedIds.length);expect(golfer.segElapsed).toBe(0);expect(golfer.lastMotionSegmentIndex).toBeUndefined();
        expect(golfer.segments.slice(0,golfer.segIndex).map(segment=>segment.shotId)).toEqual(retainedIds);
        expect(golfer.shotOutcomes!.length).toBeLessThanOrEqual(M47_MAX_OUTCOMES);
        for(const owner of golfer.shotOutcomes!.filter(outcome=>outcome.sharedOutcome?.motion)){
          const associations=golfer.segments.filter(segment=>segment.shotId===owner.id);
          expect(associations).toHaveLength(1);expect(associations[0].motion).toEqual(owner.sharedOutcome!.motion);
        }
        const immediate=restoreLiveSimulation(JSON.parse(JSON.stringify(snapshot(live))));expect(immediate).not.toBeNull();
        const restoredGolfer=immediate!.state.golfers[0];
        advanceGolfer(restoredGolfer,.01,initial.condition);
        advanceGolfer(golfer,.01,initial.condition);
        expect(restoredGolfer.segIndex).toBe(golfer.segIndex);expect(restoredGolfer.segElapsed).toBe(golfer.segElapsed);
        expect(restoredGolfer.pos).toEqual(golfer.pos);expect(restoredGolfer.ball).toEqual(golfer.ball);
        expect(scoredBytes(restoredGolfer)).toBe(history);
        expect(golfer.segIndex).toBeGreaterThanOrEqual(retainedIds.length);expect(golfer.scoredHoles).toBe(1);expect(scoredBytes(golfer)).toBe(history);
        expect(restoreLiveSimulation(JSON.parse(JSON.stringify(snapshot(live))))).not.toBeNull();
      }
      let finishGuard=0;while(!golfer.finished&&finishGuard++<10000)advanceGolfer(golfer,2,initial.condition);
      expect(golfer.finished).toBe(true);expect(golfer.scoredHoles).toBe(3);
      expect(golfer.strokes).toBe(golfer.holeStrokes.reduce((sum,value)=>sum+value,0));
      expect(golfer.scoreToPar).toBe(golfer.strokes-golfer.holePar.reduce((sum,value)=>sum+value,0));
      expect(restoreLiveSimulation(JSON.parse(JSON.stringify(snapshot(live))))).not.toBeNull();
    }
  });
  it("preserves exact scored evidence through A→B→save/reload→C and records mixed setup truthfully",()=>{
    const {initial,live,golfer}=spawned();expect(golfer.pinRotation).toBe("A");
    advanceToScored(golfer,1,initial.condition);const first=scoredBytes(golfer);
    const next={...initial,activePinRotation:"B" as const};reconcileGolfers(live,next,"daily-pin");
    expect(scoredBytes(golfer)).toBe(first);expect(golfer.pinRotation).toBe("B");
    expect(golfer.pinRotationsByHole).toEqual({"pin-hole-1":"A","pin-hole-2":"B","pin-hole-3":"B"});
    const restored=restoreLiveSimulation(JSON.parse(JSON.stringify(snapshot(live))))!;expect(restored).not.toBeNull();
    const active=restored.state.golfers[0];expect(scoredBytes(active)).toBe(first);expect(active.pinRotation).toBe("B");expect(active.pinRotationsByHole).toEqual(golfer.pinRotationsByHole);
    advanceToScored(active,2,initial.condition);const second=scoredBytes(active);
    const final={...next,activePinRotation:"C" as const};reconcileGolfers(restored.state,final,"daily-pin");
    expect(scoredBytes(active)).toBe(second);expect(active.pinRotationsByHole).toEqual({"pin-hole-1":"A","pin-hole-2":"B","pin-hole-3":"C"});expect(active.pinRotation).toBe("C");
    const completed:CompletedRound[]=[];let guard=0;while(!active.finished&&guard++<10000)completed.push(...stepLive(restored.state,final,2).completedRounds);
    expect(completed).toHaveLength(1);expect(completed[0].pinRotation).toBeUndefined();expect(completed[0].pinRotationsByHole).toEqual(active.pinRotationsByHole);
    expect(canonicalJson(completed[0].shotOutcomes?.filter(outcome=>outcome.holeId==="pin-hole-1"))).toBe(canonicalJson(golfer.shotOutcomes?.filter(outcome=>outcome.holeId==="pin-hole-1")));
    const world={...DEFAULT_WORLD,runSeed:1142};const worldBytes=canonicalJson(world);
    const recorded=recordLivingClubRound(world,final,completed[0],0);expect(canonicalJson(world)).toBe(worldBytes);
    const evidence=normalizeLivingClub(recorded.livingClub).architecture.evidence;expect(evidence.length).toBeGreaterThan(0);
    for(const shot of evidence)expect(shot.pinRotation).toBe(active.pinRotationsByHole![shot.holeId]);
    const finishedBytes=canonicalJson(active),historyBytes=canonicalJson(completed),recordedBytes=canonicalJson(recorded);
    reconcileGolfers(restored.state,{...final,activePinRotation:"A"},"daily-pin");
    expect(canonicalJson(active)).toBe(finishedBytes);expect(canonicalJson(completed)).toBe(historyBytes);expect(canonicalJson(recorded)).toBe(recordedBytes);
  });
  it("keeps geometry-only behavior and frozen tournament/entrant setups",()=>{
    for(const lock of [undefined,"tournamentId","tournamentEntrantId"] as const){
      const {initial,live,golfer}=spawned();advanceToScored(golfer,1,initial.condition);const before=scoredBytes(golfer),map=canonicalJson(golfer.pinRotationsByHole);
      if(lock)golfer[lock]="locked";
      reconcileGolfers(live,{...initial,activePinRotation:"B"},lock?"daily-pin":"geometry");
      expect(golfer.pinRotation).toBe("A");expect(canonicalJson(golfer.pinRotationsByHole)).toBe(map);expect(scoredBytes(golfer)).toBe(before);
    }
  });
  it("uses the actual tournament arrival override as a frozen requested setup",()=>{
    const initial=course(),live=createLiveState(initial,{...DEFAULT_WORLD,runSeed:1142},0);
    live.arrivals=[{atMinute:0,archetype:"casual",tournament:{eventId:"pin-event",entrantId:"pin-entrant",name:"Frozen entrant",skill:.7,teeSet:"member",pinRotation:"C"}}];live.nextArrivalIdx=0;live.nextTeeFreeAt=0;
    stepLive(live,initial,1);const golfer=live.golfers[0];expect(golfer.pinRotation).toBe("C");expect(golfer.pinRotationsByHole).toEqual({"pin-hole-1":"C","pin-hole-2":"C","pin-hole-3":"C"});
    advanceToScored(golfer,1,initial.condition);const before=scoredBytes(golfer),map=canonicalJson(golfer.pinRotationsByHole);
    reconcileGolfers(live,{...initial,activePinRotation:"B"},"daily-pin");
    expect(golfer.pinRotation).toBe("C");expect(canonicalJson(golfer.pinRotationsByHole)).toBe(map);expect(scoredBytes(golfer)).toBe(before);
    const restored=restoreLiveSimulation(JSON.parse(JSON.stringify(snapshot(live))))!;expect(restored.state.golfers[0].pinRotation).toBe("C");expect(restored.state.golfers[0].pinRotationsByHole).toEqual(golfer.pinRotationsByHole);
  });
  it("initializes absent legacy maps only on the first daily switch",()=>{
    const {initial,live,golfer}=spawned();delete golfer.pinRotationsByHole;
    const legacy=restoreLiveSimulation(JSON.parse(JSON.stringify(snapshot(live))))!;expect(legacy).not.toBeNull();expect(legacy.state.golfers[0].pinRotationsByHole).toBeUndefined();
    reconcileGolfers(legacy.state,initial);expect(legacy.state.golfers[0].pinRotationsByHole).toBeUndefined();
    advanceToScored(legacy.state.golfers[0],1,initial.condition);const before=scoredBytes(legacy.state.golfers[0]);
    reconcileGolfers(legacy.state,{...initial,activePinRotation:"B"},"daily-pin");
    expect(scoredBytes(legacy.state.golfers[0])).toBe(before);expect(legacy.state.golfers[0].pinRotationsByHole).toEqual({"pin-hole-1":"A","pin-hole-2":"B","pin-hole-3":"B"});
  });
  it("rejects a sparse mixed setup rather than relabeling old A shots as a uniform round",()=>{
    const {initial,live,golfer}=spawned();advanceToScored(golfer,1,initial.condition);
    reconcileGolfers(live,{...initial,activePinRotation:"B"},"daily-pin");
    const input=JSON.parse(JSON.stringify(snapshot(live)));input.state.golfers[0].pinRotationsByHole={"pin-hole-1":"A"};
    expect(restoreLiveSimulation(input)).toBeNull();
  });
  it("rejects malformed, extra and prototype keys without changing the original state",()=>{
    const {live}=spawned();const source=snapshot(live),before=canonicalJson(source);
    for(const map of [null,{"pin-hole-1":"A"},{"pin-hole-1":"D"},{"unbooked":"B"},["A"],JSON.parse('{"__proto__":"B"}'),{"constructor":"B"},{"prototype":"C"}]){
      const input=structuredClone(source);input.state.golfers[0].pinRotationsByHole=map as Record<string,"A"|"B"|"C">;
      expect(restoreLiveSimulation(input)).toBeNull();expect(canonicalJson(source)).toBe(before);
    }
    expect(requestedPinForHole(Object.create({"pin-hole-1":"B"}) as Record<string,"B">,"pin-hole-1")).toBeUndefined();
    expect(frozenCompletedPin({"pin-hole-1":"A","pin-hole-2":"A"},"A")).toBe("A");expect(frozenCompletedPin({"pin-hole-1":"A","pin-hole-2":"B"},"B")).toBeUndefined();
  });
});

describe("individual strokes in the live itinerary", () => {
  it("rejects missing, reordered, relabelled or transplanted putts without throwing", () => {
    const { live } = spawned();
    const saved = snapshot(live);
    expect(restoreLiveSimulation(JSON.parse(JSON.stringify(saved)))).not.toBeNull();
    for (const fault of ["rest", "owner", "seed", "order", "orphan", "terrain"]) {
      const copy = JSON.parse(JSON.stringify(saved));
      const g: Golfer = copy.state.golfers[0];
      const shot = g.shotOutcomes!.find(s => s.greenPutting?.strokes)!;
      const strokes = shot.greenPutting!.strokes!;
      const index = g.segments.findIndex(s => s.shotId === strokes[0].identity.shotId);
      const flight = g.segments[index]!;
      if (fault === "rest") Reflect.deleteProperty(shot, "rest");
      if (fault === "owner") delete shot.greenPutting;
      if (fault === "order") g.segments.unshift(...g.segments.splice(index, 1));
      if (fault === "terrain") flight.motionContactTerrain = "water";
      if (fault === "orphan") {
        const extra = structuredClone(flight);
        extra.shotId = extra.motion!.identity.shotId = "orphan-putt-1";
        g.segments.push(extra);
      }
      if (fault === "seed") {
        shot.greenPutting!.seed++;
        for (const stroke of strokes) {
          stroke.identity.seed++;
          g.segments.find(s => s.shotId === stroke.identity.shotId)!.motion!.identity.seed = stroke.identity.seed;
        }
      }
      expect(restoreLiveSimulation(copy), fault).toBeNull();
    }
  });

  it("takes turns at the tee, walks concurrently and restores without replaying strokes", () => {
    const initial = course(), live = createLiveState(initial, { ...DEFAULT_WORLD, runSeed: 1142 }, 0);
    live.arrivals = [{ atMinute: 0, archetype: "casual", groupId: "pair" },
      { atMinute: 0, archetype: "lowHandicap", groupId: "pair" }];
    live.nextArrivalIdx = live.nextTeeFreeAt = 0;
    stepLive(live, initial, 1);
    expect(live.golfers).toHaveLength(2);
    const starts = live.golfers.map(g => {
      let t = 0;
      return g.segments.map(s => {
        const start = t;
        t += s.dur;
        return { ...s, start, end: t };
      });
    });
    const turns = starts.flat().filter(s => s.motion && s.holeIndex === 0).sort((a,b) => a.start - b.start);
    expect(turns.slice(0, 2).map(s => s.motion!.identity.shotNumber)).toEqual([1, 1]);
    for (const [i, s] of turns.entries()) if (i) expect(s.start).toBeGreaterThanOrEqual(turns[i-1].end - 1e-6);
    const departures = starts.map(list => list[list.findIndex(s => s.motion) + 1])
      .map((s, i) => s.kind === "walk" ? s : starts[i][starts[i].indexOf(s) + 1]);
    expect(departures.map(s => s.kind)).toEqual(["walk", "walk"]);
    expect(departures[0].start).toBeCloseTo(departures[1].start, 7);
    expect(restoreLiveSimulation(JSON.parse(JSON.stringify(snapshot(live))))).not.toBeNull();
  });

  it("keeps group turns and receipts in order when one golfer stops for refreshments", () => {
    const initial = course();
    initial.holes.forEach((hole, index) => { hole.id = `hole-${index + 1}`; });
    const step = 0.025;
    const playPair = (refreshments: boolean) => {
      const world = { ...DEFAULT_WORLD, runSeed: 495782 };
      const live = createLiveState(initial, world, 0);
      live.arrivals = [{ atMinute: 0, archetype: "casual", groupId: "pair" },
        { atMinute: 0, archetype: "lowHandicap", groupId: "pair" }];
      live.nextArrivalIdx = 0;
      live.nextTeeFreeAt = 0;
      stepLive(live, initial, step);
      const group = [...live.golfers];
      expect(group).toHaveLength(2);
      // Select a willing buyer for this turn-order/receipt test without
      // rebuilding its original shot fixture or broadening personal demand.
      live.seed = 1240;
      group[1].needs = { hunger: 5, thirst: 95 };
      const courseId = group[0].courseId!;
      const operations = live.operationsByCourse![courseId];
      operations.beverage = { menu: "refreshments", passes: 3, alcoholLimit: 1, price: 9 };
      live.beverageCoverageByCourse![courseId] = Number(refreshments);
      group[0].wallet = 0;
      group[1].wallet = operations.beverage.price;
      const overlaps: { hole: number; shots: number[] }[] = [];
      const teeTimes = new Map<string, number>();
      let serviceMinutes = 0;
      while (!group.every(golfer => golfer.finished) && live.dayMinute < 240) {
        stepLive(live, initial, step);
        const stop = group[1].detour;
        if (stop?.kind === "cart" && !serviceMinutes) serviceMinutes = stop.walk * 2 + stop.pause;
        const flights = group.flatMap(golfer => {
          const segment = golfer.segments[golfer.segIndex];
          if (golfer.finished || !segment?.motion) return [];
          const shot = segment.motion.identity.shotNumber;
          if (shot === 1) {
            const key = `${golfer.id}/${segment.holeIndex}`;
            if (!teeTimes.has(key)) teeTimes.set(key, live.dayMinute - golfer.segElapsed);
          }
          return [{ hole: segment.holeIndex, shot }];
        });
        if (flights.length === 2 && flights[0].hole === flights[1].hole &&
          !overlaps.some(overlap => overlap.hole === flights[0].hole)) {
          overlaps.push({ hole: flights[0].hole, shots: flights.map(flight => flight.shot) });
        }
      }
      expect(group.every(golfer => golfer.finished)).toBe(true);
      return {
        overlaps,
        serviceMinutes,
        teeTimes,
        transactions: live.concessionTransactions,
        scores: group.map(golfer => ({ strokes: golfer.strokes, receipts: golfer.shotOutcomes })),
      };
    };

    const ordinary = playPair(false);
    const serviced = playPair(true);
    expect(ordinary.overlaps).toEqual([]);
    expect(serviced.overlaps).toEqual([]);
    expect(ordinary.transactions).toEqual([]);
    expect(serviced.transactions).toMatchObject([{ golferId: 2, item: "Refreshment", amount: 9 }]);
    expect(serviced.transactions).toHaveLength(1);
    expect(serviced.scores).toEqual(ordinary.scores);
    expect(serviced.teeTimes.size).toBe(6);
    for (const [tee, time] of ordinary.teeTimes) {
      expect(serviced.teeTimes.get(tee)! - time).toBeCloseTo(tee.endsWith("/0") ? 0 : serviced.serviceMinutes, 1);
    }
  });
});
