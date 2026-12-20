import * as THREE from 'three';
import {
  BUNKER_POS,
  COFFEE_CUP,
  GREEN_CENTER,
  HOLE_POS,
  ISLAND_WORLD_SIZE,
  LAPTOP_POS,
  SEA_LEVEL,
  TEE_POS,
  getBeachFactor,
  getBunkerNormalizedDist,
  getCoffeePatioFactor,
  getFairwayFactor,
  getGreenFactor,
  getGreenNormalizedDist,
  getIslandMask,
  getLaptopPatioFactor,
  getSurfaceType,
  getTeeFactor,
  getTerrainHeight,
  getTerrainNormal,
} from './terrainMath';
import {
  addGlowOutline,
  addInkOutline,
  createGlowOutlineRig,
  createToonMaterial,
  updateGlowOutlineRig,
  type GlowOutlineRig,
} from './toonMaterials';

export interface TerrainWorldHandle {
  group: THREE.Group;
  flagGroup: THREE.Group;
  update: (dt: number, elapsed: number, showHints?: boolean) => void;
  triggerFlagCelebration: () => void;
  setFlagHighlight: (active: boolean) => void;
  setEnvironment: (golden: number, windSpeedFactor: number, windAngleRad: number) => void;
}

const SUN_DIR = new THREE.Vector3(0.55, 0.72, 0.42).normalize();

