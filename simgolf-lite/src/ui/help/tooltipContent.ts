import type { MessageKey } from "../../i18n/catalog";
import { translateCurrent } from "../../i18n/core";

const DESIGN_HELP: Array<[RegExp, MessageKey]> = [
  [/^new hole$/i, "help.design.newHole"],
  [/^(?:show )?grid$/i, "help.design.grid"],
  [/^(?:hole )?details$/i, "help.design.details"],
  [/^(?:tee|green) turf$/i, "help.design.turf"],
  [/^(?:place|move) flag$|^flag$/i, "help.design.flag"],
  [/^open free practice$/i, "help.design.freePractice"],
  [/^close free practice$/i, "help.design.closePractice"],
];
const DESIGN_LABELS: Array<[readonly MessageKey[], MessageKey]> = [
  [["designStudio.newHole", "localHole.direct"], "help.design.newHole"],
  [["designStudio.grid", "inspector.showGrid"], "help.design.grid"],
  [["designStudio.details", "designStudio.holeDetails"], "help.design.details"],
  [["designDock.terrain.tee", "designDock.terrain.green"], "help.design.turf"],
  [["designDock.marker.flag", "designStudio.placeFlag", "designStudio.moveFlag"], "help.design.flag"],
  [["localHole.open"], "help.design.freePractice"],
  [["localHole.close"], "help.design.closePractice"],
];

const HELP: Array<[RegExp, string]> = [
  [/^help$/i, "Open Golfopedia for searchable explanations of terrain, golfers, management systems, and controls."],
  [/skip tutorial/i, "End the guided lesson and leave every course change available for normal play."],
  [/tutorial/i, "Start or restart the guided course-building tutorial without changing your career progress."],
  [/^normal$/i, "Use the standard management layout with the course canvas and detailed sidebar visible together."],
  [/^editor$/i, "Open terrain, hole, obstacle, elevation, and building design tools."],
  [/^metrics$/i, "Review live course quality, playability, difficulty, and routing diagnostics."],
  [/^results$/i, "Review the latest week's revenue, costs, demand, satisfaction, and profit."],
  [/^upgrades$/i, "Adjust price, maintenance, staffing, marketing, and financing decisions."],
  [/objective/i, "Open the run's goals, progress thresholds, deadline, and completion rewards."],
  [/^new game$/i, "Open guided setup for a new sandbox or career course."],
  [/quick start/i, "Create fresh sandbox land immediately with the standard starting economy."],
  [/load game/i, "Open saved course slots and restore a previous run."],
  [/^options$/i, "Open gameplay, graphics, audio, and accessibility preferences."],
  [/resume/i, "Close the pause menu and return to the course."],
  [/restart scenario/i, "Restart the current career scenario from its original seeded state."],
  [/quit to title/i, "Return to the title screen after confirming any unsaved changes."],
  [/start guided course/i, "Begin the twelve-step first-course lesson on this playable sandbox."],
  [/^continue$/i, "Advance after completing the current lesson's highlighted player action."],
  [/graduate/i, "Finish onboarding and continue managing this same course in normal play."],
  [/^done$/i, "Save these preferences and close the options panel."],
  [/configure keybindings/i, "Review or remap keyboard shortcuts for camera, simulation, and interface actions."],
  [/reset .*options/i, "Restore only this option category to its documented defaults after confirmation."],
  [/flyover/i, "Play a cinematic tee-to-green camera tour of the active hole."],
  [/animation/i, "Toggle nonessential interface and course animation."],
  [/sound/i, "Toggle game music, ambience, and sound effects."],
  [/show.*obstacle|^obstacles$/i, "Show course obstacles or switch to the tree, bush, and rock placement tool."],
  [/^paint$/i, "Switch to the terrain brush; choose a surface below, then paint directly on the course."],
  [/^sculpt$/i, "Shape elevation with raise, lower, smooth, and level brushes."],
  [/^shops$/i, "Place and configure concessions that earn money from visiting golfers."],
  [/raise/i, "Raise every affected tile by one elevation step; earthwork costs apply per tile and step."],
  [/lower/i, "Lower every affected tile by one elevation step; water, tees, and greens remain protected."],
  [/smooth/i, "Blend abrupt elevation changes toward the average height of neighboring tiles."],
  [/level/i, "Flatten the brush area toward its center height."],
  [/place tee|move tee|^tee$/i, "Set the starting point of the active hole."],
  [/place green|move green|^green$/i, "Set the putting surface and destination of the active hole."],
  [/confirm/i, "Save the current tee and green placement to the active hole."],
  [/redo/i, "Discard the current hole draft and place its markers again."],
  [/next hole/i, "Select the next hole on this course."],
  [/^tree$/i, "Place a tree obstacle that affects scenery, recovery, and walking routes."],
  [/^bush$/i, "Place a bush obstacle for scenery and lighter shot interference."],
  [/^rock$/i, "Place a rock obstacle that blocks travel and complicates recovery shots."],
  [/pro shop/i, "Place a pro shop where golfers can buy higher-value merchandise."],
  [/snack bar/i, "Place a snack bar that turns golfer hunger into concession revenue."],
  [/cart rental/i, "Place a cart rental that earns revenue from golfers who value faster travel."],
  [/^auto$/i, "Let effective distance determine the hole's par automatically."],
  [/^manual$/i, "Override automatic par and choose par 3, 4, or 5 yourself."],
  [/^par [345]$/i, "Set the active hole to this manual par value."],
  [/^edit$/i, "Open the selected hole in the detailed inspector and camera view."],
  [/fairway/i, "Paint short grass that creates safer lies and the intended route to the green."],
  [/rough/i, "Paint natural grass that is cheap to maintain but less reliable for shots."],
  [/sand/i, "Paint a bunker hazard that raises difficulty and recovery cost."],
  [/water/i, "Paint a severe hazard that golfers must carry or route around."],
  [/^path$/i, "Paint fast walking terrain for golfers and staff."],
  [/save/i, "Save the current course, economy, live simulation, and tutorial progress to a slot."],
  [/load/i, "Load a saved course and restore its live simulation state."],
  [/reset/i, "Replace the current run with fresh land after confirmation."],
  [/simulate week/i, "Resolve one aggregate week immediately and open its financial and demand results."],
  [/bridge loan/i, "Borrow short-term operating cash; fixed weekly payments and interest reduce future flexibility."],
  [/expansion loan/i, "Borrow growth capital after proving the course can operate profitably."],
  [/staff/i, "Invest in service capacity that supports satisfaction and demand."],
  [/marketing/i, "Invest in promotion that raises demand but adds a recurring operating cost."],
  [/fit/i, "Fit the entire active hole inside the design camera."],
  [/landing/i, "Center the camera on the active hole's primary landing area."],
  [/fix overlay/i, "Highlight failing shot-corridor segments so you can repair playability."],
  [/close/i, "Close this panel and return to the course."],
  [/pause/i, "Pause the living-course simulation."],
  [/speed 1x/i, "Run the living-course simulation at normal speed."],
  [/speed 2x/i, "Run the living-course simulation at double speed."],
  [/speed 4x/i, "Run the living-course simulation at four times normal speed."],
];

