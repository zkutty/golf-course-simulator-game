import type { BuildingTier, BuildingType, Decoration, Point, Terrain, ObstacleType, Course, World, TeeSet, PinRotation, PlantId, SurfaceFeature, SurfaceRepairKind } from "../game/models/types";
import type { GreenSurfaceV1 } from "../game/greens/greenSurface";
import type { HoleTemplatePlacementPlanV1 } from "../game/holeTemplates/types";
import type { SystemControlCommand } from "../game/experience/systemControl";
import type { ManualOperationsCommand } from "../game/operations/commands";

/** One optimistic-concurrency transaction produced by the pure placement preview. */
export type HoleTemplateMutationAction = {
  type: "PLACE_HOLE_TEMPLATE";
  plan: HoleTemplatePlacementPlanV1;
};

// Actions that mutate terrain (increment terrainVersion)
export type TerrainMutationAction =
  | { type: "PAINT_TILES"; connectPathDiagonals?: boolean; tiles: Array<{ x: number; y: number; terrain: Terrain }>; surfaceFeature?: SurfaceFeature }
  | { type: "EDIT_SURFACE_FEATURE"; feature: SurfaceFeature }
  | { type: "SCULPT_TILES"; deltas: Array<{ x: number; y: number; delta: number }> }
  | { type: "SCULPT_GREEN"; surface: GreenSurfaceV1 }
  | { type: "PLACE_HOLE"; holeIndex: number; tee: Point; green: Point }
  | { type: "PLACE_TEE"; holeIndex: number; position: Point }
  | { type: "MOVE_TEE"; holeIndex: number; position: Point; oldPosition: Point; restoreTeeGround?: Terrain; quotedNet?: number }
  | { type: "PLACE_GREEN"; holeIndex: number; position: Point }
  | { type: "MOVE_GREEN"; holeIndex: number; position: Point; oldPosition: Point }
  | { type: "NEW_GAME"; course: Course; world: World }
  | { type: "LOAD_GAME"; course: Course; world: World }
  | { type: "SIMULATE_WEEK"; course: Course; world: World };

// Actions that mutate obstacles (increment obstaclesVersion)
export type ObstacleMutationAction =
  | { type: "PLACE_OBSTACLE"; x: number; y: number; obstacleType: ObstacleType; plantId?: PlantId }
  | { type: "REMOVE_OBSTACLE"; x: number; y: number };

export type BuildingMutationAction =
  | { type: "PLACE_BUILDING"; buildingType: BuildingType; x: number; y: number; quotedTotal?: number }
  | { type: "REPAIR_BUILDING_SITE"; x: number; y: number; quotedTotal?: number }
  | { type: "REMOVE_BUILDING"; x: number; y: number; site?: "keep" | "restore" | "blend"; quoteKey?: string }
  | { type: "CONFIGURE_BUILDING"; x: number; y: number; tier?: BuildingTier; price?: number };
export type MobilityBusinessAction =
  | { type: "CONFIGURE_MOBILITY_PRODUCT"; buildingId: string; mode: "pushcart" | "riding_cart"; enabled?: boolean; price?: number }
  | { type: "PURCHASE_MOBILITY_FLEET"; buildingId: string; mode: "pushcart" | "riding_cart"; quantity: number }
  | { type: "SALVAGE_MOBILITY_FLEET"; buildingId: string; mode: "pushcart" | "riding_cart"; quantity: number; reservedFleetUnitIds: string[] }
  | { type: "UPGRADE_MOBILITY_RENTAL_TIER"; buildingId: string; quotedTier?: 2 | 3 };

export type DecorationMutationAction =
  | { type: "PLACE_DECORATION"; decoration: Decoration }
  | { type: "REMOVE_DECORATION"; x: number; y: number }
  | { type: "ROTATE_DECORATION"; x: number; y: number };

