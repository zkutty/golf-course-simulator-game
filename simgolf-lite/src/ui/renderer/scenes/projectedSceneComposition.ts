import type {
  CourseSceneCompositionPlanV1,
  deriveCourseSceneComposition,
} from "../../../game/render/courseSceneComposition";
import type { RenderSnapshot } from "../RenderSnapshot";
import type { SceneSystemHost } from "../SceneSystemHost";

type DeriveSceneComposition = typeof deriveCourseSceneComposition;
export type ReadProjectedSceneComposition = (snapshot: RenderSnapshot) => CourseSceneCompositionPlanV1;
export type SourceSceneComposition = readonly [course: RenderSnapshot["course"], seed: number, plan: CourseSceneCompositionPlanV1];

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

/** Shares a scene plan for the duration of one host update. */
export function createSceneCompositionForSync(
  derive: DeriveSceneComposition,
  readSource?: () => SourceSceneComposition | null,
) {
  let activeSnapshot: RenderSnapshot | undefined;
  let activePlan: CourseSceneCompositionPlanV1 | undefined;

  return {
    read(snapshot: RenderSnapshot): CourseSceneCompositionPlanV1 {
      if (snapshot !== activeSnapshot) return deriveProjectedSceneComposition(snapshot, derive);
      if (!activePlan) {
        const source = readSource?.();
        const { course } = snapshot;
        if (source && source[0] === course && source[1] === snapshot.worldSeed
          && course.obstacles === snapshot.obstacles && course.holes === snapshot.holes
          // A surface-care projection can allocate a copy with no changed lies.
          && (course.tiles === snapshot.effectiveTiles || (course.tiles.length === snapshot.effectiveTiles.length
            && course.tiles.every((tile, i) => tile === snapshot.effectiveTiles[i])))) activePlan = source[2];
      }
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