/** Deterministic PRNG (mulberry32) so foliage and props never shift across reloads. */
function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp01(t: number): number {
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** Smooth layered value-like trig noise for terrain color & sand variation. */
function organicNoise(x: number, z: number): number {
  return (
    0.5 +
    0.25 * Math.sin(x * 0.37 + z * 0.23) +
    0.15 * Math.cos(x * 0.61 - z * 0.47 + 1.2) +
    0.1 * Math.sin(x * 1.15 + z * 0.93 - 0.5)
  );
}

interface TreeSpot {
  x: number;
  z: number;
  type: 'broadleaf' | 'cypress';
  scale: number;
  yaw: number;
}

const TREE_SPOTS: TreeSpot[] = [
  // North bluff framing Zuko's mountainous cave behind the green
  { x: -11.8, z: -21.8, type: 'broadleaf', scale: 1.12, yaw: 0.4 },
  { x: -9.5, z: -28.5, type: 'cypress', scale: 1.2, yaw: 1.2 },
  { x: 9.8, z: -28.2, type: 'broadleaf', scale: 1.2, yaw: 2.1 },
  { x: 12.2, z: -21.4, type: 'cypress', scale: 1.1, yaw: 0.8 },
  { x: 13.0, z: -16.8, type: 'broadleaf', scale: 0.94, yaw: 3.4 },
  // West & northwest rim behind coffee mug and laptop overlook
  { x: -15.6, z: -13.2, type: 'broadleaf', scale: 1.04, yaw: 1.9 },
  { x: -21.0, z: 5.2, type: 'broadleaf', scale: 1.08, yaw: 4.2 },
  { x: -18.6, z: 13.8, type: 'cypress', scale: 1.02, yaw: 2.7 },
];

interface BoulderSpot {
  x: number;
  z: number;
  sx: number;
  sy: number;
  sz: number;
  yaw: number;
  moss: boolean;
  shore?: boolean;
}

const BOULDER_SPOTS: BoulderSpot[] = [
  // North cliff edge flanking Zuko's cave mountain
  { x: -10.5, z: -24.5, sx: 1.8, sy: 1.1, sz: 1.4, yaw: 0.3, moss: true },
  { x: 9.8, z: -24.2, sx: 1.5, sy: 0.95, sz: 1.2, yaw: 2.4, moss: true },
  { x: -12.6, z: -17.8, sx: 1.45, sy: 0.9, sz: 1.25, yaw: 0.9, moss: true },
  // West rim & cliff accents
  { x: -20.8, z: -6.8, sx: 1.7, sy: 1.15, sz: 1.4, yaw: 2.1, moss: true },
  { x: -18.5, z: 7.2, sx: 1.35, sy: 0.85, sz: 1.15, yaw: 4.0, moss: true },
  { x: -14.2, z: 16.5, sx: 1.4, sy: 0.9, sz: 1.2, yaw: 1.1, moss: true },
  { x: -6.8, z: 22.0, sx: 1.15, sy: 0.72, sz: 0.95, yaw: 3.1, moss: true },
  // Half-submerged shoreline boulders
  { x: -16.5, z: -33.5, sx: 2.3, sy: 1.45, sz: 1.9, yaw: 0.6, moss: false, shore: true },
  { x: 16.8, z: -28.5, sx: 2.1, sy: 1.35, sz: 1.7, yaw: 2.8, moss: false, shore: true },
  { x: -27.8, z: 1.4, sx: 2.2, sy: 1.3, sz: 1.8, yaw: 1.4, moss: false, shore: true },
  { x: 18.0, z: 17.6, sx: 1.85, sy: 1.1, sz: 1.55, yaw: 3.7, moss: false, shore: true },
  { x: 5.8, z: 24.4, sx: 1.95, sy: 1.15, sz: 1.6, yaw: 0.9, moss: false, shore: true },
];

// ---------------------------------------------------------------------------
// 1. Island Terrain Mesh
// ---------------------------------------------------------------------------
function createIslandTerrainMesh(): THREE.Mesh {
  const segments = 116;
  const geo = new THREE.PlaneGeometry(ISLAND_WORLD_SIZE, ISLAND_WORLD_SIZE, segments, segments);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const count = pos.count;

  // Displace Y from exact heightmap (tuck coarse terrain slightly below sculpted bunker & green cuts)
  for (let i = 0; i < count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    let y = getTerrainHeight(x, z);
    const bd = getBunkerNormalizedDist(x, z);
    if (bd < 1.03) {
      y -= smoothstep(1.03, 0.80, bd) * 0.42;
    } else {
      const gd = getGreenNormalizedDist(x, z);
      if (gd < 1.03) {
        y -= smoothstep(1.03, 0.92, gd) * 0.04;
      }
    }
    pos.setY(i, y);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();

  const normals = geo.attributes.normal as THREE.BufferAttribute;
  const colors = new Float32Array(count * 3);

  // Palette constants (Three.Color auto-converts sRGB hex to linear working space)
  const colRough = new THREE.Color('#78B744');
  const colRoughWarm = new THREE.Color('#92C54C');
  const colFairwayA = new THREE.Color('#71CC57');
  const colFairwayB = new THREE.Color('#62BE4C');
  const colFringe = new THREE.Color('#42A347');
  const colTee = new THREE.Color('#69C95A');
  const colTeeBorder = new THREE.Color('#4D9E43');
  const colSand = new THREE.Color('#F4DA9C');
  const colWetSand = new THREE.Color('#CBB07C');
  const colBunkerLip = new THREE.Color('#D6B87A');
  const colPatio = new THREE.Color('#D8C8AE');
  const colPatioEdge = new THREE.Color('#B9A589');
  const colCliff = new THREE.Color('#8E8A7E');
  const colCliffDark = new THREE.Color('#767267');

  const work = new THREE.Color();
  const target = new THREE.Color();

  for (let i = 0; i < count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ny = normals.getY(i);

    const n = organicNoise(x, z);

    // Base: sunlit rough meadow
    work.copy(colRough).lerp(colRoughWarm, smoothstep(0.32, 0.78, n) * 0.55);

    // Fairway with diagonal mowed stripes
    const fairwayF = getFairwayFactor(x, z);
    if (fairwayF > 0.001) {
      const diagStripe = Math.sin((x * 0.85 + z * 0.45) * 1.45);
      const crossStripe = Math.sin((x * 0.35 - z * 0.9) * 1.15);
      const stripeMix = smoothstep(-0.35, 0.35, diagStripe * 0.75 + crossStripe * 0.25);
      target.copy(colFairwayA).lerp(colFairwayB, stripeMix);
      work.lerp(target, fairwayF);
    }

    // Blend underlying terrain softly toward fringe collar hue around the outer green skirt
    const greenD = getGreenNormalizedDist(x, z);
    if (greenD < 1.14) {
      const skirtBlend = smoothstep(1.14, 0.95, greenD);
      work.lerp(colFringe, skirtBlend * 0.85);
    }

    // Tee box with crisp slightly darker border ring
    const teeF = getTeeFactor(x, z);
    if (teeF > 0.001) {
      const borderBand = smoothstep(0.14, 0.44, teeF) * (1.0 - smoothstep(0.54, 0.8, teeF));
      work.lerp(colTee, smoothstep(0.25, 0.65, teeF));
      work.lerp(colTeeBorder, borderBand * 0.72);
    }

    // Natural sandstone/gravel patios under giant coffee cup & laptop
    const patioF = Math.max(getCoffeePatioFactor(x, z), getLaptopPatioFactor(x, z));
    if (patioF > 0.001) {
      target.copy(colPatio).lerp(colPatioEdge, smoothstep(0.25, 0.85, 1.0 - n) * 0.32);
      const edgeRing = smoothstep(0.16, 0.45, patioF) * (1.0 - smoothstep(0.58, 0.86, patioF));
      work.lerp(target, smoothstep(0.2, 0.68, patioF));
      work.lerp(colPatioEdge, edgeRing * 0.6);
    }

    // East beach & low coastline sand
    const beachF = getBeachFactor(x, z);
    const lowSandF = 1.0 - smoothstep(0.32, 0.86, y);
    const sandBlend = Math.max(beachF * smoothstep(9.5, 13.0, x), lowSandF);
    if (sandBlend > 0.001) {
      target.copy(colSand);
      // Slight subtle golden ripple variation
      target.lerp(colBunkerLip, smoothstep(0.65, 0.92, Math.sin(x * 1.1 + z * 0.4) * 0.5 + 0.5) * 0.14);
      // Cooler wet sand near sea level
      const wetF = 1.0 - smoothstep(SEA_LEVEL - 0.05, SEA_LEVEL + 0.36, y);
      target.lerp(colWetSand, wetF * 0.85);
      work.lerp(target, clamp01(sandBlend));
    }

    // Underlying terrain stays crisp grass up to the bunker rim; only tint sand deep inside
    // (the dedicated high-res concave sand dish + overhanging turf lip renders the sharp edge)
    const bunkerD = getBunkerNormalizedDist(x, z);
    if (bunkerD < 0.88) {
      work.lerp(colSand, smoothstep(0.88, 0.72, bunkerD));
    }

    // Warm coastal limestone on rocky bluffs / steep slopes (skip steep concave bunker walls!)
    if (ny < 0.88 && y > 0.15 && bunkerD > 1.28) {
      const slopeMask = smoothstep(0.88, 0.66, ny);
      const strata = smoothstep(-0.6, 0.6, Math.sin(y * 5.2 + n * 2.2));
      target.copy(colCliffDark).lerp(colCliff, strata * 0.72 + 0.28);
      work.lerp(target, slopeMask * 0.92);
    }

    // Subtle cool seabed darkening below water
    if (y < SEA_LEVEL - 0.15) {
      const depthF = smoothstep(SEA_LEVEL - 0.15, -2.4, y);
      work.lerp(colWetSand, 0.5);
      work.multiplyScalar(1.0 - depthF * 0.28);
    }

    colors[i * 3 + 0] = work.r;
    colors[i * 3 + 1] = work.g;
    colors[i * 3 + 2] = work.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = createToonMaterial(0xffffff, {
    steps: 4,
    vertexColors: true,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'island_terrain';
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return mesh;
}

// ---------------------------------------------------------------------------
// 2. Recessed Hole Cup & Waving Flagstick
// ---------------------------------------------------------------------------
interface FlagRig {
  flagGroup: THREE.Group;
  stickPivot: THREE.Group;
  finialPivot: THREE.Group;
  pennant: THREE.Mesh;
  pennantGeo: THREE.PlaneGeometry;
  pennantBasePos: Float32Array;
  pennantLength: number;
  celebrationTimer: number;
  glowRig: GlowOutlineRig;
}

function createPennantTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Vibrant coral-red flag fill
    ctx.fillStyle = '#EE5D4C';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Subtle sunlit top stripe & deeper bottom band
    ctx.fillStyle = '#F77966';
    ctx.fillRect(0, 0, canvas.width, 46);
    ctx.fillStyle = '#D9493B';
    ctx.fillRect(0, canvas.height - 46, canvas.width, 46);

    // Crisp cream hoist trim
    ctx.fillStyle = '#FFF7E8';
    ctx.fillRect(0, 0, 26, canvas.height);

    // Bold stylized "1" on the hoist half
    ctx.fillStyle = '#FFF9EE';
    ctx.beginPath();
    ctx.arc(132, 128, 60, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#D9493B';
    ctx.font = 'bold 88px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('1', 132, 134);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createCupInteriorTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(54, 48, 8, 64, 64, 62);
    grad.addColorStop(0, '#0E1712');
    grad.addColorStop(0.68, '#16231C');
    grad.addColorStop(0.88, '#2C3D33');
    grad.addColorStop(1, '#16231C');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createFlagAndCup(): FlagRig {
  const flagGroup = new THREE.Group();
  flagGroup.name = 'hole_flag_group';

  const holeY = getTerrainHeight(HOLE_POS.x, HOLE_POS.z);
  flagGroup.position.set(HOLE_POS.x, holeY + 0.018, HOLE_POS.z);

  const cupR = HOLE_POS.cupRadius;

  // Dark recessed cup floor/interior disc with crisp radial shadow illusion
  const cupDiscMat = new THREE.MeshBasicMaterial({
    map: createCupInteriorTexture(),
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const cupDisc = new THREE.Mesh(new THREE.CircleGeometry(cupR - 0.025, 28), cupDiscMat);
  cupDisc.rotation.x = -Math.PI / 2;
  cupDisc.position.y = 0.022;
  cupDisc.name = 'hole_cup_interior';
  cupDisc.userData.interactable = 'flag';
  flagGroup.add(cupDisc);

  // Dark recessed sleeve wall just inside white rim
  const innerWallMat = new THREE.MeshBasicMaterial({ color: 0x16231c, side: THREE.BackSide });
  const innerWall = new THREE.Mesh(new THREE.CylinderGeometry(cupR - 0.02, cupR - 0.02, 0.14, 24, 1, true), innerWallMat);
  innerWall.position.y = -0.02;
  innerWall.userData.interactable = 'flag';
  flagGroup.add(innerWall);

  // Shared 4-layer feathered BackSide glow rig for pulsing 3D outline on flag & cup (Free Look only)
  const glowRig = createGlowOutlineRig(0xffe252);

  // Crisp white cup liner rim flush with green terrain height
  const rimMat = createToonMaterial(0xfbfaf4, { steps: 3 });
  const rim = new THREE.Mesh(new THREE.TorusGeometry(cupR, 0.036, 10, 32), rimMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.025;
  rim.name = 'hole_cup_rim';
  rim.castShadow = false;
  rim.receiveShadow = true;
  rim.userData.interactable = 'flag';
  addGlowOutline(rim, glowRig, 0.15);
  flagGroup.add(rim);

  // Slight dark green grass cut border around the rim for extra clarity
  const cutRing = new THREE.Mesh(
    new THREE.RingGeometry(cupR + 0.015, cupR + 0.09, 32),
    new THREE.MeshBasicMaterial({
      color: 0x357e34,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    })
  );
  cutRing.rotation.x = -Math.PI / 2;
  cutRing.position.y = 0.018;
  flagGroup.add(cutRing);

  // Pivot for subtle celebratory wobble on flagstick
  const stickPivot = new THREE.Group();
  stickPivot.name = 'flagstick_pivot';
  flagGroup.add(stickPivot);

  // Ferrule collar at base
  const ferrule = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.072, 0.18, 12),
    createToonMaterial(0x3a433d, { steps: 3 })
  );
  ferrule.position.y = 0.09;
  ferrule.userData.interactable = 'flag';
  stickPivot.add(ferrule);

  // Slender cream fiberglass flagstick rising 3.3m
  const stickHeight = 3.3;
  const stickMat = createToonMaterial(0xfbf5e6, { steps: 3 });
  const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, stickHeight, 12), stickMat);
  stick.position.y = stickHeight * 0.5;
  stick.name = 'flagstick';
  stick.castShadow = true;
  stick.receiveShadow = false;
  stick.userData.interactable = 'flag';
  const stickOutline = new THREE.Mesh(
    stick.geometry,
    new THREE.MeshBasicMaterial({ color: 0x24302a, side: THREE.BackSide })
  );
  stickOutline.scale.set(1.26, 1.0, 1.26);
  stickOutline.userData.interactable = 'flag';
  stick.add(stickOutline);
  addGlowOutline(stick, glowRig, [0.095, 0.08, 0.095]);
  stickPivot.add(stick);

  // Subtle coral racing stripe near top of flagstick
  const stripe = new THREE.Mesh(
    new THREE.CylinderGeometry(0.033, 0.034, 0.18, 12),
    createToonMaterial(0xee5d4c, { steps: 3 })
  );
  stripe.position.y = 2.42;
  stripe.userData.interactable = 'flag';
  stickPivot.add(stripe);

  // Golden finial ball inside hop pivot
  const finialPivot = new THREE.Group();
  finialPivot.position.y = stickHeight + 0.05;
  stickPivot.add(finialPivot);

  const finial = new THREE.Mesh(
    new THREE.SphereGeometry(0.092, 14, 10),
    createToonMaterial(0xf7c942, { steps: 3 })
  );
  finial.name = 'flag_finial';
  finial.castShadow = true;
  finial.userData.interactable = 'flag';
  addInkOutline(finial, 1.16);
  addGlowOutline(finial, glowRig, 0.21);
  finialPivot.add(finial);

  // Waving triangular coral-red pennant (subdivided along X, enlarged for clear tee-box wind reads)
  const pennantLength = 1.56;
  const pennantHeight = 0.90;
  const pennantGeo = new THREE.PlaneGeometry(pennantLength, pennantHeight, 14, 4);
  const pPos = pennantGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pPos.count; i++) {
    const rawX = pPos.getX(i) + pennantLength * 0.5; // [0, pennantLength]
    const rawY = pPos.getY(i);
    const t = rawX / pennantLength;
    const taper = 1.0 - t * 0.94;
    pPos.setX(i, rawX);
    pPos.setY(i, rawY * taper);
  }
  pPos.needsUpdate = true;
  pennantGeo.computeVertexNormals();

  const pennantBasePos = new Float32Array(pPos.array as Float32Array);

  const pennantMat = createToonMaterial(0xffffff, {
    steps: 3,
    map: createPennantTexture(),
    side: THREE.DoubleSide,
  });
  const pennant = new THREE.Mesh(pennantGeo, pennantMat);
  pennant.position.set(0.032, stickHeight - 0.42, 0);
  pennant.rotation.y = 0.25;
  pennant.name = 'flag_pennant';
  pennant.castShadow = true;
  pennant.userData.interactable = 'flag';
  stickPivot.add(pennant);

  // Generous invisible click hitbox wrapping cup & flagstick
  const hitbox = new THREE.Mesh(
    new THREE.CylinderGeometry(0.68, 0.56, 3.6, 12),
    new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
    })
  );
  hitbox.position.y = 1.8;
  hitbox.name = 'flag_hitbox';
  hitbox.userData.interactable = 'flag';
  flagGroup.add(hitbox);

  return {
    flagGroup,
    stickPivot,
    finialPivot,
    pennant,
    pennantGeo,
    pennantBasePos,
    pennantLength,
    celebrationTimer: 0,
    glowRig,
  };
}

// ---------------------------------------------------------------------------
// 3. Tee Box Details & Par 3 Wooden Sign
// ---------------------------------------------------------------------------
function createSignBoardTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 320;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Warm cream parchment board
    ctx.fillStyle = '#FBF3DE';
    ctx.fillRect(0, 0, 512, 320);

    // Subtle inset grass-green border
    ctx.strokeStyle = '#335E3A';
    ctx.lineWidth = 14;
    ctx.strokeRect(18, 18, 476, 284);

    // Thin warm gold accent border
    ctx.strokeStyle = '#D99F45';
    ctx.lineWidth = 4;
    ctx.strokeRect(32, 32, 448, 256);

    // Header pill badge
    ctx.fillStyle = '#335E3A';
    ctx.beginPath();
    ctx.roundRect(146, 54, 220, 58, 29);
    ctx.fill();

    // Mini pennant icon inside pill
    ctx.strokeStyle = '#FFF9EE';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(182, 96);
    ctx.lineTo(182, 68);
    ctx.stroke();
    ctx.fillStyle = '#EE5D4C';
    ctx.beginPath();
    ctx.moveTo(184, 68);
    ctx.lineTo(212, 76);
    ctx.lineTo(184, 86);
    ctx.closePath();
    ctx.fill();

    // "HOLE 1"
    ctx.fillStyle = '#FFF9EE';
    ctx.font = '800 34px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('HOLE 1', 274, 84);

    // "PAR 3 · 38 YDS"
    ctx.fillStyle = '#243628';
    ctx.font = '900 50px system-ui, -apple-system, sans-serif';
    ctx.fillText('PAR 3 · 38 YDS', 256, 174);

    // Divider line
    ctx.strokeStyle = '#D8C7A4';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(92, 214);
    ctx.lineTo(420, 214);
    ctx.stroke();

    // "60° LOB WEDGE"
    ctx.fillStyle = '#C94B3D';
    ctx.font = '800 31px system-ui, -apple-system, sans-serif';
    ctx.fillText('60° LOB WEDGE', 256, 252);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createTeeDetails(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'tee_details';

  const markerCapMat = createToonMaterial(0xfffaf0, { steps: 3 });
  const markerBandMat = createToonMaterial(0xee5d4c, { steps: 3 });
  const markerPegMat = createToonMaterial(0x7c5739, { steps: 3 });

  const capGeo = new THREE.SphereGeometry(0.145, 14, 10);
  capGeo.scale(1.0, 0.72, 1.0);
  const bandGeo = new THREE.TorusGeometry(0.14, 0.018, 6, 16);
  const pegGeo = new THREE.CylinderGeometry(0.032, 0.025, 0.14, 8);

  // Place tee markers legally IN FRONT of the golfer & golf ball (north along -Z)
  const teeOffsets = [-1.65, 1.65];
  for (let i = 0; i < teeOffsets.length; i++) {
    const mx = TEE_POS.x + teeOffsets[i];
    const mz = TEE_POS.z - 0.92;
    const my = getTerrainHeight(mx, mz);

    const marker = new THREE.Group();
    marker.name = `tee_marker_${i}`;
    marker.position.set(mx, my, mz);

    const peg = new THREE.Mesh(pegGeo, markerPegMat);
    peg.position.y = 0.04;
    marker.add(peg);

    const cap = new THREE.Mesh(capGeo, markerCapMat);
    cap.position.y = 0.14;
    cap.castShadow = true;
    addInkOutline(cap, 1.12);
    marker.add(cap);

    const band = new THREE.Mesh(bandGeo, markerBandMat);
    band.rotation.x = Math.PI / 2;
    band.position.y = 0.135;
    marker.add(band);

    group.add(marker);
  }

  // Charming wooden Par 3 course sign tucked right of the tee box
  const sx = 4.35;
  const sz = 15.8;
  const sy = getTerrainHeight(sx, sz);

  const signGroup = new THREE.Group();
  signGroup.name = 'par3_course_sign';
  signGroup.position.set(sx, sy - 0.05, sz);
  // Angle toward the tee box & golfer camera
  signGroup.rotation.y = -0.44;

  const woodDark = createToonMaterial(0x6c482c, { steps: 3 });
  const woodMid = createToonMaterial(0x9a6d45, { steps: 3 });

  const postGeo = new THREE.CylinderGeometry(0.068, 0.078, 1.65, 8);
  const postL = new THREE.Mesh(postGeo, woodDark);
  postL.position.set(-0.62, 0.78, 0);
  postL.castShadow = true;
  addInkOutline(postL, 1.12);
  signGroup.add(postL);

  const postR = new THREE.Mesh(postGeo, woodDark);
  postR.position.set(0.62, 0.78, 0);
  postR.castShadow = true;
  addInkOutline(postR, 1.12);
  signGroup.add(postR);

  // Main wooden frame backing
  const frame = new THREE.Mesh(new THREE.BoxGeometry(1.68, 1.08, 0.11), woodMid);
  frame.position.set(0, 1.32, 0);
  frame.castShadow = true;
  frame.receiveShadow = true;
  addInkOutline(frame, 1.045);
  signGroup.add(frame);

  // Crisp front CanvasTexture board
  const boardFace = new THREE.Mesh(
    new THREE.PlaneGeometry(1.52, 0.94),
    createToonMaterial(0xffffff, { steps: 3, map: createSignBoardTexture() })
  );
  boardFace.position.set(0, 1.32, 0.062);
  boardFace.name = 'par3_sign_face';
  signGroup.add(boardFace);

  // Cute pitched cedar roof overhang
  const roofL = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.08, 0.24), woodDark);
  roofL.position.set(0, 1.9, 0.075);
  roofL.rotation.x = 0.42;
  roofL.castShadow = true;
  signGroup.add(roofL);

  const roofR = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.08, 0.24), woodDark);
  roofR.position.set(0, 1.9, -0.075);
  roofR.rotation.x = -0.42;
  roofR.castShadow = true;
  signGroup.add(roofR);

  const ridge = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.08, 0.08), woodDark);
  ridge.position.set(0, 1.95, 0);
  signGroup.add(ridge);

  // Little tuft bases around the tee sign
  const stoneMat = createToonMaterial(0x9a9588, { steps: 3 });
  const pebble = new THREE.Mesh(new THREE.DodecahedronGeometry(0.16, 0), stoneMat);
  pebble.position.set(-0.68, 0.08, 0.18);
  pebble.scale.set(1.2, 0.6, 0.95);
  signGroup.add(pebble);

  group.add(signGroup);
  return group;
}