export function tooltipForControl(label: string, kind: "button" | "input" | "select" = "button"): string {
  const normalized = label.replace(/\s+/g, " ").trim();
  const translatedDesignMatch = DESIGN_LABELS.find(([keys]) => keys.some((key) => translateCurrent(key) === normalized));
  if (translatedDesignMatch) return translateCurrent(translatedDesignMatch[1]);
  const designMatch = DESIGN_HELP.find(([pattern]) => pattern.test(normalized));
  if (designMatch) return translateCurrent(designMatch[1]);
  const match = HELP.find(([pattern]) => pattern.test(normalized));
  if (match) return match[1];
  if (kind === "select") return `Choose the ${normalized || "available"} option.`;
  if (kind === "input") return `Adjust ${normalized || "this setting"}; the displayed result updates immediately.`;
  return `Use ${normalized || "this control"}.`;
}

export const REPORT_HELP: Record<string, string> = {
  "Course quality": "The weighted quality of valid holes, including playability, difficulty, variety, and aesthetics.",
  Condition: "Current playing-surface health. Maintenance restores it while golfers and premium turf increase wear.",
  Reputation: "The market's memory of golfer satisfaction and reliability; it directly supports future demand.",
  Price: "How attractive the green fee is relative to course quality and golfer expectations.",
  Marketing: "The share of demand contributed by the current marketing level.",
  Staff: "The share of demand and satisfaction supported by the current staff level.",
  Playability: "How reliably golfers can complete the designed holes using valid shot corridors.",
  Aesthetics: "Scenery and terrain variety along the playable holes.",
  "Difficulty (ease)": "The satisfaction contribution from keeping difficulty appropriate for the golfer mix.",
};
