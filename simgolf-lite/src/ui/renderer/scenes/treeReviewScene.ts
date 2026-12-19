import * as PIXI from "pixi.js";
import { frontCorner } from "../../../game/render/objectPlacement";
import { isWaterHazard } from "../../../game/models/terrainRules";
import type { OverlayTickInput, OverlaysDiagnosticsDependencies, OverlaysDiagnosticsLayers } from "./overlaysDiagnosticsScene";

/** Screen-space locator: fixed readable size at every camera zoom and rotation. */
export function createTreeReviewScene(layers: OverlaysDiagnosticsLayers, dependencies: OverlaysDiagnosticsDependencies = {}) {
  const root = dependencies.createContainer?.() ?? new PIXI.Container();
  const halo = dependencies.createGraphics?.() ?? new PIXI.Graphics();
  const number = dependencies.createText?.({ text: "", style: { fontFamily: "system-ui", fontSize: 14, fontWeight: "bold", fill: 0x203b2b, align: "center" } })
    ?? new PIXI.Text({ text: "", style: { fontFamily: "system-ui", fontSize: 14, fontWeight: "bold", fill: 0x203b2b, align: "center" } });
  root.label = "green-tree-review-locator";
  root.eventMode = "none";
  number.anchor.set(.5);
  number.position.set(0, -43);
  root.addChild(halo, number);
  layers.screenOverlay.addChild(root);
  // Draw over the canopy and other previews, without intercepting canvas input.
  root.zIndex = 100;
  halo.ellipse(0, 0, 21, 9).fill({ color: 0xffdb83, alpha: .22 }).stroke({ color: 0x15392b, width: 6 });
  halo.ellipse(0, 0, 21, 9).stroke({ color: 0xffe9a3, width: 3 });
  halo.moveTo(0, -9).lineTo(0, -30).stroke({ color: 0x15392b, width: 5 });
  halo.moveTo(0, -9).lineTo(0, -30).stroke({ color: 0xffe9a3, width: 2 });
  halo.circle(0, -43, 14).fill({ color: 0xffe9a3 }).stroke({ color: 0x15392b, width: 3 });
  root.visible = false;
  return {
    tick(input: OverlayTickInput) {
      const target = input.reviewedTree;
      const tree = target && input.course.obstacles.find((tree) => tree.type === "tree" && tree.x === target.x && tree.y === target.y);
      root.visible = !!tree;
      if (!tree || !target) return;
      // Match naturalPropsScene's dry shoreline root and normal front-corner
      // placement, including terrain elevation, at every camera orientation.
      let shore = false;
      if (input.firstFairway && input.course.theme === "parkland" && tree.origin === "natural") {
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const x = tree.x + dx, y = tree.y + dy;
          if (x >= 0 && y >= 0 && x < input.course.width && y < input.course.height
            && isWaterHazard(input.effectiveTiles[y * input.course.width + x])) shore = true;
        }
      }
      const anchor = shore || input.course.theme === "links" || input.course.theme === "desert" || tree.origin !== "natural" ? { x: tree.x + .5, y: tree.y + .5 } : frontCorner({ x: tree.x, y: tree.y, w: 1, d: 1 }, input.rotation);
      const at = input.worldPointToScreen(anchor.x, anchor.y, input.surfaceHeightAt(anchor.x, anchor.y));
      root.position.set(at.x, at.y);
      const text = String(target.number);
      if (number.text !== text) number.text = text;
    },
    destroy() {
      root.parent?.removeChild(root);
      root.destroy({ children: true });
    },
  };
}
