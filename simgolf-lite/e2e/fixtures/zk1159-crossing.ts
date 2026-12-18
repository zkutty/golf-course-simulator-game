import * as PIXI from "pixi.js";
import type { LandTheme, Point } from "../../src/game/models/types";
import { worldToIso, type IsoRotation } from "../../src/game/render/iso";

// The accepted 380223d6 decks use vectors instead of a single billboard.
// Pin their exact projected vertices, colors, line widths, shadow and depth.
const expected = {
  bridge: [
    "7ed78363d397373ba98161a846738d53a8e043221461220be8b20bbc6c99dd78",
    "b37c02e2b3603561f0181747c44d034416eb399e8fd689ab9fc7c448105505f8",
    "a5b20d726a1c88ca150a0aeefe8431ddd36def2f1be5cb1c9521703e42c274d4",
    "d35e248e707750fd22a47d7ef42b9ce0ea9d06603b43206da21e16cd45264166",
  ],
  boardwalk: [
    "988b7940a6e05b0a09de53a2817bc07680d56d8596c9896209264ff0b53c006a",
    "81b5497cdd1016f51fa47c446cc68049133c5895540c94f3e64ed7c727e4a40c",
    "7ab1302ec7bb28046bcbb098922037ec48640e0fe4bf481b08a616389d2ea16c",
    "d0a80f44df871ac94c5c02ce495625bb250f00e5e2e27e8da7869826ac55a5b8",
  ],
};

type Layer = "deck" | "shadow";
type Command = [Layer, "poly", number[]] | [Layer, "moveTo" | "lineTo", number, number]
  | [Layer, "fill" | "stroke", { color: number; width?: number; alpha?: number }];

interface CrossingGround {
  tiles: readonly Point[];
  theme: LandTheme;
  quality: "high" | "medium" | "low";
}

function verifyBanks(kind: keyof typeof expected, rotation: IsoRotation, ground: CrossingGround, commands: Command[]) {
  const { tiles, theme, quality } = ground;
  const color = theme === "desert" ? 0xcaab79 : theme === "links" ? 0xaba68c : 0xb69f7e;
  const faces = commands.flatMap((command, index) => command[1] === "fill" ? [commands.slice(index - 4, index + 1)] : []);
  const commandsPerBank = quality === "low" ? 23 : kind === "bridge" ? 35 : 59;
  if (faces.length !== 2 || commands.length !== 2 * commandsPerBank || commands.some(([layer]) => layer !== "shadow")) {
    throw new Error(`${kind}: expected two bank faces and ${2 * commandsPerBank} shadow commands at ${rotation}°/${quality}, got ${faces.length} and ${commands.length}`);
  }
  for (const [side, [bank, inward]] of [[tiles[0], tiles[1]], [tiles.at(-1)!, tiles.at(-2)!]].entries()) {
    const dx = bank.x - inward.x;
    const dy = bank.y - inward.y;
    const points = [[-.15, -.42], [.45, -.29], [.45, .29], [-.15, .42]];
    const face: Command[] = points.map(([advance, lateral], index) => {
      const p = worldToIso(bank.x + .5 + advance * dx - lateral * dy, bank.y + .5 + advance * dy + lateral * dx, 0, rotation);
      return ["shadow", index === 0 ? "moveTo" : "lineTo", p.x, p.y];
    });
    face.push(["shadow", "fill", { color, alpha: .95 }]);
    if (JSON.stringify(faces[side]) !== JSON.stringify(face)) throw new Error(`${kind}: misplaced bank ${side + 1} at ${rotation}°`);
  }
}

export function crossingCapture() {
  const instructions: Command[] = [];
  let deck: PIXI.Graphics;
  let shadow: PIXI.Graphics;
  // Record the actual native scene commands, forwarding every one to Pixi.
  function createGraphics() {
    const graphics = new PIXI.Graphics();
    const layer = instructions.length === 0 && (!deck || deck.destroyed) ? "deck" : "shadow";
    if (layer === "deck") deck = graphics;
    else shadow = graphics;
    for (const action of ["poly", "fill", "moveTo", "lineTo", "stroke"] as const) {
      const original = graphics[action];
      Object.defineProperty(graphics, action, { value: (...args: unknown[]) => {
        instructions.push([layer, action, ...args] as Command);
        return Reflect.apply(original, graphics, args);
      } });
    }
    return graphics;
  }

  async function verify(kind: keyof typeof expected, rotation: IsoRotation, objects: PIXI.Container, decals: PIXI.Container, ground: CrossingGround) {
    if (deck !== objects.children[0] || shadow !== decals.children[0] || deck.x || deck.y || shadow.x || shadow.y) {
      throw new Error(kind + ": incorrect crossing or shadow owner/position");
    }
    // The dry approaches are painted first. The deck's cast-shadow polygon
    // starts the original command sequence pinned by the digest below.
    const castShadow = instructions.findIndex(([layer, action]) => layer === "shadow" && action === "poly");
    if (castShadow < 0) throw new Error(`${kind}: missing cast-shadow polygon`);
    const approachCommands = instructions.splice(0, castShadow);
    verifyBanks(kind, rotation, ground, approachCommands);
    const commands = instructions.splice(0);
    const bytes = new TextEncoder().encode(JSON.stringify([deck.zIndex, commands]));
    const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
      byte => byte.toString(16).padStart(2, "0")).join("");
    if (digest !== expected[kind][rotation / 90]) throw new Error(kind + ": changed crossing geometry " + digest);
    return { deck, shadow, commands, digest, approachCommands: approachCommands.length };
  }
  return { createGraphics, verify };
}

// Rasterize the pinned paths independently of WebGL at the pixel-test scale.
export function crossingMask(ctx: CanvasRenderingContext2D, commands: Command[], bounds: PIXI.Bounds,
  zoom: number, resolution: number) {
  ctx.scale(zoom * resolution, zoom * resolution);
  ctx.translate(-bounds.x, -bounds.y);
  for (const command of commands) {
    if (command[0] !== "deck") continue;
    switch (command[1]) {
      case "poly": {
        const points = command[2];
        ctx.beginPath();
        for (let i = 0; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
        ctx.closePath();
        break;
      }
      case "fill": ctx.fill(); break;
      case "moveTo": ctx.beginPath(); ctx.moveTo(command[2], command[3]); break;
      case "lineTo": ctx.lineTo(command[2], command[3]); break;
      case "stroke": ctx.lineWidth = command[2].width!; ctx.stroke(); break;
    }
  }
}