// ---------------------------------------------------------------------------
// 4. Stylized BotW Ocean Shader
// ---------------------------------------------------------------------------
function createOcean(): {
  mesh: THREE.Mesh;
  uniforms: { uTime: { value: number }; uSunDir: { value: THREE.Vector3 }; uGolden: { value: number } };
} {
  // Polar radial disk with extra vertex density near the shoreline
  const rings = 50;
  const segs = 96;
  const maxRadius = 240;

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  // Center vertex
  positions.push(0, 0, 0);
  uvs.push(0.5, 0.5);

  for (let r = 1; r <= rings; r++) {
    const t = r / rings;
    // Concentrate rings near r = 14..45 (island coast)
    const radius = maxRadius * Math.pow(t, 1.72);
    for (let s = 0; s < segs; s++) {
      const ang = (s / segs) * Math.PI * 2;
      const x = Math.cos(ang) * radius;
      const z = Math.sin(ang) * radius;
      positions.push(x, 0, z);
      uvs.push(x / maxRadius * 0.5 + 0.5, z / maxRadius * 0.5 + 0.5);
    }
  }

  // Center fan
  for (let s = 0; s < segs; s++) {
    const next = (s + 1) % segs;
    indices.push(0, 1 + next, 1 + s);
  }

  // Rings
  for (let r = 1; r < rings; r++) {
    const prevStart = 1 + (r - 1) * segs;
    const currStart = 1 + r * segs;
    for (let s = 0; s < segs; s++) {
      const next = (s + 1) % segs;
      const a = prevStart + s;
      const b = prevStart + next;
      const c = currStart + s;
      const d = currStart + next;
      indices.push(a, b, d);
      indices.push(a, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const uniforms = {
    uTime: { value: 0 },
    uSunDir: { value: SUN_DIR.clone() },
    uGolden: { value: 0 },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWorldPos;
      varying float vWave;
      varying float vIslandMask;
      varying float vDistFromCenter;

      // Moved to vertex shader (~65% lighter ocean fragment cost on dense polar rings)
      float islandMask(vec2 p) {
        float angle = atan(p.y, p.x);
        float wobble =
          0.055 * sin(angle * 3.0 + 0.6) +
          0.04 * cos(angle * 5.0 - 0.9) +
          0.025 * sin(angle * 2.0 + 1.4);
        vec2 d = (p - vec2(-0.5, -1.5)) / vec2(25.5, 27.5);
        float base = length(d);
        float beachExtend = smoothstep(4.0, 24.0, p.x) * smoothstep(18.0, -14.0, abs(p.y - 1.0)) * 0.11;
        float westExtend = smoothstep(-2.0, -20.0, p.x) * smoothstep(20.0, 0.0, abs(p.y - 3.0)) * 0.08;
        float northCaveExtend = smoothstep(-10.0, -34.0, p.y) * smoothstep(20.0, 4.0, abs(p.x - 0.5)) * 0.44;
        return 1.0 - (base - wobble - beachExtend - westExtend - northCaveExtend);
      }

      void main() {
        vec3 p = position;
        vec4 worldBase = modelMatrix * vec4(p, 1.0);
        float dist = length(worldBase.xz);
        float shoreDamp = smoothstep(14.0, 34.0, dist);

        float w1 = sin(worldBase.x * 0.14 + uTime * 1.15) * cos(worldBase.z * 0.12 - uTime * 0.85);
        float w2 = sin((worldBase.x * 0.23 - worldBase.z * 0.19) + uTime * 1.65) * 0.45;
        float w3 = cos((worldBase.x * 0.07 + worldBase.z * 0.09) - uTime * 0.65) * 0.85;
        float wave = (w1 * 0.14 + w2 * 0.09 + w3 * 0.12) * mix(0.28, 1.1, shoreDamp);

        // Fade swells far out at horizon so sea meets sky smoothly
        wave *= (1.0 - smoothstep(120.0, 225.0, dist));

        p.y += wave;
        vec4 worldPos = modelMatrix * vec4(p, 1.0);
        vWorldPos = worldPos.xyz;
        vWave = wave;
        vDistFromCenter = dist;
        vIslandMask = islandMask(worldPos.xz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform float uGolden;
      varying vec3 vWorldPos;
      varying float vWave;
      varying float vIslandMask;
      varying float vDistFromCenter;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float valueNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash21(i);
        float b = hash21(i + vec2(1.0, 0.0));
        float c = hash21(i + vec2(0.0, 1.0));
        float d = hash21(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      void main() {
        vec2 xz = vWorldPos.xz;
        float mask = vIslandMask;
        float distFromCenter = vDistFromCenter;

        // Coastal turquoise -> mid azure -> rich cerulean deep sea
        vec3 colShallow = vec3(0.28, 0.85, 0.84);  // #47D9D6
        vec3 colMid = vec3(0.14, 0.65, 0.84);      // #24A6D6
        vec3 colDeep = mix(vec3(0.10, 0.46, 0.72), vec3(0.14, 0.30, 0.56), uGolden);
        vec3 colHorizon = mix(vec3(0.84, 0.94, 0.96), vec3(0.98, 0.72, 0.50), uGolden);

        float shallowBand = smoothstep(-0.34, 0.05, mask);
        float deepBand = smoothstep(32.0, 95.0, distFromCenter);

        vec3 waterCol = mix(colMid, colDeep, deepBand);
        waterCol = mix(waterCol, colShallow, shallowBand);

        // Two shared noise lookups drive caustics, foam & sun glint cheaply
        float nA = valueNoise(xz * 0.24 + vec2(uTime * 0.16, -uTime * 0.12));
        float nB = valueNoise(xz * 0.52 + vec2(uTime * 0.18, -uTime * 0.20));

        // Subtle stepped cel water caustic shimmer
        float caustic = smoothstep(0.62, 0.68, nA * 0.58 + nB * 0.42);
        waterCol = mix(waterCol, colShallow * 1.15, caustic * 0.22 * (1.0 - deepBand * 0.7));

        // Animated cel-shaded shoreline foam bands
        float foamNoise = nB;
        float foamRing1 = sin((mask * 30.0) + uTime * 2.1 + foamNoise * 1.8);
        float innerFoam = smoothstep(-0.10, 0.015, mask);
        float outerLace = smoothstep(-0.22, -0.02, mask) * (1.0 - smoothstep(-0.02, 0.06, mask));
        float waveBand = smoothstep(0.62, 0.70, foamRing1) * outerLace;

        // Extra gentle lapping surf waves along the east beach cove
        float eastMask = smoothstep(16.0, 22.0, xz.x) * smoothstep(16.0, 4.0, abs(xz.y - 1.0));
        float eastRipple = smoothstep(0.68, 0.78, sin(xz.x * 1.9 + uTime * 2.5 + foamNoise * 2.2));
        float eastFoam = eastMask * eastRipple * smoothstep(-0.28, 0.02, mask);

        // Subtle shoreline foam rings around the 5 submerged shoreline boulders (skipped far offshore)
        float rockFoam = 0.0;
        if (distFromCenter < 35.0) {
          vec2 rocks[5];
          rocks[0] = vec2(-15.8, -25.8);
          rocks[1] = vec2(16.8, -21.5);
          rocks[2] = vec2(-27.8, 1.4);
          rocks[3] = vec2(18.0, 17.6);
          rocks[4] = vec2(5.8, 24.4);
          for (int i = 0; i < 5; i++) {
            float rd = length(xz - rocks[i]);
            float rRing = sin(rd * 3.6 - uTime * 2.6 + foamNoise * 1.5);
            rockFoam = max(rockFoam, smoothstep(3.6, 1.8, rd) * smoothstep(0.45, 0.56, rRing));
            rockFoam = max(rockFoam, smoothstep(2.45, 1.95, rd));
          }
        }

        float foam = clamp(
          max(smoothstep(0.28, 0.36, innerFoam + foamNoise * 0.14 - 0.18), max(waveBand, max(eastFoam, rockFoam))),
          0.0,
          1.0
        );
        waterCol = mix(waterCol, vec3(0.97, 0.99, 1.0), foam * 0.92);

        // Crisp stylized sun sparkle glints
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        vec3 halfVec = normalize(uSunDir + viewDir);
        float specDot = max(dot(normalize(vec3(vWave * 1.8, 1.0, vWave * 1.3)), halfVec), 0.0);
        float sparkle = smoothstep(0.962, 0.976, specDot + (nA - 0.5) * 0.05);
        vec3 sparkleTint = mix(vec3(1.0, 0.98, 0.88), vec3(1.0, 0.78, 0.44), uGolden);
        waterCol += sparkleTint * sparkle * 0.68;

        // Soft crest tint on wave peaks
        waterCol += vec3(0.08, 0.14, 0.14) * smoothstep(0.08, 0.18, vWave) * (1.0 - foam);

        // Seamless horizon blend into warm cream sky haze
        float fogT = smoothstep(108.0, 232.0, distFromCenter);
        waterCol = mix(waterCol, colHorizon, fogT * 0.88);

        gl_FragColor = vec4(waterCol, 1.0);
      }
    `,
    side: THREE.FrontSide,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'stylized_ocean';
  mesh.position.y = SEA_LEVEL;
  mesh.receiveShadow = false;
  mesh.castShadow = false;
  return { mesh, uniforms };
}

// ---------------------------------------------------------------------------
// 5. Sky Dome, Drifting Puffy Clouds & Circling Seagulls
// ---------------------------------------------------------------------------
function createSkyDome(): {
  mesh: THREE.Mesh;
  uniforms: { uSunDir: { value: THREE.Vector3 }; uGolden: { value: number } };
} {
  const geo = new THREE.SphereGeometry(260, 32, 20);
  const uniforms = {
    uSunDir: { value: SUN_DIR.clone() },
    uGolden: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform float uGolden;
      varying vec3 vDir;

      void main() {
        float h = clamp(vDir.y, 0.0, 1.0);

        vec3 colHorizon = mix(vec3(1.0, 0.95, 0.82), vec3(1.0, 0.70, 0.42), uGolden);
        vec3 colMidSky  = mix(vec3(0.49, 0.81, 0.96), vec3(0.85, 0.51, 0.49), uGolden);
        vec3 colZenith  = mix(vec3(0.24, 0.64, 0.91), vec3(0.16, 0.28, 0.47), uGolden);

        vec3 sky = mix(colHorizon, colMidSky, smoothstep(0.0, 0.28, h));
        sky = mix(sky, colZenith, smoothstep(0.24, 0.82, h));

        // Subtle warm lower haze below horizon
        if (vDir.y < 0.0) {
          vec3 lowerHaze = mix(vec3(0.84, 0.94, 0.96), vec3(0.96, 0.70, 0.48), uGolden);
          sky = mix(colHorizon, lowerHaze, smoothstep(0.0, -0.25, vDir.y));
        }

        // Glowing warm sun disc + soft halo aligned with directional light
        float sunAmt = max(dot(normalize(vDir), uSunDir), 0.0);
        float halo = pow(sunAmt, mix(12.0, 8.5, uGolden)) * mix(0.34, 0.52, uGolden);
        float glow = smoothstep(0.992, 0.997, sunAmt) * mix(0.55, 0.72, uGolden);
        float disc = smoothstep(0.9972, 0.9982, sunAmt);

        sky += mix(vec3(1.0, 0.93, 0.72), vec3(1.0, 0.64, 0.30), uGolden) * halo;
        sky = mix(sky, mix(vec3(1.0, 0.97, 0.85), vec3(1.0, 0.82, 0.48), uGolden), glow);
        sky = mix(sky, mix(vec3(1.0, 0.99, 0.92), vec3(1.0, 0.93, 0.74), uGolden), disc);

        gl_FragColor = vec4(sky, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'sky_dome';
  return { mesh, uniforms };
}

interface CloudInstance {
  group: THREE.Group;
  baseZ: number;
  baseY: number;
  speed: number;
  offsetX: number;
}

function createClouds(): { group: THREE.Group; clouds: CloudInstance[]; cloudMat: THREE.MeshToonMaterial } {
  const group = new THREE.Group();
  group.name = 'sky_clouds';

  const rng = createRng(90210);
  const puffGeo = new THREE.SphereGeometry(1, 10, 8);
  const cloudMat = createToonMaterial(0xfffdf7, {
    steps: 3,
    emissive: 0x3b4856,
    emissiveIntensity: 0.32,
  });

  const clouds: CloudInstance[] = [];
  const count = 12;

  for (let i = 0; i < count; i++) {
    const cg = new THREE.Group();
    cg.name = `cloud_${i}`;

    const puffCount = 4 + (i % 3);
    for (let p = 0; p < puffCount; p++) {
      const m = new THREE.Mesh(puffGeo, cloudMat);
      const t = (p / Math.max(1, puffCount - 1)) - 0.5;
      const sx = 2.6 + rng() * 2.1;
      const sy = (1.35 + rng() * 1.15) * (1.0 - Math.abs(t) * 0.45);
      const sz = 2.0 + rng() * 1.5;
      m.scale.set(sx, sy, sz);
      m.position.set(t * (6.2 + rng() * 2.4), Math.abs(t) * -0.4 + rng() * 0.85, (rng() - 0.5) * 1.8);
      m.castShadow = false;
      m.receiveShadow = false;
      cg.add(m);
    }

    const angle = (i / count) * Math.PI * 2 + (rng() - 0.5) * 0.35;
    const dist = 58 + rng() * 68;
    const baseY = 24 + rng() * 22;
    const startX = Math.cos(angle) * dist;
    const baseZ = Math.sin(angle) * dist;
    const overallScale = 0.85 + rng() * 0.72;

    cg.position.set(startX, baseY, baseZ);
    cg.scale.setScalar(overallScale);
    cg.rotation.y = (rng() - 0.5) * 0.8;

    group.add(cg);
    clouds.push({
      group: cg,
      baseZ,
      baseY,
      speed: 1.1 + rng() * 1.25,
      offsetX: startX,
    });
  }

  return { group, clouds, cloudMat };
}

interface SeagullRig {
  root: THREE.Group;
  wingL: THREE.Group;
  wingR: THREE.Group;
  centerX: number;
  centerZ: number;
  radius: number;
  baseY: number;
  speed: number;
  phase: number;
  flapRate: number;
}

function createSeagulls(): { group: THREE.Group; gulls: SeagullRig[] } {
  const group = new THREE.Group();
  group.name = 'seagulls';

  const bodyMat = createToonMaterial(0xffffff, {
    steps: 3,
    emissive: 0x333c42,
    emissiveIntensity: 0.25,
  });
  const tipMat = createToonMaterial(0x52616a, { steps: 3 });
  const beakMat = createToonMaterial(0xf5aa36, { steps: 3 });

  const bodyGeo = new THREE.CapsuleGeometry(0.11, 0.36, 4, 8);
  bodyGeo.rotateX(Math.PI / 2);
  const tailGeo = new THREE.ConeGeometry(0.11, 0.24, 4);
  tailGeo.rotateX(Math.PI / 2);
  const beakGeo = new THREE.ConeGeometry(0.045, 0.14, 5);
  beakGeo.rotateX(-Math.PI / 2);

  const innerWingGeo = new THREE.BoxGeometry(0.42, 0.035, 0.22);
  const outerWingGeo = new THREE.BoxGeometry(0.36, 0.028, 0.14);

  const specs = [
    { cx: 18.0, cz: -1.5, r: 9.2, y: 14.5, speed: 0.38, phase: 0.0, flap: 5.2 },
    { cx: 20.5, cz: 3.0, r: 11.4, y: 16.8, speed: 0.31, phase: 2.2, flap: 4.6 },
    { cx: 16.2, cz: -4.2, r: 7.6, y: 18.2, speed: 0.43, phase: 4.3, flap: 5.8 },
  ];

  const gulls: SeagullRig[] = [];

  for (let i = 0; i < specs.length; i++) {
    const s = specs[i];
    const root = new THREE.Group();
    root.name = `seagull_${i}`;

    const body = new THREE.Mesh(bodyGeo, bodyMat);
    root.add(body);

    const tail = new THREE.Mesh(tailGeo, bodyMat);
    tail.position.z = 0.28;
    tail.scale.set(1.2, 0.4, 1.0);
    root.add(tail);

    const beak = new THREE.Mesh(beakGeo, beakMat);
    beak.position.z = -0.3;
    root.add(beak);

    const wingL = new THREE.Group();
    wingL.position.set(-0.08, 0.04, -0.02);
    const inL = new THREE.Mesh(innerWingGeo, bodyMat);
    inL.position.x = -0.2;
    inL.rotation.z = 0.18;
    const outL = new THREE.Mesh(outerWingGeo, tipMat);
    outL.position.set(-0.52, 0.06, 0.04);
    outL.rotation.z = -0.22;
    outL.rotation.y = 0.2;
    wingL.add(inL, outL);
    root.add(wingL);

    const wingR = new THREE.Group();
    wingR.position.set(0.08, 0.04, -0.02);
    const inR = new THREE.Mesh(innerWingGeo, bodyMat);
    inR.position.x = 0.2;
    inR.rotation.z = -0.18;
    const outR = new THREE.Mesh(outerWingGeo, tipMat);
    outR.position.set(0.52, 0.06, 0.04);
    outR.rotation.z = 0.22;
    outR.rotation.y = -0.2;
    wingR.add(inR, outR);
    root.add(wingR);

    group.add(root);
    gulls.push({
      root,
      wingL,
      wingR,
      centerX: s.cx,
      centerZ: s.cz,
      radius: s.r,
      baseY: s.y,
      speed: s.speed,
      phase: s.phase,
      flapRate: s.flap,
    });
  }

  return { group, gulls };
}

// ---------------------------------------------------------------------------
// 6. Instanced Swaying Grass Tufts (zero per-frame JS matrix updates!)
// ---------------------------------------------------------------------------
function createGrassBladeTuftGeometry(): THREE.BufferGeometry {
  // 3 tapered curved blades fanning out in a natural cluster
  const positions: number[] = [];
  const heightFactors: number[] = [];
  const bladeSpecs = [
    { angle: 0.0, tilt: 0.22, h: 0.56, w: 0.095, ox: 0.0, oz: 0.0 },
    { angle: 2.15, tilt: 0.28, h: 0.44, w: 0.085, ox: 0.06, oz: -0.04 },
    { angle: 4.25, tilt: 0.26, h: 0.49, w: 0.085, ox: -0.05, oz: 0.05 },
  ];

  for (const b of bladeSpecs) {
    const ca = Math.cos(b.angle);
    const sa = Math.sin(b.angle);
    // Blade width vector perpendicular to facing angle
    const wx = -sa * b.w;
    const wz = ca * b.w;
    // Tip lean along facing direction
    const lx = ca * b.tilt;
    const lz = sa * b.tilt;

    const p0x = b.ox - wx;
    const p0z = b.oz - wz;
    const p1x = b.ox + wx;
    const p1z = b.oz + wz;

    const midY = b.h * 0.52;
    const midW = 0.55;
    const m0x = b.ox - wx * midW + lx * 0.35;
    const m0z = b.oz - wz * midW + lz * 0.35;
    const m1x = b.ox + wx * midW + lx * 0.35;
    const m1z = b.oz + wz * midW + lz * 0.35;

    const tipX = b.ox + lx;
    const tipZ = b.oz + lz;

    // Lower quad (2 triangles)
    positions.push(
      p0x, 0, p0z,
      p1x, 0, p1z,
      m1x, midY, m1z,
      p0x, 0, p0z,
      m1x, midY, m1z,
      m0x, midY, m0z
    );
    heightFactors.push(0, 0, 0.55, 0, 0.55, 0.55);

    // Upper triangle
    positions.push(
      m0x, midY, m0z,
      m1x, midY, m1z,
      tipX, b.h, tipZ
    );
    heightFactors.push(0.55, 0.55, 1.0);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aHeight', new THREE.Float32BufferAttribute(heightFactors, 1));
  geo.computeVertexNormals();
  return geo;
}

function createSwayingGrass(): {
  mesh: THREE.InstancedMesh;
  uniforms: { uTime: { value: number }; uSunDir: { value: THREE.Vector3 }; uWindVec: { value: THREE.Vector2 } };
} {
  const maxTufts = 1150;
  const rng = createRng(424242);
  const normal = { x: 0, y: 1, z: 0 };

  const dummy = new THREE.Object3D();
  const matrices: THREE.Matrix4[] = [];
  const tints: number[] = [];

  const grassPalette = [
    new THREE.Color('#6BB842'),
    new THREE.Color('#80C449'),
    new THREE.Color('#92CC4D'),
    new THREE.Color('#5CA93F'),
  ];

  let attempts = 0;
  while (matrices.length < maxTufts && attempts < 14000) {
    attempts++;
    const x = (rng() - 0.5) * 48;
    const z = (rng() - 0.5) * 52;

    if (getIslandMask(x, z) < 0.06) continue;
    if (getSurfaceType(x, z) !== 'rough') continue;

    // Keep off manicured/prop zones with generous margins
    if (getGreenFactor(x, z) > 0.14) continue;
    if (getGreenNormalizedDist(x, z) < 1.10) continue;
    if (getBunkerNormalizedDist(x, z) < 1.24) continue;
    if (getTeeFactor(x, z) > 0.12) continue;
    if (getCoffeePatioFactor(x, z) > 0.12) continue;
    if (getLaptopPatioFactor(x, z) > 0.12) continue;
    if (getBeachFactor(x, z) > 0.25 && x > 10.6) continue;
    if (Math.hypot(x - BUNKER_POS.x, z - BUNKER_POS.z) < 4.5) continue;
    if (Math.hypot(x - COFFEE_CUP.x, z - COFFEE_CUP.z) < COFFEE_CUP.patioRadius + 0.55) continue;
    if (Math.hypot(x - LAPTOP_POS.x, z - LAPTOP_POS.z) < LAPTOP_POS.patioRadius + 0.5) continue;

    // Keep away from tree trunks & boulder centers
    let blocked = false;
    for (let t = 0; t < TREE_SPOTS.length; t++) {
      if (Math.hypot(x - TREE_SPOTS[t].x, z - TREE_SPOTS[t].z) < 1.25) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;
    for (let b = 0; b < BOULDER_SPOTS.length; b++) {
      const bo = BOULDER_SPOTS[b];
      if (Math.hypot(x - bo.x, z - bo.z) < Math.max(bo.sx, bo.sz) * 0.95) {
        blocked = true;
        break;
      }
    }
    if (blocked) continue;

    const h = getTerrainHeight(x, z);
    if (h < 0.72) continue;
    getTerrainNormal(x, z, normal);
    if (normal.y < 0.80) continue;

    // Slightly favor lush clusters along fairway edges and scenic rims
    const fwEdge = getFairwayFactor(x, z);
    if (fwEdge > 0.36) continue;

    const s = 0.72 + rng() * 0.78;
    dummy.position.set(x, h - 0.04, z);
    dummy.rotation.set((rng() - 0.5) * 0.14, rng() * Math.PI * 2, (rng() - 0.5) * 0.14);
    dummy.scale.set(s, s * (0.85 + rng() * 0.45), s);
    dummy.updateMatrix();
    matrices.push(dummy.matrix.clone());

    const c = grassPalette[Math.floor(rng() * grassPalette.length)];
    tints.push(c.r, c.g, c.b);
  }

  const count = matrices.length;
  const geo = createGrassBladeTuftGeometry();
  geo.setAttribute('aTint', new THREE.InstancedBufferAttribute(new Float32Array(tints), 3));

  const uniforms = {
    uTime: { value: 0 },
    uSunDir: { value: SUN_DIR.clone() },
    uWindVec: { value: new THREE.Vector2(0, 0) },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform vec2 uWindVec;
      attribute float aHeight;
      attribute vec3 aTint;
      varying vec3 vColor;
      varying float vHeight;
      varying vec3 vWorldNormal;

      void main() {
        vec4 worldBase = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        vec3 p = position;

        // Smooth BotW meadow breeze rippling across the island + steady wind lean
        float windMag = length(uWindVec);
        float phase = worldBase.x * 0.34 + worldBase.z * 0.28;
        float rate = 1.9 + windMag * 2.1;
        float swayAmp = 0.16 + windMag * 0.14;
        float sway = sin(uTime * rate + phase) * swayAmp + sin(uTime * rate * 1.65 + phase * 1.7) * (0.05 + windMag * 0.05);
        float bend = aHeight * aHeight;
        p.x += sway * bend;
        p.z += sway * 0.55 * bend;

        vec4 worldPos = modelMatrix * instanceMatrix * vec4(p, 1.0);
        worldPos.xz += uWindVec * (0.28 * bend);
        vColor = aTint;
        vHeight = aHeight;
        vWorldNormal = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);

        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      varying vec3 vColor;
      varying float vHeight;
      varying vec3 vWorldNormal;

      void main() {
        // Gentle cel shading blended upward from shadowed root to sunlit blade tip
        float ndl = dot(normalize(vWorldNormal), uSunDir) * 0.5 + 0.5;
        float shade = mix(0.68, 1.12, smoothstep(0.15, 0.72, vHeight * 0.75 + ndl * 0.35));
        // Subtle 3-band BotW quantization
        float cel = floor(shade * 3.0 + 0.35) / 3.0;
        vec3 col = vColor * mix(0.78, 1.14, clamp(cel, 0.0, 1.0));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
    side: THREE.DoubleSide,
  });

  const mesh = new THREE.InstancedMesh(geo, mat, count);
  mesh.name = 'swaying_grass_tufts';
  for (let i = 0; i < count; i++) {
    mesh.setMatrixAt(i, matrices[i]);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;

  return { mesh, uniforms };
}

// ---------------------------------------------------------------------------
// 7. BotW Stylized Trees & Mossy Limestone Boulders
// ---------------------------------------------------------------------------
interface SwayTree {
  canopy: THREE.Group;
  phase: number;
  amp: number;
}

function createTreesAndBoulders(): { group: THREE.Group; swayTrees: SwayTree[] } {
  const group = new THREE.Group();
  group.name = 'trees_and_boulders';

  const swayTrees: SwayTree[] = [];
  const trunkMat = createToonMaterial(0x7e583d, { steps: 3 });
  const leafDarkMat = createToonMaterial(0x469d46, { steps: 3 });
  const leafMidMat = createToonMaterial(0x5eb84d, { steps: 3 });
  const leafLightMat = createToonMaterial(0x77cc55, { steps: 3 });
  const cypressDarkMat = createToonMaterial(0x3b8a4b, { steps: 3 });
  const cypressLightMat = createToonMaterial(0x4ea356, { steps: 3 });

  const sphereGeo = new THREE.IcosahedronGeometry(1, 1);
  const coneGeo = new THREE.ConeGeometry(1, 2.2, 8);

  for (let i = 0; i < TREE_SPOTS.length; i++) {
    const spot = TREE_SPOTS[i];
    const groundY = getTerrainHeight(spot.x, spot.z);

    const tree = new THREE.Group();
    tree.name = `tree_${spot.type}_${i}`;
    tree.position.set(spot.x, groundY - 0.3, spot.z);
    tree.rotation.y = spot.yaw;
    tree.scale.setScalar(spot.scale);

    const canopy = new THREE.Group();

    if (spot.type === 'broadleaf') {
      // Slightly curved warm bark trunk
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.38, 2.35, 7), trunkMat);
      trunk.position.y = 1.1;
      trunk.rotation.z = 0.06;
      trunk.castShadow = true;
      trunk.receiveShadow = true;
      addInkOutline(trunk, 1.07);
      tree.add(trunk);

      const branch = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.17, 1.05, 6), trunkMat);
      branch.position.set(0.32, 1.9, 0.15);
      branch.rotation.z = -0.68;
      branch.castShadow = true;
      tree.add(branch);

      canopy.position.set(0.08, 2.15, 0);

      // Layered puffy BotW foliage clusters
      const puffs: Array<[number, number, number, number, number, number, THREE.Material]> = [
        [0, 0.72, 0, 1.38, 1.08, 1.28, leafMidMat],
        [-0.78, 0.42, 0.42, 0.92, 0.78, 0.88, leafDarkMat],
        [0.86, 0.48, -0.34, 0.96, 0.82, 0.92, leafDarkMat],
        [0.24, 1.28, 0.25, 0.96, 0.74, 0.9, leafLightMat],
        [-0.36, 0.98, -0.52, 0.82, 0.68, 0.8, leafMidMat],
      ];

      for (let p = 0; p < puffs.length; p++) {
        const [px, py, pz, sx, sy, sz, mat] = puffs[p];
        const m = new THREE.Mesh(sphereGeo, mat);
        m.position.set(px, py, pz);
        m.scale.set(sx, sy, sz);
        m.castShadow = true;
        m.receiveShadow = true;
        if (p === 0 || p === 3) addInkOutline(m, 1.045);
        canopy.add(m);
      }

      swayTrees.push({ canopy, phase: i * 1.3, amp: 0.025 });
    } else {
      // Coastal layered cypress
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.3, 1.65, 7), trunkMat);
      trunk.position.y = 0.75;
      trunk.castShadow = true;
      trunk.receiveShadow = true;
      addInkOutline(trunk, 1.08);
      tree.add(trunk);

      canopy.position.set(0, 1.15, 0);

      const tiers: Array<[number, number, number, THREE.Material]> = [
        [0.85, 1.22, 1.15, cypressDarkMat],
        [1.92, 0.98, 1.08, cypressLightMat],
        [2.9, 0.74, 0.96, cypressDarkMat],
        [3.75, 0.5, 0.86, cypressLightMat],
      ];
      for (let t = 0; t < tiers.length; t++) {
        const [ty, rad, hScale, mat] = tiers[t];
        const m = new THREE.Mesh(coneGeo, mat);
        m.position.y = ty;
        m.scale.set(rad, hScale, rad);
        m.rotation.y = t * 0.55;
        m.castShadow = true;
        m.receiveShadow = true;
        if (t === 0 || t === 2) addInkOutline(m, 1.05);
        canopy.add(m);
      }

      swayTrees.push({ canopy, phase: i * 0.9 + 0.5, amp: 0.02 });
    }

    tree.add(canopy);
    group.add(tree);
  }

  // Stylized mossy limestone boulders
  const rockLightMat = createToonMaterial(0x9b968a, { steps: 3 });
  const rockDarkMat = createToonMaterial(0x827d72, { steps: 3 });
  const mossMat = createToonMaterial(0x69ae45, { steps: 3 });

  const rng = createRng(777123);
  const boulderGeos: THREE.BufferGeometry[] = [];
  for (let g = 0; g < 3; g++) {
    const geo = new THREE.IcosahedronGeometry(1, 1);
    const p = geo.attributes.position as THREE.BufferAttribute;
    for (let v = 0; v < p.count; v++) {
      const vx = p.getX(v);
      const vy = p.getY(v);
      const vz = p.getZ(v);
      const wobble = 0.84 + 0.24 * Math.sin(vx * 3.1 + g * 1.9) * Math.cos(vz * 2.7 - vy * 2.2);
      const flatBottom = vy < -0.25 ? 0.58 : 1.0;
      p.setXYZ(v, vx * wobble, vy * wobble * flatBottom, vz * wobble);
    }
    p.needsUpdate = true;
    geo.computeVertexNormals();
    boulderGeos.push(geo);
  }

  for (let i = 0; i < BOULDER_SPOTS.length; i++) {
    const b = BOULDER_SPOTS[i];
    const groundY = b.shore ? SEA_LEVEL - 0.12 : getTerrainHeight(b.x, b.z) - 0.2;

    const bg = new THREE.Group();
    bg.name = `boulder_${i}`;
    bg.position.set(b.x, groundY, b.z);
    bg.rotation.y = b.yaw;

    const geo = boulderGeos[i % boulderGeos.length];
    const mat = b.shore ? rockDarkMat : i % 2 === 0 ? rockLightMat : rockDarkMat;
    const rock = new THREE.Mesh(geo, mat);
    rock.scale.set(b.sx, b.sy, b.sz);
    rock.castShadow = !b.shore;
    rock.receiveShadow = true;
    addInkOutline(rock, 1.045);
    bg.add(rock);

    if (b.moss) {
      const mossCap = new THREE.Mesh(sphereGeo, mossMat);
      mossCap.scale.set(b.sx * 0.72, b.sy * 0.26, b.sz * 0.68);
      mossCap.position.set((rng() - 0.5) * 0.18, b.sy * 0.68, (rng() - 0.5) * 0.18);
      mossCap.castShadow = false;
      mossCap.receiveShadow = true;
      bg.add(mossCap);
    }

    group.add(bg);
  }

  return { group, swayTrees };
}

// ---------------------------------------------------------------------------
// Public Builder
// ---------------------------------------------------------------------------
/**
 * Dedicated high-res concave sand basin, exposed cut-turf sod edge, and sculpted
 * overhanging grass lip collar following the exact getBunkerNormalizedDist() curve.
 */
function buildBunkerFeature(): THREE.Group {
  const bunkerGroup = new THREE.Group();
  bunkerGroup.name = 'bunker_sculpted_feature';

  const segA = 64;
  const effRadii = new Float32Array(segA + 1);
  const cosA = new Float32Array(segA + 1);
  const sinA = new Float32Array(segA + 1);
  const rimHeights = new Float32Array(segA + 1);

  for (let ia = 0; ia <= segA; ia++) {
    const a = (ia / segA) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const organic = 1.0 + 0.12 * Math.sin(a * 3.0 + 1.1);
    const effR = 1.0 / Math.hypot(c / (BUNKER_POS.rx * organic), s / (BUNKER_POS.rz * organic));
    cosA[ia] = c;
    sinA[ia] = s;
    effRadii[ia] = effR;
    const rx = BUNKER_POS.x + c * effR * 1.03;
    const rz = BUNKER_POS.z + s * effR * 1.03;
    rimHeights[ia] = getTerrainHeight(rx, rz);
  }

  // 1. High-resolution concave sand dish (64 x 14 polar mesh, r = 0 .. 1.005)
  const sandRings = 14;
  const sandPositions: number[] = [];
  const sandColors: number[] = [];
  const sandIndices: number[] = [];
  const colSandLight = new THREE.Color('#F5DEAA');
  const colSandWall = new THREE.Color('#D1AE72');
  const colTmp = new THREE.Color();

  for (let ir = 0; ir <= sandRings; ir++) {
    const t = ir / sandRings;
    const r = t * 1.005;
    for (let ia = 0; ia <= segA; ia++) {
      const x = BUNKER_POS.x + cosA[ia] * effRadii[ia] * r;
      const z = BUNKER_POS.z + sinA[ia] * effRadii[ia] * r;
      const y = getTerrainHeight(x, z) + 0.035;
      sandPositions.push(x, y, z);

      // Warm shaded ochre along steep inner wall + subtle concentric raked sand lines
      const wallShade = smoothstep(0.68, 0.99, t);
      const rake = Math.sin(t * Math.PI * 9.0) * 0.025 * (1.0 - wallShade * 0.5);
      colTmp.copy(colSandLight).lerp(colSandWall, wallShade * 0.92);
      colTmp.multiplyScalar(1.0 + rake);
      sandColors.push(colTmp.r, colTmp.g, colTmp.b);
    }
  }

  const rowA = segA + 1;
  for (let ir = 0; ir < sandRings; ir++) {
    for (let ia = 0; ia < segA; ia++) {
      const i00 = ir * rowA + ia;
      const i01 = i00 + 1;
      const i10 = (ir + 1) * rowA + ia;
      const i11 = i10 + 1;
      sandIndices.push(i00, i01, i10, i01, i11, i10);
    }
  }

  const sandGeo = new THREE.BufferGeometry();
  sandGeo.setAttribute('position', new THREE.Float32BufferAttribute(sandPositions, 3));
  sandGeo.setAttribute('color', new THREE.Float32BufferAttribute(sandColors, 3));
  sandGeo.setIndex(sandIndices);
  sandGeo.computeVertexNormals();

  const sandMesh = new THREE.Mesh(
    sandGeo,
    createToonMaterial(0xffffff, { steps: 4, vertexColors: true })
  );
  sandMesh.name = 'bunker_sand_dish';
  sandMesh.receiveShadow = true;
  sandMesh.castShadow = false;
  bunkerGroup.add(sandMesh);

  // 2. Thin exposed sod/earth cut band tucked beneath the overhanging turf lip
  const sodPositions: number[] = [];
  const sodIndices: number[] = [];
  for (let ia = 0; ia <= segA; ia++) {
    const xb = BUNKER_POS.x + cosA[ia] * effRadii[ia] * 0.968;
    const zb = BUNKER_POS.z + sinA[ia] * effRadii[ia] * 0.968;
    const yb = getTerrainHeight(xb, zb) - 0.04;

    const xt = BUNKER_POS.x + cosA[ia] * effRadii[ia] * 0.992;
    const zt = BUNKER_POS.z + sinA[ia] * effRadii[ia] * 0.992;
    const yt = rimHeights[ia] + 0.055;

    sodPositions.push(xb, yb, zb, xt, yt, zt);
  }
  for (let ia = 0; ia < segA; ia++) {
    const b0 = ia * 2;
    const t0 = b0 + 1;
    const b1 = b0 + 2;
    const t1 = b0 + 3;
    sodIndices.push(b0, t0, b1, b1, t0, t1);
  }
  const sodGeo = new THREE.BufferGeometry();
  sodGeo.setAttribute('position', new THREE.Float32BufferAttribute(sodPositions, 3));
  sodGeo.setIndex(sodIndices);
  sodGeo.computeVertexNormals();
  const sodMesh = new THREE.Mesh(
    sodGeo,
    createToonMaterial(0x7f613e, { steps: 3, side: THREE.DoubleSide })
  );
  sodMesh.name = 'bunker_sod_cut';
  sodMesh.receiveShadow = true;
  sodMesh.castShadow = false;
  bunkerGroup.add(sodMesh);

  // 3. Crisp sculpted overhanging grass turf lip collar (64 x 5 ring, r = 0.96 .. 1.18)
  const lipRadii = [0.962, 1.0, 1.045, 1.11, 1.18] as const;
  const lipPositions: number[] = [];
  const lipColors: number[] = [];
  const lipIndices: number[] = [];

  const colLipRough = new THREE.Color('#78B744');
  const colLipGreen = new THREE.Color('#5AC556');
  const colLipShade = new THREE.Color('#4A9A3E');

  for (let ir = 0; ir < lipRadii.length; ir++) {
    const r = lipRadii[ir];
    for (let ia = 0; ia <= segA; ia++) {
      const x = BUNKER_POS.x + cosA[ia] * effRadii[ia] * r;
      const z = BUNKER_POS.z + sinA[ia] * effRadii[ia] * r;
      const baseH = getTerrainHeight(x, z);
      const rimH = rimHeights[ia];

      let y = baseH;
      if (ir === 0) y = rimH + 0.055;       // rounded overhanging nose tip
      else if (ir === 1) y = rimH + 0.095;  // sharp upper grass roll
      else if (ir === 2) y = baseH + 0.065; // crest
      else if (ir === 3) y = baseH + 0.02;  // gentle outer slope
      else y = baseH - 0.03;                // seamless tuck beneath terrain

      lipPositions.push(x, y, z);

      const gF = getGreenFactor(x, z);
      colTmp.copy(colLipRough).lerp(colLipGreen, smoothstep(0.18, 0.72, gF));
      if (ir === 0) colTmp.lerp(colLipShade, 0.72);
      else if (ir === 1) colTmp.lerp(colLipShade, 0.25);
      lipColors.push(colTmp.r, colTmp.g, colTmp.b);
    }
  }

  for (let ir = 0; ir < lipRadii.length - 1; ir++) {
    for (let ia = 0; ia < segA; ia++) {
      const i00 = ir * rowA + ia;
      const i01 = i00 + 1;
      const i10 = (ir + 1) * rowA + ia;
      const i11 = i10 + 1;
      lipIndices.push(i00, i01, i10, i01, i11, i10);
    }
  }

  const lipGeo = new THREE.BufferGeometry();
  lipGeo.setAttribute('position', new THREE.Float32BufferAttribute(lipPositions, 3));
  lipGeo.setAttribute('color', new THREE.Float32BufferAttribute(lipColors, 3));
  lipGeo.setIndex(lipIndices);
  lipGeo.computeVertexNormals();

  const lipMesh = new THREE.Mesh(
    lipGeo,
    createToonMaterial(0xffffff, { steps: 4, vertexColors: true })
  );
  lipMesh.name = 'bunker_turf_lip';
  lipMesh.castShadow = true;
  lipMesh.receiveShadow = true;
  bunkerGroup.add(lipMesh);

  return bunkerGroup;
}

/**
 * High-resolution manicured putting green cut + distinct deeper emerald fringe/collar.
 * Conforms cleanly to terrain height, tucks around the greenside bunker, and leaves the
 * recessed cup opening completely clear.
 */
function buildGreenFeature(): THREE.Group {
  const greenGroup = new THREE.Group();
  greenGroup.name = 'green_cut_feature';

  const segA = 72;
  const effRadii = new Float32Array(segA + 1);
  const cosA = new Float32Array(segA + 1);
  const sinA = new Float32Array(segA + 1);

  for (let ia = 0; ia <= segA; ia++) {
    const a = (ia / segA) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const organic = 1.0 + 0.08 * Math.sin(a * 2.0 + 0.4) + 0.05 * Math.cos(a * 3.0 - 0.8);
    effRadii[ia] = 1.0 / Math.hypot(c / (GREEN_CENTER.rx * organic), s / (GREEN_CENTER.rz * organic));
    cosA[ia] = c;
    sinA[ia] = s;
  }

  const rowA = segA + 1;

  // 1. Deeper emerald fringe / collar cut wrapping cleanly around the putting surface
  const fringeRadii = [0.855, 0.90, 0.96, 1.02, 1.06];
  const fringePositions: number[] = [];
  const fringeIndices: number[] = [];

  for (let ir = 0; ir < fringeRadii.length; ir++) {
    const r = fringeRadii[ir];
    const outerSkirt = ir === fringeRadii.length - 1;
    for (let ia = 0; ia <= segA; ia++) {
      const x = GREEN_CENTER.x + cosA[ia] * effRadii[ia] * r;
      const z = GREEN_CENTER.z + sinA[ia] * effRadii[ia] * r;
      let y = getTerrainHeight(x, z) + (outerSkirt ? -0.025 : 0.010);
      const bd = getBunkerNormalizedDist(x, z);
      if (bd < 1.16) {
        y -= smoothstep(1.16, 0.98, bd) * 0.50;
      }
      fringePositions.push(x, y, z);
    }
  }

  for (let ir = 0; ir < fringeRadii.length - 1; ir++) {
    for (let ia = 0; ia < segA; ia++) {
      const i00 = ir * rowA + ia;
      const i01 = i00 + 1;
      const i10 = (ir + 1) * rowA + ia;
      const i11 = i10 + 1;
      fringeIndices.push(i00, i01, i10, i01, i11, i10);
    }
  }

  const fringeGeo = new THREE.BufferGeometry();
  fringeGeo.setAttribute('position', new THREE.Float32BufferAttribute(fringePositions, 3));
  fringeGeo.setIndex(fringeIndices);
  fringeGeo.computeVertexNormals();

  const fringeMesh = new THREE.Mesh(
    fringeGeo,
    createToonMaterial('#42A347', {
      steps: 4,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  fringeMesh.name = 'green_fringe_collar';
  fringeMesh.receiveShadow = true;
  fringeMesh.castShadow = false;
  greenGroup.add(fringeMesh);

  // 2. Vibrant sunlit velvet putting green surface with crisp outer micro-bevel onto fringe
  const greenRings = 18;
  const greenRadii: number[] = [];
  for (let ir = 0; ir <= greenRings; ir++) {
    greenRadii.push((ir / greenRings) * 0.875);
  }
  greenRadii.push(0.880); // outer drop skirt right onto collar for razor-sharp mowing line!

  const greenPositions: number[] = [];
  const greenColors: number[] = [];
  const greenIndices: number[] = [];
  const cupClearR = HOLE_POS.cupRadius * 0.88;
  const colGreenBase = new THREE.Color('#69DA5E');
  const colGreenRidge = new THREE.Color('#83E86C');
  const colGreenLow = new THREE.Color('#57C854');
  const colGreenWork = new THREE.Color();

  for (let ir = 0; ir < greenRadii.length; ir++) {
    const r = greenRadii[ir];
    const isDropSkirt = ir === greenRadii.length - 1;
    for (let ia = 0; ia <= segA; ia++) {
      const x = GREEN_CENTER.x + cosA[ia] * effRadii[ia] * r;
      const z = GREEN_CENTER.z + sinA[ia] * effRadii[ia] * r;
      const rawH = getTerrainHeight(x, z);
      let y = rawH + (isDropSkirt ? 0.008 : 0.018);

      const bd = getBunkerNormalizedDist(x, z);
      if (bd < 1.16) {
        y -= smoothstep(1.16, 0.98, bd) * 0.50;
      }

      if (Math.hypot(x - HOLE_POS.x, z - HOLE_POS.z) < cupClearR) {
        y -= 0.06;
      }
      greenPositions.push(x, y, z);

      // Subtle contour shading so players can read the right ridge & left bunker funnel from the tee
      colGreenWork.copy(colGreenBase);
      if (rawH > 2.15) {
        colGreenWork.lerp(colGreenRidge, smoothstep(2.15, 2.75, rawH));
      } else if (rawH < 1.96) {
        colGreenWork.lerp(colGreenLow, smoothstep(1.96, 1.55, rawH));
      }
      greenColors.push(colGreenWork.r, colGreenWork.g, colGreenWork.b);
    }
  }

  for (let ir = 0; ir < greenRadii.length - 1; ir++) {
    for (let ia = 0; ia < segA; ia++) {
      const i00 = ir * rowA + ia;
      const i01 = i00 + 1;
      const i10 = (ir + 1) * rowA + ia;
      const i11 = i10 + 1;
      greenIndices.push(i00, i01, i10, i01, i11, i10);
    }
  }

  const greenGeo = new THREE.BufferGeometry();
  greenGeo.setAttribute('position', new THREE.Float32BufferAttribute(greenPositions, 3));
  greenGeo.setAttribute('color', new THREE.Float32BufferAttribute(greenColors, 3));
  greenGeo.setIndex(greenIndices);
  greenGeo.computeVertexNormals();

  const greenMesh = new THREE.Mesh(
    greenGeo,
    createToonMaterial(0xffffff, {
      steps: 4,
      vertexColors: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  greenMesh.name = 'green_putting_surface';
  greenMesh.receiveShadow = true;
  greenMesh.castShadow = false;
  greenGroup.add(greenMesh);

  return greenGroup;
}

interface WindWisp {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  x: number;
  y: number;
  z: number;
  speedMult: number;
  phase: number;
  baseScale: number;
}

/** BotW-style tapered wind ribbon streaks drifting strictly along the wind vector. */
function createWindWisps(): { group: THREE.Group; wisps: WindWisp[] } {
  const group = new THREE.Group();
  group.name = 'wind_wisps';

  // Slender tapered ribbon oriented along +X
  const geo = new THREE.PlaneGeometry(1.0, 0.18, 8, 1);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i); // [-0.5, 0.5]
    const y = pos.getY(i);
    const t = Math.abs(x) * 2.0; // 0 at center, 1 at ends
    const taper = Math.max(0.06, 1.0 - t * t);
    pos.setY(i, y * taper);
  }
  pos.needsUpdate = true;

  const rng = createRng(90125);
  const wisps: WindWisp[] = [];
  const count = 18;

  for (let i = 0; i < count; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    const x = (rng() - 0.5) * 44;
    const z = -26 + rng() * 48;
    const y = 2.6 + rng() * 8.6;
    const baseScale = 2.6 + rng() * 2.8;
    mesh.position.set(x, y, z);
    mesh.scale.set(baseScale, 1.0, 1.0);
    mesh.visible = false;
    group.add(mesh);

    wisps.push({
      mesh,
      mat,
      x,
      y,
      z,
      speedMult: 0.78 + rng() * 0.48,
      phase: rng() * Math.PI * 2,
      baseScale,
    });
  }

  return { group, wisps };
}

export function createTerrainWorld(): TerrainWorldHandle {
  const group = new THREE.Group();
  group.name = 'terrain_world';

  // 1. Island Terrain
  const terrainMesh = createIslandTerrainMesh();
  group.add(terrainMesh);

  // 1b. High-res concave bunker basin & sculpted overhanging turf lip
  const bunkerFeature = buildBunkerFeature();
  group.add(bunkerFeature);

  // 1c. High-res manicured putting green & distinct fringe/collar cut
  const greenFeature = buildGreenFeature();
  group.add(greenFeature);

  // 2. Hole Cup & Waving Flagstick
  const flagRig = createFlagAndCup();
  group.add(flagRig.flagGroup);

  // 3. Tee Markers & Par 3 Sign
  const teeDetails = createTeeDetails();
  group.add(teeDetails);

  // 4. Stylized BotW Ocean
  const ocean = createOcean();
  group.add(ocean.mesh);

  // 5. Sky Dome, Clouds & Seagulls
  const skyDome = createSkyDome();
  group.add(skyDome.mesh);

  const cloudSys = createClouds();
  group.add(cloudSys.group);

  const seagullSys = createSeagulls();
  group.add(seagullSys.group);

  // 6. Instanced Swaying Grass Tufts
  const grass = createSwayingGrass();
  group.add(grass.mesh);

  // 7. Trees & Mossy Boulders
  const flora = createTreesAndBoulders();
  group.add(flora.group);

  // 8. BotW-Style 3D Wind Wisps (headwind/tailwind/crosswind cue)
  const windWispSys = createWindWisps();
  group.add(windWispSys.group);

  // Zero-allocation animation loop
  let flagNormalAccum = 1;
  let flagHighlightTarget = 0;
  let flagHighlightCurrent = 0;
  let envWindSpeed = 0;
  let smoothWindSpeed = 0;
  let envWindAngle = 0.25;
  const _sunDirSunset = new THREE.Vector3(-0.68, 0.24, -0.58).normalize();
  const _sunDirCurrent = SUN_DIR.clone();
  const _cloudDayColor = new THREE.Color(0xfffdf7);
  const _cloudGoldenColor = new THREE.Color(0xffdfc2);
  const _cloudDayEmissive = new THREE.Color(0x3b4856);
  const _cloudGoldenEmissive = new THREE.Color(0x7a4838);

  const triggerFlagCelebration = (): void => {
    flagRig.celebrationTimer = 2.4;
  };
  const setFlagHighlight = (active: boolean): void => {
    flagHighlightTarget = active ? 1 : 0;
  };
  const setEnvironment = (golden: number, windSpeedFactor: number, windAngleRad: number): void => {
    const g = clamp01(golden);
    skyDome.uniforms.uGolden.value = g;
    ocean.uniforms.uGolden.value = g;

    _sunDirCurrent.copy(SUN_DIR).lerp(_sunDirSunset, g).normalize();
    skyDome.uniforms.uSunDir.value.copy(_sunDirCurrent);
    ocean.uniforms.uSunDir.value.copy(_sunDirCurrent);

    cloudSys.cloudMat.color.copy(_cloudDayColor).lerp(_cloudGoldenColor, g);
    cloudSys.cloudMat.emissive.copy(_cloudDayEmissive).lerp(_cloudGoldenEmissive, g);

    envWindSpeed = Math.max(0, windSpeedFactor);
    envWindAngle = windAngleRad;
  };

  const update = (dt: number, elapsed: number, showHints = true): void => {
    const safeDt = Math.min(dt, 0.1);

    // Pulsing 3D glow outline around flagstick, finial & cup rim (Free Look mode only!)
    flagHighlightCurrent += (flagHighlightTarget - flagHighlightCurrent) * Math.min(1, safeDt * 10);
    updateGlowOutlineRig(flagRig.glowRig, elapsed, 1.4, 3.2, showHints, flagHighlightCurrent);

    // Shader time uniforms
    ocean.uniforms.uTime.value = elapsed;
    grass.uniforms.uTime.value = elapsed;

    // Smoothly ramp wind speed between Calm / Breeze / Strong
    smoothWindSpeed += (envWindSpeed - smoothWindSpeed) * Math.min(1, safeDt * 3.2);
    if (smoothWindSpeed < 0.005 && envWindSpeed === 0) {
      smoothWindSpeed = 0;
    }
    const tautness = clamp01(smoothWindSpeed / 1.4);
    const windDirX = Math.cos(envWindAngle);
    const windDirZ = -Math.sin(envWindAngle);

    // Feed directional wind vector into grass vertex shader
    grass.uniforms.uWindVec.value.set(windDirX * smoothWindSpeed, windDirZ * smoothWindSpeed);

    // Flag celebration decay & expressive vertex wind physics
    if (flagRig.celebrationTimer > 0) {
      flagRig.celebrationTimer = Math.max(0, flagRig.celebrationTimer - safeDt);
    }
    const celebT = flagRig.celebrationTimer / 2.4; // 1 -> 0
    const waveSpeed = 2.4 + smoothWindSpeed * 7.8 + celebT * 11.0;
    const waveAmp = 0.04 + smoothWindSpeed * 0.125 + celebT * 0.16;

    const targetPennantYaw = smoothWindSpeed > 0.02 ? envWindAngle : 0.25;
    let yawDelta = targetPennantYaw - flagRig.pennant.rotation.y;
    while (yawDelta > Math.PI) yawDelta -= Math.PI * 2;
    while (yawDelta < -Math.PI) yawDelta += Math.PI * 2;
    flagRig.pennant.rotation.y += yawDelta * Math.min(1, safeDt * 4.0);

    const pAttr = flagRig.pennantGeo.attributes.position as THREE.BufferAttribute;
    const base = flagRig.pennantBasePos;
    const invLen = 1.0 / flagRig.pennantLength;
    const xContract = 0.72 + 0.28 * tautness;

    for (let i = 0; i < pAttr.count; i++) {
      const i3 = i * 3;
      const bx = base[i3 + 0];
      const by = base[i3 + 1];
      const t = bx * invLen;
      const weight = t * Math.sqrt(t); // ~ t^1.5 so hoist stays pinned

      // Slack droop when calm, snapping horizontal when breezy or strong!
      const droopY = -(1.0 - tautness) * 0.58 * t * t;
      const snapFreq = 1.45 + tautness * 0.75;
      const waveZ =
        Math.sin(t * 5.2 - elapsed * waveSpeed) * waveAmp * weight +
        Math.cos(t * 9.6 - elapsed * waveSpeed * snapFreq) * waveAmp * (0.22 + tautness * 0.22) * weight;
      const flutterY =
        Math.sin(t * 6.8 - elapsed * waveSpeed * 0.9) *
        (0.02 + smoothWindSpeed * 0.032 + celebT * 0.04) *
        weight;

      pAttr.setXYZ(i, bx * xContract, by + droopY + flutterY, waveZ);
    }
    pAttr.needsUpdate = true;
    flagNormalAccum += safeDt;
    if (flagNormalAccum >= 1 / 30) {
      flagNormalAccum = 0;
      flagRig.pennantGeo.computeVertexNormals();
    }

    // Flagstick celebratory hop OR downwind flex under strong gusts
    if (celebT > 0.001) {
      const bounce = Math.abs(Math.sin(celebT * Math.PI * 5.0)) * celebT;
      flagRig.finialPivot.position.y = 3.35 + bounce * 0.36;
      const s = 1.0 + bounce * 0.38;
      flagRig.finialPivot.scale.set(s, s, s);
      flagRig.stickPivot.rotation.z = Math.sin(elapsed * 18.0) * celebT * 0.085;
      flagRig.stickPivot.rotation.x = Math.cos(elapsed * 14.0) * celebT * 0.05;
    } else {
      flagRig.finialPivot.position.y = 3.35;
      flagRig.finialPivot.scale.set(1, 1, 1);
      const leanBase = Math.min(0.055, Math.max(0, smoothWindSpeed - 0.5) * 0.032);
      const gustWobble = Math.sin(elapsed * (2.6 + smoothWindSpeed * 2.2)) * (0.006 + smoothWindSpeed * 0.011);
      const leanAmt = leanBase + gustWobble;
      flagRig.stickPivot.rotation.z = -windDirX * leanAmt;
      flagRig.stickPivot.rotation.x = windDirZ * leanAmt;
    }

    // BotW-style 3D wind wisps moving strictly along wind vector
    const wispsActive = smoothWindSpeed > 0.05;
    for (let i = 0; i < windWispSys.wisps.length; i++) {
      const w = windWispSys.wisps[i];
      if (!wispsActive) {
        w.mesh.visible = false;
        continue;
      }
      w.mesh.visible = true;
      const speed = (6.0 + smoothWindSpeed * 11.5) * w.speedMult;
      w.x += windDirX * speed * safeDt;
      w.z += windDirZ * speed * safeDt;

      // Wrap smoothly inside island airspace bounds x ∈ [-22, 22], z ∈ [-26, 22]
      if (w.x > 22) w.x -= 44;
      else if (w.x < -22) w.x += 44;
      if (w.z > 22) w.z -= 48;
      else if (w.z < -26) w.z += 48;

      const bobY = Math.sin(elapsed * 2.2 + w.phase) * 0.35;
      w.mesh.position.set(w.x, w.y + bobY, w.z);
      w.mesh.rotation.y = envWindAngle;
      w.mesh.rotation.x = Math.sin(elapsed * 3.1 + w.phase) * 0.14;

      // Pulse gently so wisps fade in and out organically
      const pulse = 0.5 + 0.5 * Math.sin(elapsed * (1.8 + smoothWindSpeed * 0.9) + w.phase * 1.7);
      const stretch = w.baseScale * (0.75 + smoothWindSpeed * 0.48);
      w.mesh.scale.set(stretch, 0.75 + smoothWindSpeed * 0.35, 1.0);
      w.mat.opacity = Math.min(0.58, (0.08 + smoothWindSpeed * 0.18) * pulse);
    }

    // Gentle cloud drift loop along X
    for (let i = 0; i < cloudSys.clouds.length; i++) {
      const c = cloudSys.clouds[i];
      let nx = c.offsetX + elapsed * c.speed;
      nx = ((((nx + 135) % 270) + 270) % 270) - 135;
      c.group.position.x = nx;
      c.group.position.y = c.baseY + Math.sin(elapsed * 0.35 + i) * 0.35;
    }

    // Circling & flapping seagulls over east beach
    for (let i = 0; i < seagullSys.gulls.length; i++) {
      const g = seagullSys.gulls[i];
      const ang = elapsed * g.speed + g.phase;
      const gx = g.centerX + Math.cos(ang) * g.radius;
      const gz = g.centerZ + Math.sin(ang) * g.radius;
      const gy = g.baseY + Math.sin(elapsed * 0.8 + g.phase) * 0.85;

      g.root.position.set(gx, gy, gz);
      // Tangent orientation (beak points along -Z, velocity = (-sin, 0, cos))
      g.root.rotation.set(0.03 * Math.cos(elapsed * 0.8 + g.phase), Math.PI - ang, 0.16);

      // Smooth flapping mixed with brief calm glides
      const glideGate = 0.55 + 0.45 * Math.sin(elapsed * 0.75 + g.phase * 1.3);
      const flap = Math.sin(elapsed * g.flapRate + g.phase) * 0.55 * glideGate;
      g.wingL.rotation.z = flap;
      g.wingR.rotation.z = -flap;
    }

    // Gentle canopy breeze sway + steady directional lean on coastal trees
    const treeWindScale = 1 + smoothWindSpeed * 0.9;
    const treeLean = Math.min(0.11, smoothWindSpeed * 0.042);
    for (let i = 0; i < flora.swayTrees.length; i++) {
      const st = flora.swayTrees[i];
      const amp = st.amp * treeWindScale;
      st.canopy.rotation.z = -windDirX * treeLean + Math.sin(elapsed * (1.15 + smoothWindSpeed * 0.6) + st.phase) * amp;
      st.canopy.rotation.x = windDirZ * treeLean + Math.cos(elapsed * (0.9 + smoothWindSpeed * 0.5) + st.phase * 1.2) * amp * 0.6;
    }
  };

  return {
    group,
    flagGroup: flagRig.flagGroup,
    update,
    triggerFlagCelebration,
    setFlagHighlight,
    setEnvironment,
  };
}
