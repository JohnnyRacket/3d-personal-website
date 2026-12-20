import type { SurfaceType } from '../types/game';

/**
 * SINGLE SOURCE OF TRUTH for island terrain height, normals, surface types,
 * and landmark world coordinates. Every prop builder and physics step imports
 * from this module so geometry and collisions always match.
 */

export const SEA_LEVEL = 0.0;
export const ISLAND_WORLD_SIZE = 96;
export const BALL_RADIUS = 0.18;

export const TEE_POS = { x: 0, z: 18 } as const;
export const GREEN_CENTER = { x: 0, z: -16, rx: 7.4, rz: 6.4 } as const;
export const HOLE_POS = { x: 0.5, z: -17.5, cupRadius: 0.38 } as const;
export const BUNKER_POS = { x: -8.4, z: -12.8, rx: 4.4, rz: 3.5 } as const;
export const ZUKO_CAVE = {
  x: 0.5,
  z: -31.2,
  mouthWidth: 4.4,
  mouthHeight: 3.4,
  mountainZ: -33.5,
  mountainHalfW: 9.2,
  mountainHeight: 9.8,
  stealZoneMinZ: -31.6,
  stealZoneMaxZ: -21.8,
  stealZoneHalfX: 9.8,
} as const;

export interface ZukoRockDef {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  readonly tone: 'main' | 'dark' | 'light';
}

export const ZUKO_CAVE_ROCKS: readonly ZukoRockDef[] = [
  // Left pillar & buttresses
  { x: -3.15, y: 1.4, z: 0.0, sx: 1.65, sy: 2.35, sz: 1.85, tone: 'main' },
  { x: -4.85, y: 1.8, z: -0.9, sx: 2.35, sy: 2.75, sz: 2.4, tone: 'dark' },
  { x: -7.1, y: 1.4, z: -1.6, sx: 2.55, sy: 2.25, sz: 2.3, tone: 'main' },
  // Right pillar & buttresses
  { x: 3.15, y: 1.45, z: 0.0, sx: 1.65, sy: 2.45, sz: 1.85, tone: 'main' },
  { x: 4.95, y: 1.9, z: -0.85, sx: 2.4, sy: 2.85, sz: 2.45, tone: 'dark' },
  { x: 7.25, y: 1.45, z: -1.5, sx: 2.6, sy: 2.35, sz: 2.35, tone: 'light' },
  // Heavy lintel arch stones overhead
  { x: -1.9, y: 3.65, z: -0.1, sx: 1.75, sy: 1.15, sz: 1.95, tone: 'light' },
  { x: 0.0, y: 4.15, z: -0.15, sx: 2.35, sy: 1.25, sz: 2.15, tone: 'main' },
  { x: 1.95, y: 3.7, z: -0.1, sx: 1.75, sy: 1.15, sz: 1.95, tone: 'light' },
  // Towering mountain peak tiers behind the arch
  { x: 0.0, y: 4.8, z: -3.4, sx: 5.4, sy: 4.6, sz: 4.2, tone: 'dark' },
  { x: -3.8, y: 4.2, z: -3.5, sx: 4.2, sy: 4.1, sz: 3.8, tone: 'main' },
  { x: 3.9, y: 4.35, z: -3.4, sx: 4.3, sy: 4.25, sz: 3.85, tone: 'main' },
  { x: -1.2, y: 7.6, z: -4.1, sx: 3.4, sy: 3.1, sz: 3.1, tone: 'main' },
  { x: 1.95, y: 7.1, z: -3.85, sx: 2.95, sy: 2.8, sz: 2.85, tone: 'light' },
  { x: 0.25, y: 8.95, z: -4.2, sx: 2.35, sy: 2.15, sz: 2.25, tone: 'main' },
] as const;

export const ZUKO_FLANK_BOULDERS = [
  { x: -10.5, z: -24.5, sx: 1.8, sy: 1.1, sz: 1.4 },
  { x: 9.8, z: -24.2, sx: 1.5, sy: 0.95, sz: 1.2 },
] as const;

export const TOTORO_POS = { x: 2.0, z: 59.0 } as const;

export const COFFEE_CUP = {
  x: -13.2,
  z: 9.8,
  patioRadius: 2.9,
  saucerRadius: 2.15,
  outerRadius: 1.48,
  innerRadius: 1.28,
  height: 3.10,
  coffeeLevelOffset: 2.55,
} as const;

export const LAPTOP_POS = {
  x: -15.4,
  z: -2.2,
  patioRadius: 7.8,
  rotationY: 0.54,
  width: 11.4,
  depth: 7.5,
} as const;

