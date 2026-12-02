import type {
  CourseSceneCompositionPlanV1,
  deriveCourseSceneComposition,
} from "../../../game/render/courseSceneComposition";
import type { RenderSnapshot } from "../RenderSnapshot";
import type { SceneSystemHost } from "../SceneSystemHost";

type DeriveSceneComposition = typeof deriveCourseSceneComposition;
export type ReadProjectedSceneComposition = (snapshot: RenderSnapshot) => CourseSceneCompositionPlanV1;

export function deriveProjectedSceneComposition(snapshot: RenderSnapshot, derive: DeriveSceneComposition): CourseSceneCompositionPlanV1 {
  return derive({
    course: {
      ...snapshot.course,
      tiles: [...snapshot.effectiveTiles],
      obstacles: [...snapshot.obstacles],
      holes: [...snapshot.holes],
    },
    seed: snapshot.worldSeed,
  });
}

/** Shares the projected plan without keeping it alive alongside the active snapshot. */
export function createSceneCompositionForSync(derive: DeriveSceneComposition) {
  let activeSnapshot: RenderSnapshot | undefined;
  let activePlan: CourseSceneCompositionPlanV1 | undefined;

  return {
    read(snapshot: RenderSnapshot): CourseSceneCompositionPlanV1 {
      if (snapshot !== activeSnapshot) return deriveProjectedSceneComposition(snapshot, derive);
      return activePlan ??= deriveProjectedSceneComposition(snapshot, derive);
    },
    sync(host: Pick<SceneSystemHost, "sync">, snapshot: RenderSnapshot) {
      const previousSnapshot = activeSnapshot;
      const previousPlan = activePlan;
      activeSnapshot = snapshot;
      activePlan = undefined;
      try {
        return host.sync(snapshot);
      } finally {
        activeSnapshot = previousSnapshot;
        activePlan = previousPlan;
      }
    },
  };
}