// Actions that mutate markers (increment markersVersion)
export type MarkerMutationAction =
  | { type: "PLACE_HOLE"; holeIndex: number; tee: Point; green: Point }
  | { type: "PLACE_TEE"; holeIndex: number; position: Point }
  | { type: "MOVE_TEE"; holeIndex: number; position: Point; oldPosition: Point; restoreTeeGround?: Terrain; quotedNet?: number }
  | { type: "PLACE_GREEN"; holeIndex: number; position: Point }
  | { type: "MOVE_GREEN"; holeIndex: number; position: Point; oldPosition: Point }
  | { type: "SET_TEE_BOX"; holeIndex: number; teeSet: TeeSet; position: Point; restoreTeeGround?: Terrain; quotedNet?: number }
  | { type: "REMOVE_TEE_BOX"; holeIndex: number; teeSet: TeeSet; restoreTeeGround?: Terrain; quotedNet?: number }
  | { type: "SET_PIN_POSITION"; holeIndex: number; pinRotation: PinRotation; position: Point }
  | { type: "REMOVE_PIN_POSITION"; holeIndex: number; pinRotation: PinRotation }
  | { type: "SET_ACTIVE_PIN_ROTATION"; pinRotation: PinRotation }
  | { type: "ADD_WAYPOINT"; holeIndex: number; position: Point; segmentIndex: number }
  | { type: "UPDATE_WAYPOINT"; holeIndex: number; waypointIndex: number; position: Point }
  | { type: "REMOVE_WAYPOINT"; holeIndex: number; waypointIndex: number }
  | { type: "NEW_GAME"; course: Course; world: World }
  | { type: "LOAD_GAME"; course: Course; world: World };

// Actions that mutate economy (increment economyVersion)
export type EconomyMutationAction =
  | { type: "PAINT_TILES"; connectPathDiagonals?: boolean; tiles: Array<{ x: number; y: number; terrain: Terrain }>; surfaceFeature?: SurfaceFeature }
  | { type: "EDIT_SURFACE_FEATURE"; feature: SurfaceFeature }
  | { type: "SCULPT_TILES"; deltas: Array<{ x: number; y: number; delta: number }> }
  | { type: "SCULPT_GREEN"; surface: GreenSurfaceV1 }
  | { type: "PLACE_HOLE"; holeIndex: number; tee: Point; green: Point }
  | { type: "PLACE_TEE"; holeIndex: number; position: Point }
  | { type: "MOVE_TEE"; holeIndex: number; position: Point; oldPosition: Point; restoreTeeGround?: Terrain; quotedNet?: number }
  | { type: "PLACE_GREEN"; holeIndex: number; position: Point }
  | { type: "MOVE_GREEN"; holeIndex: number; position: Point; oldPosition: Point }
  | { type: "SET_TEE_BOX"; holeIndex: number; teeSet: TeeSet; position: Point; restoreTeeGround?: Terrain; quotedNet?: number }
  | { type: "REMOVE_TEE_BOX"; holeIndex: number; teeSet: TeeSet; restoreTeeGround?: Terrain; quotedNet?: number }
  | { type: "PLACE_OBSTACLE"; x: number; y: number; obstacleType: ObstacleType; plantId?: PlantId }
  | { type: "REMOVE_OBSTACLE"; x: number; y: number }
  | { type: "PLACE_BUILDING"; buildingType: BuildingType; x: number; y: number; quotedTotal?: number }
  | { type: "REPAIR_BUILDING_SITE"; x: number; y: number; quotedTotal?: number }
  | { type: "REMOVE_BUILDING"; x: number; y: number; site?: "keep" | "restore" | "blend"; quoteKey?: string }
  | { type: "PLACE_DECORATION"; decoration: Decoration }
  | { type: "REMOVE_DECORATION"; x: number; y: number }
  | { type: "TAKE_LOAN"; kind: "BRIDGE" | "EXPANSION" }
  | { type: "PURCHASE_PARCEL"; parcelId: string }
  | { type: "MANUAL_OPERATIONS_COMMAND"; operation: ManualOperationsCommand }
  | { type: "START_SURFACE_REPAIR"; key: string; kind: SurfaceRepairKind; absoluteDay: number }
  | { type: "SIMULATE_WEEK"; course: Course; world: World };

// UI-only actions (do not affect versions)
export type UIAction =
  | { type: "SET_MODE"; mode: "PAINT" | "HOLE_WIZARD" | "OBSTACLE" | "SCULPT" | "BUILDING" | "DECOR" }
  | { type: "SET_ACTIVE_HOLE"; holeIndex: number }
  | { type: "SET_BRUSH"; terrain: Terrain };

// Union of all actions
export type Action =
  | import("../game/editor/groundEdits").GroundMove
  | TerrainMutationAction
  | ObstacleMutationAction
  | BuildingMutationAction
  | DecorationMutationAction
  | MarkerMutationAction
  | EconomyMutationAction
  | MobilityBusinessAction
  | HoleTemplateMutationAction
  | { type: "SYSTEM_CONTROL_COMMAND"; command: SystemControlCommand }
  | { type: "SET_COURSE_LAYOUTS"; course: Course }
  | UIAction;