export const SURFBOARD_POS = {
  x: 18.5,
  z: 2.5,
} as const;

export const BEACH_PROPS = {
  chair: { x: 16.2, z: -1.5, rotationY: Math.PI * 0.58 },
  umbrella: { x: 15.2, z: -3.2 },
  towel: { x: 16.5, z: 0.5, rotationY: -0.22 },
  palms: [
    { x: 13.5, z: 10.5, scale: 1.05, lean: 0.25 },
    { x: 14.8, z: -9.8, scale: 0.96, lean: -0.18 },
    { x: 17.5, z: -11.5, scale: 1.12, lean: 0.12 },
  ],
} as const;

export const SHARK_PATROL = {
  x: 29.8,
  z: -8.5,
  rx: 3.0,
  rz: 8.2,
  tilt: -0.38,
} as const;

export const SHARK_CATCH_POS = {
  x: 30.8,
  y: 2.2,
  z: -5.2,
} as const;

export const LANDMARKS = {
  tee: TEE_POS,
  green: GREEN_CENTER,
  hole: HOLE_POS,
  bunker: BUNKER_POS,
  coffee: COFFEE_CUP,
  laptop: LAPTOP_POS,
  surfboard: SURFBOARD_POS,
} as const;

// Smooth mathematical helpers
function clamp01(t: number): number {
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function ellipseDist(x: number, z: number, cx: number, cz: number, rx: number, rz: number): number {
  const dx = (x - cx) / rx;
  const dz = (z - cz) / rz;
  return Math.sqrt(dx * dx + dz * dz);
}

/** Smooth signed radial distance from the island edge (0 at rough shoreline). */
export function getIslandMask(x: number, z: number): number {
  // Slight organic coastline wobble using layered sines
  const angle = Math.atan2(z, x);
  const wobble =
    0.055 * Math.sin(angle * 3.0 + 0.6) +
    0.04 * Math.cos(angle * 5.0 - 0.9) +
    0.025 * Math.sin(angle * 2.0 + 1.4);

  // Main island stretched east for the beach and north-south for the Par 3
  const base = ellipseDist(x, z, -0.5, -1.5, 25.5, 27.5);
  // Subtle beach cove push on the east side
  const beachExtend = smoothstep(4, 24, x) * smoothstep(18, -14, Math.abs(z - 1)) * 0.11;
  // Slightly wider west patio lobe for coffee mug & laptop
  const westExtend = smoothstep(-2, -20, x) * smoothstep(20, 0, Math.abs(z - 3)) * 0.13;
  // Northern peninsula extension making room behind the green for Zuko's mountainous cave
  const northCaveExtend =
    smoothstep(-10.0, -34.0, z) * smoothstep(20.0, 4.0, Math.abs(x - 0.5)) * 0.44;

  return 1.0 - (base - wobble - beachExtend - westExtend - northCaveExtend);
}

/** Distance to the centerline fairway spline between tee and green. */
export function getFairwayFactor(x: number, z: number): number {
  // Gentle S-curve along Z from 15 to -13
  const t = clamp01((15 - z) / 28);
  const centerX = Math.sin(t * Math.PI) * 1.4;
  const halfWidth = mix(4.6, 5.8, smoothstep(0.0, 0.8, t));
  const dx = Math.abs(x - centerX);
  const insideZ = smoothstep(16.8, 13.8, z) * smoothstep(-16.0, -11.5, z);
  const insideX = 1.0 - smoothstep(halfWidth - 1.2, halfWidth + 1.0, dx);
  return insideX * insideZ;
}

export function getGreenNormalizedDist(x: number, z: number): number {
  const angle = Math.atan2(z - GREEN_CENTER.z, x - GREEN_CENTER.x);
  const organic = 1.0 + 0.08 * Math.sin(angle * 2 + 0.4) + 0.05 * Math.cos(angle * 3 - 0.8);
  return ellipseDist(
    x,
    z,
    GREEN_CENTER.x,
    GREEN_CENTER.z,
    GREEN_CENTER.rx * organic,
    GREEN_CENTER.rz * organic
  );
}

export function getGreenFactor(x: number, z: number): number {
  const d = getGreenNormalizedDist(x, z);
  return 1.0 - smoothstep(0.84, 1.04, d);
}

export function getBunkerNormalizedDist(x: number, z: number): number {
  const angle = Math.atan2(z - BUNKER_POS.z, x - BUNKER_POS.x);
  const organic = 1.0 + 0.12 * Math.sin(angle * 3 + 1.1);
  return ellipseDist(
    x,
    z,
    BUNKER_POS.x,
    BUNKER_POS.z,
    BUNKER_POS.rx * organic,
    BUNKER_POS.rz * organic
  );
}

export function getBunkerFactor(x: number, z: number): number {
  const d = getBunkerNormalizedDist(x, z);
  return 1.0 - smoothstep(0.76, 1.0, d);
}

export function getTeeFactor(x: number, z: number): number {
  const d = Math.hypot(x - TEE_POS.x, z - TEE_POS.z);
  return 1.0 - smoothstep(2.9, 3.6, d);
}

export function getCoffeePatioFactor(x: number, z: number): number {
  const d = Math.hypot(x - COFFEE_CUP.x, z - COFFEE_CUP.z);
  return 1.0 - smoothstep(COFFEE_CUP.patioRadius - 0.9, COFFEE_CUP.patioRadius + 0.6, d);
}

export function getLaptopPatioFactor(x: number, z: number): number {
  const d = Math.hypot(x - LAPTOP_POS.x, z - LAPTOP_POS.z);
  return 1.0 - smoothstep(LAPTOP_POS.patioRadius - 0.9, LAPTOP_POS.patioRadius + 0.6, d);
}

export function getBeachFactor(x: number, z: number): number {
  const eastRamp = smoothstep(9.8, 14.2, x);
  const zBand = smoothstep(19.5, 13.5, z) * smoothstep(-16.5, -10.5, z);
  return eastRamp * zBand;
}

/**
 * Exact island elevation in meters at world (x, z). Sea level is 0.0.
 */
export function getTerrainHeight(x: number, z: number): number {
  const mask = getIslandMask(x, z);

  // Smooth drop into seabed outside shoreline
  if (mask < -0.45) {
    return -3.2;
  }

  // Base island dome rising out of sea level
  const landRise = smoothstep(-0.08, 0.14, mask);
  let h = mix(-3.0, 1.68, smoothstep(-0.35, 0.18, mask));

  // Gentle organic rolling hills across the island
  const roll =
    0.26 * Math.sin(x * 0.11 + 0.5) * Math.cos(z * 0.10 - 0.4) +
    0.15 * Math.cos(x * 0.21 - z * 0.16);
  h += roll * landRise;

  // Scenic north bluff rising gently toward Zuko's cave mountain behind the green
  const bluffFactor =
    smoothstep(-19.5, -31.5, z) *
    smoothstep(18.0, 5.0, Math.abs(x - 0.5)) *
    smoothstep(-0.02, 0.18, mask);
  h += bluffFactor * 1.65;

  // Flat-ish grassy clearing apron between the green and Zuko's cave mouth
  const clearingZ = smoothstep(-20.8, -23.0, z) * smoothstep(-32.2, -29.6, z);
  const clearingX = smoothstep(10.8, 6.2, Math.abs(x - ZUKO_CAVE.x));
  h = mix(h, 2.22, clearingZ * clearingX * 0.88);

  // Subtle elevated base mound behind cave entrance for rocky mountain seat
  const mountainPad = smoothstep(-30.5, -34.5, z) * smoothstep(12.5, 4.5, Math.abs(x - ZUKO_CAVE.x));
  h += mountainPad * 0.85 * smoothstep(-0.02, 0.18, mask);

  // Gentle dip down the mid-fairway so the shot reads like an elevated tee
  const midFairwayDip =
    Math.exp(-Math.pow((z - 3.5) / 8.5, 2)) *
    Math.exp(-Math.pow(x / 8.0, 2));
  h -= midFairwayDip * 0.48;

  // East coastal beach slope down into shallow turquoise water
  const beachBand = smoothstep(9.0, 13.5, x) * smoothstep(20.0, 13.0, z) * smoothstep(-17.0, -10.0, z);
  const beachSlope = mix(1.45, 0.18, smoothstep(11.5, 22.8, x));
  const shallowDrop = smoothstep(22.5, 26.2, x) * 1.45;
  h = mix(h, beachSlope - shallowDrop, beachBand * 0.92);

  // Expressive Par 3 green: right-side collection ridge funnels left to cup, left false-edge feeds bunker
  const greenBlend = getGreenFactor(x, z);
  const greenD = ellipseDist(x, z, GREEN_CENTER.x, GREEN_CENTER.z, GREEN_CENTER.rx, GREEN_CENTER.rz);
  const holeDist = Math.hypot(x - HOLE_POS.x, z - HOLE_POS.z);
  const rightRidge =
    0.78 *
    Math.exp(-Math.pow((x - 5.4) / 2.35, 2) - Math.pow((z + 16.4) / 4.2, 2)) *
    smoothstep(1.3, 3.0, holeDist);
  // Subtle flat-bottomed gathering bowl: gentle inward break on the 0.8–5.0m shoulder
  // with a calm pad right around the pin so misses settle nearby instead of draining in.
  const cupBowl = -(1.0 - smoothstep(0.8, 5.0, holeDist)) * 0.12;
  const leftFunnel =
    -0.46 *
    smoothstep(-2.4, -6.2, x) *
    smoothstep(-21.2, -15.2, z) *
    smoothstep(-8.8, -12.2, z);
  const greenElevation =
    2.02 +
    0.08 * Math.sin(x * 0.25) * Math.cos(z * 0.22) * smoothstep(0.6, 2.5, holeDist) +
    cupBowl +
    rightRidge +
    leftFunnel +
    smoothstep(0.78, 1.05, greenD) * 0.05;
  const ridgeShoulder =
    rightRidge * 0.55 * (1.0 - greenBlend) * smoothstep(1.45, 0.9, greenD);
  const funnelShoulder =
    leftFunnel * (1.0 - greenBlend) * smoothstep(1.4, 0.9, greenD);
  h = mix(h, greenElevation, greenBlend) + ridgeShoulder + funnelShoulder;

  // Deeply sculpted concave greenside sand bunker with subtle raised grass lip berm
  // (suppress the berm on the green-facing east side so left false-edge shots funnel straight in)
  const bunkerD = getBunkerNormalizedDist(x, z);
  if (bunkerD < 1.02) {
    const bowl = Math.pow(clamp01(1.0 - bunkerD * bunkerD), 0.78);
    h -= bowl * 1.12;
  }
  if (bunkerD >= 0.88 && bunkerD < 1.38) {
    const eastGap =
      1.0 -
      smoothstep(BUNKER_POS.x + 1.0, BUNKER_POS.x + 2.8, x) *
        smoothstep(-16.8, -13.2, z);
    h += Math.exp(-Math.pow((bunkerD - 1.07) / 0.14, 2)) * 0.16 * eastGap;
  }

  // Flat tee box plateau (elevated slightly so view down the fairway feels great)
  const teeBlend = getTeeFactor(x, z);
  h = mix(h, 2.24, teeBlend);

  // Flat cafe patio pad under the giant coffee cup
  const coffeeBlend = getCoffeePatioFactor(x, z);
  h = mix(h, 2.1, coffeeBlend);

  // Flat scenic overlook deck under the MacBook station
  const laptopBlend = getLaptopPatioFactor(x, z);
  h = mix(h, 2.5, laptopBlend);

  // Softly pull outer ocean ring back under sea level so cliffs never poke out
  const outerDrop = smoothstep(0.04, -0.22, mask);
  if (outerDrop > 0) {
    h = mix(h, -2.6, outerDrop);
  }

  return h;
}

/** Finite-difference surface normal pointing upward from terrain heightmap. */
export function getTerrainNormal(
  x: number,
  z: number,
  out = { x: 0, y: 1, z: 0 }
): { x: number; y: number; z: number } {
  const eps = 0.25;
  const hL = getTerrainHeight(x - eps, z);
  const hR = getTerrainHeight(x + eps, z);
  const hD = getTerrainHeight(x, z - eps);
  const hU = getTerrainHeight(x, z + eps);
  const nx = hL - hR;
  const ny = 2.0 * eps;
  const nz = hD - hU;
  const len = Math.hypot(nx, ny, nz) || 1;
  out.x = nx / len;
  out.y = ny / len;
  out.z = nz / len;
  return out;
}

/** Exact surface classification used by both vertex coloring and ball physics. */
export function getSurfaceType(x: number, z: number): SurfaceType {
  const h = getTerrainHeight(x, z);
  if (h <= SEA_LEVEL + 0.04) return 'ocean';

  if (getTeeFactor(x, z) > 0.52) return 'tee';
  if (getCoffeePatioFactor(x, z) > 0.55) return 'patio';
  if (getLaptopPatioFactor(x, z) > 0.55) return 'patio';
  if (getBunkerNormalizedDist(x, z) < 0.99) return 'bunker';
  if (getGreenFactor(x, z) > 0.45) return 'green';
  if (getBeachFactor(x, z) > 0.45 && x > 11.4) return 'beach';
  if (getFairwayFactor(x, z) > 0.46) return 'fairway';
  if (h < 0.56) return 'beach';

  return 'rough';
}

export function getDistanceToPin(x: number, z: number): number {
  return Math.hypot(x - HOLE_POS.x, z - HOLE_POS.z);
}

export function isOverBeachWater(x: number, z: number): boolean {
  return x > 21.5 && z > -24.0 && z < 20.0 && getTerrainHeight(x, z) <= SEA_LEVEL + 0.05;
}
