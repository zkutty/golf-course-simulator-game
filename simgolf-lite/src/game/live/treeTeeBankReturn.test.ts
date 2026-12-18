import { expect, it } from "vitest";
import { normalizeCourseLayouts } from "../models/courseLayouts";
import { createTournamentStandardsCourse } from "../testing/referenceCourse";
import { liveCourseSnapshot, resolveLiveShot } from "./livePhysics";
import { createGolferCapabilities } from "./capabilities";
import { followUpIntent } from "./strategicOptions";

// Recorded departures onto tee grass and onto a bank beside another trunk.
const cases = [
  {
    hole: 10,
    personality: {
      skill: 0.8450572847900912,
      consistency: 0.62,
      patience: 0.3544481527898461,
      spendPropensity: 0.6574069499690085,
      prefs: {
        difficulty: -0.2871275615785271,
        scenery: 0.36308130672201516,
        price: -0.18961123230867089,
      },
      pacePreference: 0.4962746631447226,
    },
    golferSeed: 2486382328,
    weather: {
      kind: "clear",
      temperatureF: 62,
      windMph: 20,
      rainInches: 0,
      carryMultiplier: 0.9675,
      dispersionMultiplier: 1.156,
      paceMultiplier: 1,
      environment: {
        version: 1,
        mode: "directional",
        speedMph: 20,
        bearingDegrees: 263,
      },
    },
    history: [
      {
        lieBefore: "tee",
        from: {
          x: 103,
          y: 32,
        },
        rest: {
          x: 100.154352,
          y: 31.869902,
        },
        lieAfter: "rough",
        aim: {
          x: 49,
          y: 29,
        },
        club: "3 Wood",
        penaltyStrokes: 0,
        sharedOutcome: {
          collision: {
            kind: "obstacle",
            point: {
              x: 100.154352,
              y: 31.869902,
            },
            obstacleType: "tree",
          },
          ruling: {
            status: "in_play",
            penaltyKind: "none",
            penaltyStrokes: 0,
            penaltyComponentId: null,
            penaltyAreaClassification: null,
            referencePoint: null,
            crossingPoint: null,
          },
        },
      },
      {
        lieBefore: "rough",
        from: {
          x: 100.154352,
          y: 31.869902,
        },
        rest: {
          x: 103.557699,
          y: 32.004332,
        },
        lieAfter: "tee",
        aim: {
          x: 102.147,
          y: 32.04,
        },
        club: "Chip",
        penaltyStrokes: 0,
        sharedOutcome: {
          collision: {
            kind: "none",
          },
          ruling: {
            status: "in_play",
            penaltyKind: "none",
            penaltyStrokes: 0,
            penaltyComponentId: null,
            penaltyAreaClassification: null,
            referencePoint: null,
            crossingPoint: null,
          },
        },
      },
    ],
    strikeSeed: 3798261911,
  },
  {
    hole: 12,
    personality: {
      skill: 0.8027117641549557,
      consistency: 0.7792320633679628,
      patience: 0.6463589650765061,
      spendPropensity: 0.5273416125401854,
      prefs: {
        difficulty: 0.3680874349921942,
        scenery: 0.3593161426857114,
        price: 0.15505413368344306,
      },
      pacePreference: 0.6780677042528986,
    },
    golferSeed: 1201097569,
    weather: {
      kind: "clear",
      temperatureF: 63,
      windMph: 21,
      rainInches: 0,
      carryMultiplier: 0.965,
      dispersionMultiplier: 1.168,
      paceMultiplier: 1,
      environment: {
        version: 1,
        mode: "directional",
        speedMph: 21,
        bearingDegrees: 277,
      },
    },
    history: [
      {
        lieBefore: "tee",
        from: {
          x: 103,
          y: 38,
        },
        rest: {
          x: 100.174055,
          y: 37.883673,
        },
        lieAfter: "rough",
        aim: {
          x: 49,
          y: 36,
        },
        club: "5 Iron",
        penaltyStrokes: 0,
        sharedOutcome: {
          collision: {
            kind: "obstacle",
            point: {
              x: 100.174055,
              y: 37.883673,
            },
            obstacleType: "tree",
          },
          ruling: {
            status: "in_play",
            penaltyKind: "none",
            penaltyStrokes: 0,
            penaltyComponentId: null,
            penaltyAreaClassification: null,
            referencePoint: null,
            crossingPoint: null,
          },
        },
      },
      {
        lieBefore: "rough",
        from: {
          x: 100.174055,
          y: 37.883673,
        },
        rest: {
          x: 102.237418,
          y: 38.340969,
        },
        lieAfter: "rough",
        aim: {
          x: 100.959,
          y: 38.04,
        },
        club: "Chip",
        penaltyStrokes: 0,
        sharedOutcome: {
          collision: {
            kind: "none",
          },
          ruling: {
            status: "in_play",
            penaltyKind: "none",
            penaltyStrokes: 0,
            penaltyComponentId: null,
            penaltyAreaClassification: null,
            referencePoint: null,
            crossingPoint: null,
          },
        },
      },
    ],
    strikeSeed: 2114030778,
  },
] as const;

it.each(cases)("keeps the return clear after the escape on $hole", (fixture) => {
  const course = normalizeCourseLayouts(createTournamentStandardsCourse());
  course.activePinRotation = "A";
  const { personality, weather } = fixture;
  const capabilities = createGolferCapabilities({ personality, seed: fixture.golferSeed });
  const snapshot = liveCourseSnapshot({
    course,
    capabilities,
    weather,
    modernShotModel: true,
    teeSet: "championship",
    pinRotation: "A",
  });
  const hole = course.holes[fixture.hole - 1];
  const latest = fixture.history[1];
  const args = {
    course,
    hole,
    snapshot,
    personality,
    capabilities,
    from: latest.rest,
    lie: latest.lieAfter,
    shotNumber: 2,
    recentOutcomes: fixture.history as unknown as Parameters<typeof followUpIntent>[0]["recentOutcomes"],
  };
  const intent = followUpIntent(args);
  expect(intent.facts).toContainEqual({ code: "context", detail: "escape:tree-return-clearance" });
  if (latest.lieAfter === "tee") expect(intent.club).not.toBe("Chip");
  const seeds = [
    fixture.strikeSeed,
    ...Array.from({ length: 32 }, (_, i) => (0x27f18a5d + Math.imul(i, 0x9e3779b9)) >>> 0),
  ];
  let contacts = 0;
  for (const seed of seeds) {
    const shot = resolveLiveShot({ ...args, holeId: hole.id!, intent, shotNumber: 3, seed });
    const contact = shot.sharedOutcome?.collision.kind === "obstacle";
    contacts += Number(contact);
    if (seed === fixture.strikeSeed) expect(contact).toBe(false);
    expect(shot.penaltyStrokes).toBe(0);
    expect(shot.rest).toEqual(shot.sharedOutcome?.physicalRest);
    expect(Math.hypot(shot.rest.x - latest.rest.x, shot.rest.y - latest.rest.y)).toBeGreaterThan(
      latest.lieAfter === "tee" ? 0.4 : 0.6,
    );
  }
  // Independent dispersion may graze the tee-side crown, but must not pin the return.
  expect(contacts / seeds.length).toBeLessThanOrEqual(latest.lieAfter === "tee" ? 0.1 : 0);
  if (latest.lieAfter === "tee") {
    const ordinary = followUpIntent({ ...args, recentOutcomes: args.recentOutcomes?.slice(-1) });
    expect(ordinary.facts).not.toContainEqual({ code: "context", detail: "escape:tree-return-clearance" });
  }
});
