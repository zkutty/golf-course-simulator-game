import { CLUB_PRICES } from "../balance/clubPricing";
import type { GoalDefinition } from "../models/objectives";

// Authored goal sets (ZKU-163). Data only — scenarios (ZKU-164) compose their
// own sets from the same vocabulary.

/** Default goal set for Challenge mode: a complete, winnable arc on fresh land. */
export const CHALLENGE_GOALS: GoalDefinition[] = [
  {
    id: "open-the-course",
    label: "Expand to nine holes",
    labelKey: "objectives.expand",
    description: "Build 9 playable holes.",
    conditions: [{ metric: "holesBuilt", comparator: ">=", target: 9 }],
  },
  {
    id: "build-a-bankroll",
    label: "Keep a cash reserve",
    labelKey: "objectives.reserve",
    description: "Hold $75,000 at a day or week close. Starting cash counts.",
    descriptionKey: "objectives.reserveHelp",
    conditions: [{ metric: "cash", comparator: ">=", target: 75_000 }],
  },
  {
    id: "earn-a-name",
    label: "Earn a name",
    description: "Reach 70 reputation with a course rating of 68 or better.",
    conditions: [
      { metric: "reputation", comparator: ">=", target: 70 },
      { metric: "courseRating", comparator: ">=", target: 68 },
    ],
  },
  {
    id: "run-it-well",
    label: "Run it well",
    description: "String together 4 profitable weeks in a row.",
    conditions: [{ metric: "profitStreak", comparator: ">=", target: 4 }],
  },
];

/** New club challenges only. Existing saves retain their exact goals. */
export const CLUB_CHALLENGE_GOALS: GoalDefinition[] = CHALLENGE_GOALS.map((goal) => {
  if (goal.id === "build-a-bankroll") return {
    ...goal, description: "Keep a reserve at closing.", descriptionKey: "objectives.clubReserveHelp",
    conditions: [{ metric: "cash", comparator: ">=", target: CLUB_PRICES.reserve }],
  };
  if (goal.id === "run-it-well") return {
    id: "profitable-nine-day", label: "Turn a daily profit", labelKey: "objectives.profitableNine",
    description: "Finish a public round on a playable nine or longer and close the day in profit.",
    descriptionKey: "objectives.profitableNineHelp",
    conditions: [{ metric: "profitableNineDay", comparator: ">=", target: 1 }],
  };
  return goal;
});

/** Optional late-game goals used by expansion scenarios and custom runs. */
export const EXPANSION_GOALS: GoalDefinition[] = [
  { id: "publish-eighteen", label: "Championship routing", description: "Publish 18 unique, complete holes.", conditions: [{ metric: "publishedHoles", comparator: ">=", target: 18 }] },
  { id: "operate-two-courses", label: "Two-course estate", description: "Publish two complete operating courses.", conditions: [{ metric: "publishedCourses", comparator: ">=", target: 2 }] },
  { id: "publish-thirty-six", label: "Thirty-six hole estate", description: "Publish 36 uniquely assigned, complete holes.", conditions: [{ metric: "publishedHoles", comparator: ">=", target: 36 }] },
];

export function goalById(goals: GoalDefinition[], id: string): GoalDefinition | undefined {
  return goals.find((g) => g.id === id);
}
