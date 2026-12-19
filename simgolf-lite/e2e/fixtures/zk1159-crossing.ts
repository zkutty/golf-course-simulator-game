import * as PIXI from "pixi.js";
import type { LandTheme, Point } from "../../src/game/models/types";
import { worldToIso, type IsoRotation } from "../../src/game/render/iso";

// The 380223d6 deck vertices and rails are unchanged. 40a408df adds
// site-specific timber finishes and an arch-following cast shadow.
const expected = {
  bridge: {
    parkland: [
      "9e6dddd4a790f8351944aabb9fd9d128347c42f66eb1a5b18b94b39c23b5ec27",
      "e0ed9fc08b20e2c307267949f6da2f25cebd8b58dc228320751f94b95b57e0db",
      "7a19a2541187db1c492806db74e6afda6b787a273fd6c2abd96ec400a51df5c2",
      "2b720fe1d4f3f4b5fff63ca7291a7cb12741fe626f14bf57496f2984f1137d38",
    ],
    links: [
      "0b83f294fa684d3aae6681cdcbe312a47e21fa02fda8e67835dea110fa44d435",
      "f74d6ce9f5427f383479bc92f6b1de73d2f8f97a445655febd95d8cf9755c919",
      "f1a85e07ecd81f991c460f5057748c92938c88028e823d95678f34f6bd1ed49c",
      "e6065c2c3435af20f3569875f4e30cc4568476ed304717d6662a1e91f19237e7",
    ],
    desert: [
      "edbe9da746b9cb4c8492d2806c705358c660acac925fe7b25af07f57a7ae4a30",
      "62dcb8685318508bf08ab9845fadc96c96376bab4bd6406e20a63d036a76ea44",
      "c9c4879d9e155cb0fbac18f3e4a8768755d301cc18144b2d4d3968afbd9178d4",
      "82b98b96c2371c6d4a95bcc09f77a2a7ac8717243856c1e81a028127ad93e80f",
    ],
  },
  boardwalk: {
    parkland: [
      "7729ac49a818afbf00c4dc904a37a37e90b3f743bd3181db9728ebeec7d32833",
      "3a916b0b538550b43f6febcf4076a672f4ca44ea2a3da21a038e35f7b8621930",
      "a063795a317b1371c12c47c2f64a0eca2aecf71035c47b86c4c199f5a9ffb527",
      "a51b20ab8e3f2f5e8886eaaf378e834023fe4d8294a69a8658971e68a22bd9df",
    ],
    links: [
      "71d44d31b9769ca8505c8622eaf26b8818f9a2f27f753737ecd0c6b8e1a56627",
      "727fd4a537c0f65c78aaca31f7148d73a3ae3dd24d4facaa3851196076c960b3",
      "d7c233164bb968d4c4547dfb5e09f0efcdc0160fd33b5ca8b92b98bd04574e39",
      "6193a565b8ed244c8033f2479a7e260dc09d872ed5a85f23536876e468f556f0",
    ],
    desert: [
      "e1bb8fcd9cec29ba433e196345f32b3a486fb6adb5c02b41dae2fe39de6fa596",
      "c5c744d26d35fef6f8e767b7a3b6a344e42a106fe2444d86ca31f0988ed8b445",
      "c6dbdcdb0bb1f192a70132c421b137d747f797cc666139ae5e00671dafb7ba0c",
      "bfe5ebbe4b0b541d5099cf491f5a1045b759a3a3b653cf27633fb14d69a2f50e",
    ],
  },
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
    if (digest !== expected[kind][ground.theme][rotation / 90]) throw new Error(kind + ": changed crossing geometry " + digest);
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
