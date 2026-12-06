/**
 * Color palette and visual constants defined in docs/SPEC.md §9 & docs/GDD.md.
 */
export const PALETTE = {
  // Camp / Warm
  campWarm: 0xff9f43,
  campEmber: 0xee5253,

  // Bot Metal
  botDark: 0x576574,
  botMid: 0x8395a7,
  botLight: 0xc8d6e5,

  // Tech / Emissive
  techCyan: 0x00d2d3,
  techShield: 0x1dd1a1,
  dangerRed: 0xff6b6b,

  // World / Terrain
  terrainDeep: 0x222f3e,
  terrainMoss: 0x2e4053,
  terrainRuin: 0x4b6584,
  terrainStone: 0x778ca3,

  // Day & Night Atmosphere
  daySky: 0xc7e4f7,
  daySun: 0xfff3d9,
  dayHemiSky: 0xe3f3ff,
  dayHemiGround: 0x576574,
  dayGrassAccent: 0x5f9e7a,
  boyTunic: 0xff9f43,
  boySkin: 0xf5cba7,
  boyHair: 0x2e4053,

  nightSky: 0x0b1220,
  nightFog: 0x0b1220,
  nightMoon: 0x4b6584,
  nightHemiSky: 0x222f3e,
  nightHemiGround: 0x090e17,
  spotlightBeam: 0xdff9ff,
} as const;

export const ASSET_MANIFEST_URL = "/assets/models/assets.manifest.json";
