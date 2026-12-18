// Contrast comes from both shirt and trouser value. Cap and shoes stay the
// same size as the two players exchange roles, with no active-player halo.
const looks = [
  { hat: "cap", hair: 0x653623, shirt: 0x226b81, light: 0x69c3d8, shade: 0x123f55, pants: 0xe6d2a7, crease: 0x917d63, skin: 0xf6c397, cap: 0xfff4dc },
  { hat: "visor", hair: 0x412829, shirt: 0xd75b28, light: 0xffb35c, shade: 0x88351c, pants: 0x425569, crease: 0x243441, skin: 0xc9865c, cap: 0xfee199 },
  { hat: "bucket", hair: 0x625248, shirt: 0x893d70, light: 0xe887bd, shade: 0x552146, pants: 0xe2c590, crease: 0x705334, skin: 0xc57e55, cap: 0xfcecc8 },
  { hat: "cap", hair: 0x703926, shirt: 0xc0931d, light: 0xffe789, shade: 0x82621f, pants: 0x254a42, crease: 0x102e2b, skin: 0xf0b283, cap: 0x2d5649 },
];

/** The same shirt identifies each guest on the course and in playback. */
export function openingGolferKit(golferId: string, alternate = false) {
  return looks[(alternate ? 2 : 0) + (golferId.charCodeAt(golferId.length - 1) & 1)];
}
