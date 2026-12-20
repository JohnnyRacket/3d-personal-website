import * as THREE from 'three';
import { SEA_LEVEL, SHARK_PATROL, getTerrainHeight } from './terrainMath';
import { addInkOutline, createToonMaterial } from './toonMaterials';

export interface SharkHandle {
  group: THREE.Group;
  triggerBeachCatch: (
    catchPos: THREE.Vector3,
    catchTimeSec: number,
    onBreachSplash: (pos: THREE.Vector3) => void,
    onChompBall: (pos: THREE.Vector3) => void,
    onDiveSplash: (pos: THREE.Vector3) => void,
    onComplete: () => void
  ) => void;
  triggerBeachWashup: (
    onWaveSplash: (pos: THREE.Vector3) => void,
    onFlopSand: (pos: THREE.Vector3) => void,
    onReturnSplash: (pos: THREE.Vector3) => void
  ) => void;
  cancelJump: () => void;
  update: (dt: number, elapsed: number) => void;
}

type SharkState =
  | 'patrol'
  | 'sprint'
  | 'breach'
  | 'beach-washin'
  | 'beached-flop'
  | 'beach-escape'
  | 'return';

const PATROL_SPEED = 0.34;
// Calibrated so ONLY the cute rounded dorsal fin slices above SEA_LEVEL = 0!
// (rotund body top ≈ -0.32, short tail tip ≈ -0.40, dorsal tip ≈ +0.76)
const PATROL_BODY_Y = -1.24;
const JAW_FORWARD_OFFSET = 1.24;

function clamp01(t: number): number {
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

function getPatrolPoint(angle: number, out: THREE.Vector3): void {
  const cosT = Math.cos(SHARK_PATROL.tilt);
  const sinT = Math.sin(SHARK_PATROL.tilt);
  const lx = SHARK_PATROL.rx * Math.cos(angle);
  const lz = SHARK_PATROL.rz * Math.sin(angle);
  out.set(
    SHARK_PATROL.x + lx * cosT - lz * sinT,
    SEA_LEVEL,
    SHARK_PATROL.z + lx * sinT + lz * cosT
  );
}

function getPatrolTangent(angle: number, out: THREE.Vector3): void {
  const cosT = Math.cos(SHARK_PATROL.tilt);
  const sinT = Math.sin(SHARK_PATROL.tilt);
  const dlx = -SHARK_PATROL.rx * Math.sin(angle);
  const dlz = SHARK_PATROL.rz * Math.cos(angle);
  out.set(dlx * cosT - dlz * sinT, 0, dlx * sinT + dlz * cosT);
}

const SHARK_BODY_STATIONS: readonly [number, number, number, number, number][] = [
  [-1.86, 0.17, 0.20, 0.18, 0.02],
  [-1.50, 0.32, 0.35, 0.30, 0.02],
  [-1.08, 0.54, 0.56, 0.48, 0.02],
  [-0.60, 0.76, 0.76, 0.64, 0.02],
  [-0.08, 0.92, 0.90, 0.78, 0.02],
  [0.40, 0.98, 0.94, 0.84, 0.03],
  [0.82, 0.93, 0.89, 0.78, 0.04],
  [1.04, 0.86, 0.83, 0.73, 0.06],
  [1.18, 0.81, 0.78, 0.69, 0.08],
  [1.30, 0.76, 0.73, 0.64, 0.10],
  [1.42, 0.70, 0.67, 0.58, 0.12],
  [1.54, 0.63, 0.60, 0.51, 0.14],
  [1.65, 0.55, 0.52, 0.43, 0.16],
  [1.75, 0.46, 0.43, 0.35, 0.18],
  [1.84, 0.36, 0.33, 0.27, 0.19],
  [1.91, 0.25, 0.23, 0.18, 0.20],
  [1.96, 0.13, 0.12, 0.09, 0.20],
  [2.00, 0.01, 0.01, 0.01, 0.19],
];

function sampleStationParams(z: number): [number, number, number, number] {
  const sArr = SHARK_BODY_STATIONS;
  let i = 0;
  while (i < sArr.length - 2 && sArr[i + 1][0] < z) i++;
  const a = sArr[i];
  const b = sArr[i + 1];
  const t = clamp01((z - a[0]) / Math.max(0.0001, b[0] - a[0]));
  return [
    lerp(a[1], b[1], t),
    lerp(a[2], b[2], t),
    lerp(a[3], b[3], t),
    lerp(a[4], b[4], t),
  ];
}

function sampleSharkSurface(z: number, sinT: number, side: -1 | 1, outOffset = 0): THREE.Vector3 {
  const [rx, ryTop, ryBot, yCenter] = sampleStationParams(z);
  const clampedSin = Math.max(-1, Math.min(1, sinT));
  const cosT = Math.sqrt(Math.max(0, 1 - clampedSin * clampedSin));
  const ry = clampedSin >= 0 ? ryTop : ryBot;
  return new THREE.Vector3(
    side * (rx + outOffset) * cosT,
    yCenter + (ry + outOffset) * clampedSin,
    z
  );
}

function sampleSurfX(z: number, y: number): number {
  const [rx, ryTop, ryBot, yCenter] = sampleStationParams(z);
  const dy = y - yCenter;
  const ry = dy >= 0 ? ryTop : ryBot;
  const q = 1 - (dy / Math.max(0.0001, ry)) ** 2;
  return q > 0 ? rx * Math.sqrt(q) : 0;
}

/** Upper and lower lip curves defining the cheerful carved U-smile along z ∈ [1.18, 1.94]. */
function sampleSharkMouthCurves(z: number): [number, number] {
  const u = clamp01((z - 1.18) / (1.94 - 1.18));
  const yUpper = 0.05 - Math.sin(u * Math.PI) * 0.065;
  const yLower = 0.05 - Math.sin(Math.pow(u, 0.78) * Math.PI * 0.78) * 0.33;
  return [yLower, yUpper];
}

function sampleMouthMask(y: number, z: number): number {
  if (z < 1.16 || z > 1.95) return 0;
  const [yLower, yUpper] = sampleSharkMouthCurves(z);
  const gap = yUpper - yLower;
  if (gap <= 0.01) return 0;
  const inUpper = 1 - smoothstep(yUpper - 0.03, yUpper + 0.018, y);
  const inLower = smoothstep(yLower - 0.018, yLower + 0.03, y);
  const inZ = smoothstep(1.17, 1.24, z) * (1 - smoothstep(1.88, 1.95, z));
  return inUpper * inLower * inZ * smoothstep(0.015, 0.06, gap);
}

function sampleCountershadeY(z: number): number {
  if (z > 1.88) return -0.10;
  if (z >= 1.18) return Math.min(0.05, sampleSharkMouthCurves(z)[1]);
  if (z >= 0.55) {
    const t = smoothstep(0.55, 1.18, z);
    return -0.24 + t * (0.05 - -0.24);
  }
  return -0.24 + Math.sin(z * 1.4) * 0.03;
}

/**
 * Chunky, seamless toy-style cartoon Great White body (~4.6m long, facing +Z)
 * with the smiling mouth pocket carved directly into the head and crisp shark-grey countershading.
 */
function buildCuteSharkBodyGeometry(carveMouth: boolean): THREE.BufferGeometry {
  const stations = SHARK_BODY_STATIONS;

  const radialSegs = 36;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  const colBackDeep = new THREE.Color('#626F7B');
  const colBack = new THREE.Color('#7C8994');
  const colBelly = new THREE.Color('#F6F8FB');
  const colMouth = new THREE.Color('#161F2A');
  const colTmp = new THREE.Color();

  for (let s = 0; s < stations.length; s++) {
    const [z, rx, ryTop, ryBot, yCenter] = stations[s];
    const csY = sampleCountershadeY(z);
    for (let j = 0; j <= radialSegs; j++) {
      const theta = (j / radialSegs) * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      const x = rx * cosT;
      const ry = sinT >= 0 ? ryTop : ryBot;
      const y = yCenter + ry * sinT;

      const m = carveMouth ? sampleMouthMask(y, z) : 0;
      const [yLower, yUpper] = sampleSharkMouthCurves(z);
      const yMid = (yLower + yUpper) * 0.5;
      const vx = m > 0 ? x * (1 - m * 0.10) : x;
      const vy = m > 0 ? y + (yMid - y) * m * 0.06 : y;
      const vz = m > 0 ? z - m * 0.035 : z;
      positions.push(vx, vy, vz);

      // Crisp countershading hugging the upper lip and dipping cleanly under the gills
      const dorsalBlend = smoothstep(csY - 0.045, csY + 0.035, y);
      colTmp.copy(colBelly).lerp(colBack, dorsalBlend);
      const spineBlend = smoothstep(0.50, 0.98, sinT);
      colTmp.lerp(colBackDeep, spineBlend * 0.42);
      if (m > 0) {
        colTmp.lerp(colMouth, smoothstep(0.08, 0.28, m));
      }
      colors.push(colTmp.r, colTmp.g, colTmp.b);
    }
  }

  const row = radialSegs + 1;
  for (let s = 0; s < stations.length - 1; s++) {
    for (let j = 0; j < radialSegs; j++) {
      const i00 = s * row + j;
      const i01 = i00 + 1;
      const i10 = (s + 1) * row + j;
      const i11 = i10 + 1;
      indices.push(i00, i01, i10, i01, i11, i10);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Smooth, chubby, softly rounded dorsal fin (no jagged notch, ~1.22m tall!). */
function buildDorsalFinGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0.58, 0);
  shape.quadraticCurveTo(0.28, 0.68, -0.22, 1.22);
  shape.quadraticCurveTo(-0.32, 1.24, -0.34, 1.12);
  shape.quadraticCurveTo(-0.24, 0.56, -0.52, 0);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.16,
    bevelEnabled: true,
    bevelThickness: 0.055,
    bevelSize: 0.04,
    bevelSegments: 3,
    curveSegments: 12,
  });
  geo.translate(0, 0, -0.08);
  geo.rotateY(-Math.PI * 0.5);
  return geo;
}

/** Cute plump crescent tail fin kept strictly below sea level during patrol! */
function buildTailFinGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0.14, 0.14);
  shape.quadraticCurveTo(-0.24, 0.50, -0.68, 0.78);
  shape.quadraticCurveTo(-0.56, 0.36, -0.28, 0.02);
  shape.quadraticCurveTo(-0.46, -0.28, -0.62, -0.60);
  shape.quadraticCurveTo(-0.20, -0.34, 0.14, -0.14);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.12,
    bevelEnabled: true,
    bevelThickness: 0.036,
    bevelSize: 0.028,
    bevelSegments: 2,
    curveSegments: 10,
  });
  geo.translate(0, 0, -0.06);
  geo.rotateY(-Math.PI * 0.5);
  return geo;
}

/** Cute rounded paddle pectoral flipper. */
function buildPectoralFinGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.34);
  shape.quadraticCurveTo(0.62, 0.18, 0.96, -0.34);
  shape.quadraticCurveTo(0.88, -0.52, 0.52, -0.44);
  shape.quadraticCurveTo(0.18, -0.36, 0, -0.22);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.10,
    bevelEnabled: true,
    bevelThickness: 0.032,
    bevelSize: 0.025,
    bevelSegments: 2,
    curveSegments: 10,
  });
  geo.translate(0, 0, -0.05);
  geo.rotateX(-Math.PI * 0.5);
  return geo;
}

/** Smooth, sculpted rear secondary dorsal fin (strictly submerged on patrol). */
function buildSecondaryDorsalFinGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0.20, 0);
  shape.quadraticCurveTo(0.06, 0.24, -0.12, 0.32);
  shape.quadraticCurveTo(-0.18, 0.30, -0.16, 0.22);
  shape.quadraticCurveTo(-0.12, 0.10, -0.22, 0);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.09,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.022,
    bevelSegments: 2,
    curveSegments: 8,
  });
  geo.translate(0, 0, -0.045);
  geo.rotateY(-Math.PI * 0.5);
  return geo;
}

/** Small rounded underside pelvic fin. */
function buildPelvicFinGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.14);
  shape.quadraticCurveTo(0.28, 0.06, 0.38, -0.18);
  shape.quadraticCurveTo(0.32, -0.26, 0.18, -0.22);
  shape.quadraticCurveTo(0.06, -0.18, 0, -0.10);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.06,
    bevelEnabled: true,
    bevelThickness: 0.02,
    bevelSize: 0.016,
    bevelSegments: 2,
    curveSegments: 8,
  });
  geo.translate(0, 0, -0.03);
  geo.rotateX(-Math.PI * 0.5);
  return geo;
}

/** Broad, softly rounded cartoon Great White tooth (base centered at y = 0, tip pointing +Y). */
function buildCartoonToothGeometry(width: number, height: number, depth: number): THREE.BufferGeometry {
  const hw = width * 0.5;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, 0);
  shape.quadraticCurveTo(-hw * 0.35, height * 0.58, -width * 0.08, height * 0.94);
  shape.quadraticCurveTo(0, height * 1.03, width * 0.08, height * 0.94);
  shape.quadraticCurveTo(hw * 0.35, height * 0.58, hw, 0);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.008,
    bevelSize: 0.006,
    bevelSegments: 2,
    curveSegments: 6,
  });
  geo.translate(0, 0, -depth * 0.5);
  return geo;
}

/**
 * Chunky cel-shaded toy-style Great White coastal shark (~4.6m long, facing local +Z).
 * Patrols strictly fin-only off the east beach coast with world-space trailing water ripples,
 * and leaps nose-up with a wide toothy grin to catch any ball heading over the beach-side water!
 */
export function createShark(): SharkHandle {
  // Stationary world-space root holding both the moving shark and pooled trailing wake ripples.
  const group = new THREE.Group();
  group.name = 'coastal_shark';

  const sharkMover = new THREE.Group();
  sharkMover.name = 'shark_mover';
  group.add(sharkMover);

  const inkColor = 0x222b33;
  const bodyMat = createToonMaterial(0xffffff, { steps: 3, vertexColors: true });
  const finMat = createToonMaterial(0x707d88, { steps: 3 });
  const toothMat = createToonMaterial(0xffffff, { steps: 3 });
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0x0f161d });
  const catchlightMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const gillMat = new THREE.MeshBasicMaterial({ color: 0x3d4852 });
  const outlineBodyMat = new THREE.MeshBasicMaterial({ color: inkColor, side: THREE.BackSide });

  const sharkBody = new THREE.Group();
  sharkBody.name = 'shark_body';
  sharkMover.add(sharkBody);

  // 1. Seamless sculpted shark-grey body with integrated carved smile pocket
  const bodyGeo = buildCuteSharkBodyGeometry(true);
  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  sharkBody.add(bodyMesh);

  // Uncarved outer hull outline so ink never pokes into the dark mouth recess
  const bodyOutlineGeo = buildCuteSharkBodyGeometry(false);
  const bodyOutline = new THREE.Mesh(bodyOutlineGeo, outlineBodyMat);
  bodyOutline.name = 'shark_body_outline';
  bodyOutline.scale.setScalar(1.03);
  bodyOutline.castShadow = false;
  bodyOutline.receiveShadow = false;
  bodyMesh.add(bodyOutline);

  // 2. Cute broad rounded interlocking upper teeth tucked right inside the upper lip
  const upperToothGeo = buildCartoonToothGeometry(0.115, 0.135, 0.042);
  for (let i = -4; i <= 4; i++) {
    const a = (i / 4) * 1.18;
    const tz = 1.24 + Math.cos(a) * 0.62;
    const [, yUpper] = sampleSharkMouthCurves(tz);
    const sx = sampleSurfX(tz, yUpper);
    const tx = Math.sign(a) * Math.min(Math.abs(Math.sin(a) * 0.72), sx * 0.92);
    const tScale = lerp(1.0, 0.70, Math.abs(i) / 4);

    const tooth = new THREE.Mesh(upperToothGeo, toothMat);
    tooth.scale.setScalar(tScale);
    tooth.position.set(tx, yUpper + 0.01, tz - 0.015);
    tooth.rotation.order = 'YXZ';
    tooth.rotation.set(Math.PI + 0.12, Math.atan2(tx, tz - 1.18), 0);
    sharkBody.add(tooth);
  }

  // 3. Tucked inner lower-tooth pivot (subtle bite motion without unhinging!)
  const jawPivot = new THREE.Group();
  jawPivot.name = 'shark_jaw';
  jawPivot.position.set(0, -0.22, 1.18);
  sharkBody.add(jawPivot);

  const lowerToothGeo = buildCartoonToothGeometry(0.105, 0.125, 0.04);
  for (let i = 0; i < 8; i++) {
    const a = ((i - 3.5) / 3.5) * 1.12;
    const tz = 1.22 + Math.cos(a) * 0.42;
    const [yLower] = sampleSharkMouthCurves(tz);
    const [, , ryBot, yCenter] = sampleStationParams(tz);
    const yLip = Math.max(yLower, yCenter - ryBot + 0.05);
    const sx = sampleSurfX(tz, yLip);
    const tx = Math.sign(a) * Math.min(Math.abs(Math.sin(a) * 0.64), sx * 0.90);
    const tScale = lerp(1.0, 0.72, Math.abs(i - 3.5) / 3.5);

    const tooth = new THREE.Mesh(lowerToothGeo, toothMat);
    tooth.scale.setScalar(tScale);
    tooth.position.set(tx, yLip - 0.01 - -0.22, tz - 1.18 - 0.01);
    tooth.rotation.order = 'YXZ';
    tooth.rotation.set(-0.12, Math.atan2(tx, tz - 1.18), 0);
    jawPivot.add(tooth);
  }

  // 4. Glossy button eyes (single clean highlight), subtle nostril dimples & 3 curved gill slits
  const eyeGeo = new THREE.SphereGeometry(0.155, 16, 14);
  const catchGeo = new THREE.SphereGeometry(0.046, 8, 8);
  const nostrilGeo = new THREE.SphereGeometry(0.036, 8, 8);

  for (const side of [-1, 1] as const) {
    // Glossy button eye seated slightly inset into the sculpted cheek
    const eyeSurf = sampleSharkSurface(1.36, 0.34, side, -0.055);
    const eye = new THREE.Mesh(eyeGeo, eyeMat);
    eye.position.copy(eyeSurf);
    sharkBody.add(eye);

    const catchDot = new THREE.Mesh(catchGeo, catchlightMat);
    catchDot.position.set(eyeSurf.x + side * 0.11, eyeSurf.y + 0.055, eyeSurf.z + 0.085);
    sharkBody.add(catchDot);

    // Subtle dark-slate nostril dimples flush on the blunt snout sides
    const nostrilSurf = sampleSharkSurface(1.76, 0.38, side, 0.008);
    const nostril = new THREE.Mesh(nostrilGeo, gillMat);
    nostril.scale.set(0.62, 0.85, 1.05);
    nostril.position.copy(nostrilSurf);
    sharkBody.add(nostril);

    // Three curved gill slits hugging the exact elliptical grey flank behind the eyes
    for (let g = 0; g < 3; g++) {
      const gz = 0.72 - g * 0.16;
      const halfSpan = 0.24 - g * 0.022;
      const pts: THREE.Vector3[] = [];
      for (let k = 0; k < 5; k++) {
        const u = k / 4; // 0 (bottom) -> 1 (top)
        const sinT = -halfSpan + u * (halfSpan * 2) + 0.04;
        const archZ = -Math.sin(u * Math.PI) * 0.065;
        pts.push(sampleSharkSurface(gz + archZ, sinT, side, 0.008));
      }
      const gillCurve = new THREE.CatmullRomCurve3(pts);
      const gillGeo = new THREE.TubeGeometry(gillCurve, 10, 0.018, 6, false);
      const gill = new THREE.Mesh(gillGeo, gillMat);
      sharkBody.add(gill);
    }
  }

  // 5. Rounded main dorsal fin (ONLY part breaking surface during patrol!)
  const dorsalGeo = buildDorsalFinGeometry();
  const dorsalFin = new THREE.Mesh(dorsalGeo, finMat);
  dorsalFin.position.set(0, 0.78, 0.10);
  dorsalFin.castShadow = true;
  addInkOutline(dorsalFin, 1.036, inkColor);
  sharkBody.add(dorsalFin);

  // Small rear secondary dorsal fin (strictly submerged on patrol!)
  const secDorsalGeo = buildSecondaryDorsalFinGeometry();
  const secDorsalFin = new THREE.Mesh(secDorsalGeo, finMat);
  secDorsalFin.position.set(0, 0.34, -1.18);
  secDorsalFin.castShadow = true;
  addInkOutline(secDorsalFin, 1.045, inkColor);
  sharkBody.add(secDorsalFin);

  // Rounded paddle pectoral flippers
  const pecGeo = buildPectoralFinGeometry();
  const pecRight = new THREE.Mesh(pecGeo, finMat);
  pecRight.position.set(0.79, -0.22, 0.44);
  pecRight.rotation.z = -0.24;
  pecRight.castShadow = true;
  addInkOutline(pecRight, 1.036, inkColor);
  sharkBody.add(pecRight);

  const pecLeft = new THREE.Mesh(pecGeo, finMat);
  pecLeft.position.set(-0.79, -0.22, 0.44);
  pecLeft.scale.x = -1;
  pecLeft.rotation.z = 0.24;
  pecLeft.castShadow = true;
  addInkOutline(pecLeft, 1.036, inkColor);
  sharkBody.add(pecLeft);

  // Tiny underside pelvic fins (strictly submerged on patrol!)
  const pelvicGeo = buildPelvicFinGeometry();
  const pelvicRight = new THREE.Mesh(pelvicGeo, finMat);
  pelvicRight.position.set(0.28, -0.50, -0.78);
  pelvicRight.rotation.z = -0.35;
  pelvicRight.castShadow = true;
  addInkOutline(pelvicRight, 1.045, inkColor);
  sharkBody.add(pelvicRight);

  const pelvicLeft = new THREE.Mesh(pelvicGeo, finMat);
  pelvicLeft.position.set(-0.28, -0.50, -0.78);
  pelvicLeft.scale.x = -1;
  pelvicLeft.rotation.z = 0.35;
  pelvicLeft.castShadow = true;
  addInkOutline(pelvicLeft, 1.045, inkColor);
  sharkBody.add(pelvicLeft);

  // 6. Articulated wagging rounded crescent tail fin (strictly submerged on patrol!)
  const tailPivot = new THREE.Group();
  tailPivot.name = 'shark_tail';
  tailPivot.position.set(0, 0.04, -1.78);
  sharkBody.add(tailPivot);

  const tailFinGeo = buildTailFinGeometry();
  const tailFin = new THREE.Mesh(tailFinGeo, finMat);
  tailFin.position.set(0, 0.02, -0.04);
  tailFin.castShadow = true;
  addInkOutline(tailFin, 1.038, inkColor);
  tailPivot.add(tailFin);

  // 7. Subtle oval waterline foam collar tucked right around the dorsal fin
  const collarMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.48,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const finCollarGeo = new THREE.RingGeometry(0.18, 0.30, 18);
  finCollarGeo.rotateX(-Math.PI * 0.5);
  const finCollar = new THREE.Mesh(finCollarGeo, collarMat);
  finCollar.name = 'shark_fin_collar';
  finCollar.scale.set(0.65, 1.0, 1.15);
  finCollar.position.set(0, 0.044, 0.06);
  sharkMover.add(finCollar);

  // 8. Pooled world-space trailing ripple rings dropped strictly behind the dorsal fin
  interface WakeRipple {
    mesh: THREE.Mesh;
    mat: THREE.MeshBasicMaterial;
    active: boolean;
    age: number;
    maxLife: number;
  }

  const RIPPLE_POOL_SIZE = 6;
  const RIPPLE_MAX_LIFE = 1.65;
  const rippleGeo = new THREE.RingGeometry(0.24, 0.36, 22);
  rippleGeo.rotateX(-Math.PI * 0.5);

  const ripples: WakeRipple[] = [];
  for (let i = 0; i < RIPPLE_POOL_SIZE; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(rippleGeo, mat);
    mesh.visible = false;
    mesh.position.set(0, SEA_LEVEL + 0.04, 0);
    group.add(mesh);
    ripples.push({ mesh, mat, active: false, age: 0, maxLife: RIPPLE_MAX_LIFE });
  }
  let rippleCursor = 0;
  let rippleSpawnTimer = 0;

  function spawnTrailingRipple(): void {
    const r = ripples[rippleCursor];
    rippleCursor = (rippleCursor + 1) % RIPPLE_POOL_SIZE;
    const yaw = sharkMover.rotation.y;
    r.mesh.position.set(
      sharkMover.position.x - Math.sin(yaw) * 0.35,
      SEA_LEVEL + 0.04,
      sharkMover.position.z - Math.cos(yaw) * 0.35
    );
    r.mesh.scale.setScalar(0.65);
    r.mat.opacity = 0.52;
    r.age = 0;
    r.active = true;
    r.mesh.visible = true;
  }

  function updateRipples(dt: number, spawnInterval: number): void {
    if (spawnInterval > 0) {
      rippleSpawnTimer += dt;
      if (rippleSpawnTimer >= spawnInterval) {
        rippleSpawnTimer -= spawnInterval;
        if (rippleSpawnTimer > spawnInterval) rippleSpawnTimer = 0;
        spawnTrailingRipple();
      }
    }

    for (let i = 0; i < RIPPLE_POOL_SIZE; i++) {
      const r = ripples[i];
      if (!r.active) continue;
      r.age += dt;
      if (r.age >= r.maxLife) {
        r.active = false;
        r.mesh.visible = false;
        r.mat.opacity = 0;
      } else {
        const t = r.age / r.maxLife;
        r.mesh.scale.setScalar(0.65 + t * 1.80);
        r.mat.opacity = 0.52 * Math.pow(1 - t, 1.4);
      }
    }
  }

  function resetRipples(): void {
    rippleSpawnTimer = 0;
    for (let i = 0; i < RIPPLE_POOL_SIZE; i++) {
      const r = ripples[i];
      r.active = false;
      r.age = 0;
      r.mesh.visible = false;
      r.mat.opacity = 0;
    }
  }

  // --- Animation state & pre-allocated scratch vectors (zero allocations in update) ---
  let state: SharkState = 'patrol';
  let patrolAngle = 0.55;
  let seqTimer = 0;
  let breachStart = 0.90;
  let catchTime = 1.45;
  let diveEnd = 2.55;
  let returnTimer = 0;

  let breachSplashFired = false;
  let chompFired = false;
  let diveSplashFired = false;

  let onBreachCb: ((pos: THREE.Vector3) => void) | null = null;
  let onChompCb: ((pos: THREE.Vector3) => void) | null = null;
  let onDiveCb: ((pos: THREE.Vector3) => void) | null = null;
  let onCompleteCb: (() => void) | null = null;

  let beachTimer = 0;
  let beachWaveSplashFired = false;
  let beachFlopIndexFired = -1;
  let beachReturnSplashFired = false;
  let onBeachWaveCb: ((pos: THREE.Vector3) => void) | null = null;
  let onBeachFlopCb: ((pos: THREE.Vector3) => void) | null = null;
  let onBeachReturnCb: ((pos: THREE.Vector3) => void) | null = null;

  const _sprintStart = new THREE.Vector3();
  const _targetCatch = new THREE.Vector3();
  const _patrolPos = new THREE.Vector3();
  const _patrolTan = new THREE.Vector3();
  const _returnStart = new THREE.Vector3();
  const _splashPos = new THREE.Vector3();

  // Heroic shoreward-northwest 3/4 breach heading so beach camera sees full cute profile!
  const hLen = Math.hypot(-0.78, -0.62);
  const _jumpHeadingX = -0.78 / hLen;
  const _jumpHeadingZ = -0.62 / hLen;
  const _jumpYaw = Math.atan2(_jumpHeadingX, _jumpHeadingZ);

  getPatrolPoint(patrolAngle, _patrolPos);
  getPatrolTangent(patrolAngle, _patrolTan);
  sharkMover.position.copy(_patrolPos);
  sharkMover.rotation.y = Math.atan2(_patrolTan.x, _patrolTan.z);
  sharkBody.position.y = PATROL_BODY_Y;

  function triggerBeachCatch(
    catchPos: THREE.Vector3,
    catchTimeSec: number,
    onBreachSplash: (pos: THREE.Vector3) => void,
    onChompBall: (pos: THREE.Vector3) => void,
    onDiveSplash: (pos: THREE.Vector3) => void,
    onComplete: () => void
  ): void {
    _sprintStart.copy(sharkMover.position);
    _targetCatch.copy(catchPos);

    catchTime = Math.max(0.55, catchTimeSec);
    breachStart = Math.max(0.18, catchTime - 0.50);
    diveEnd = catchTime + 1.08;
    seqTimer = 0;
    breachSplashFired = false;
    chompFired = false;
    diveSplashFired = false;

    onBreachCb = onBreachSplash;
    onChompCb = onChompBall;
    onDiveCb = onDiveSplash;
    onCompleteCb = onComplete;

    state = 'sprint';
    finCollar.visible = true;
  }

  function triggerBeachWashup(
    onWaveSplash: (pos: THREE.Vector3) => void,
    onFlopSand: (pos: THREE.Vector3) => void,
    onReturnSplash: (pos: THREE.Vector3) => void
  ): void {
    // Never interrupt an active golf-ball mid-air shark catch
    if (state === 'sprint' || state === 'breach') return;

    beachTimer = 0;
    beachWaveSplashFired = false;
    beachFlopIndexFired = -1;
    beachReturnSplashFired = false;
    onBeachWaveCb = onWaveSplash;
    onBeachFlopCb = onFlopSand;
    onBeachReturnCb = onReturnSplash;
    finCollar.visible = false;
    resetRipples();
    state = 'beach-washin';
  }

  function cancelJump(): void {
    state = 'patrol';
    seqTimer = 0;
    returnTimer = 0;
    beachTimer = 0;
    onBreachCb = null;
    onChompCb = null;
    onDiveCb = null;
    onCompleteCb = null;
    onBeachWaveCb = null;
    onBeachFlopCb = null;
    onBeachReturnCb = null;
    sharkBody.rotation.set(0, 0, 0);
    sharkBody.position.set(0, PATROL_BODY_Y, 0);
    jawPivot.rotation.x = 0.0;
    finCollar.visible = true;
    resetRipples();
  }

  function update(dt: number, elapsed: number): void {
    if (state === 'patrol') {
      patrolAngle += dt * PATROL_SPEED;
      getPatrolPoint(patrolAngle, _patrolPos);
      getPatrolTangent(patrolAngle, _patrolTan);
      sharkMover.position.copy(_patrolPos);
      sharkMover.rotation.y = Math.atan2(_patrolTan.x, _patrolTan.z);

      sharkBody.position.set(0, PATROL_BODY_Y + Math.sin(elapsed * 2.4) * 0.04, 0);
      sharkBody.rotation.set(Math.sin(elapsed * 2.4) * 0.015, 0, Math.sin(elapsed * 4.8) * 0.025);
      tailPivot.rotation.y = Math.sin(elapsed * 5.0) * 0.22;
      jawPivot.rotation.x = 0.0;
      finCollar.visible = true;
      finCollar.scale.set(
        0.65 + Math.sin(elapsed * 4.2) * 0.07,
        1.0,
        1.15 + Math.sin(elapsed * 4.2) * 0.11
      );
      updateRipples(dt, 0.36);
      return;
    }

    if (state === 'sprint') {
      seqTimer += dt;
      const u = clamp01(seqTimer / breachStart);
      const ease = u * u * (3 - 2 * u);

      const launchX = _targetCatch.x - _jumpHeadingX * 1.45;
      const launchZ = _targetCatch.z - _jumpHeadingZ * 1.45;
      sharkMover.position.set(
        lerp(_sprintStart.x, launchX, ease),
        SEA_LEVEL,
        lerp(_sprintStart.z, launchZ, ease)
      );
      sharkMover.rotation.y = lerpAngle(sharkMover.rotation.y, _jumpYaw, clamp01(dt * 9.0));

      const dip = u > 0.7 ? ((u - 0.7) / 0.3) * 0.9 : 0;
      sharkBody.position.set(0, PATROL_BODY_Y - dip, 0);
      sharkBody.rotation.set(-dip * 0.3, 0, 0);
      tailPivot.rotation.y = Math.sin(elapsed * 14.5) * 0.36;
      jawPivot.rotation.x = u * 0.08;
      const wakeVisible = u < 0.75;
      finCollar.visible = wakeVisible;
      updateRipples(dt, wakeVisible ? 0.18 : 0);

      if (seqTimer >= breachStart) {
        state = 'breach';
        finCollar.visible = false;
        if (!breachSplashFired) {
          breachSplashFired = true;
          _splashPos.set(sharkMover.position.x, SEA_LEVEL + 0.06, sharkMover.position.z);
          if (onBreachCb) onBreachCb(_splashPos);
        }
      }
      return;
    }

    if (state === 'breach') {
      seqTimer += dt;
      tailPivot.rotation.y = Math.sin(elapsed * 16.5) * 0.34;
      finCollar.visible = false;
      updateRipples(dt, 0);

      if (seqTimer < catchTime) {
        const u = clamp01((seqTimer - breachStart) / Math.max(0.01, catchTime - breachStart));
        const ease = 1 - Math.pow(1 - u, 2.05);

        const pitchX = lerp(-0.98, -0.56, u);
        const jawBackDist = Math.cos(pitchX) * JAW_FORWARD_OFFSET;
        const jawLiftDist = -Math.sin(pitchX) * JAW_FORWARD_OFFSET;

        const targetBodyX = _targetCatch.x - _jumpHeadingX * jawBackDist;
        const targetBodyZ = _targetCatch.z - _jumpHeadingZ * jawBackDist;
        const targetBodyY = _targetCatch.y - jawLiftDist;

        const launchX = _targetCatch.x - _jumpHeadingX * 1.85;
        const launchZ = _targetCatch.z - _jumpHeadingZ * 1.85;

        sharkMover.position.set(
          lerp(launchX, targetBodyX, ease),
          SEA_LEVEL,
          lerp(launchZ, targetBodyZ, ease)
        );
        sharkMover.rotation.y = _jumpYaw;
        sharkBody.position.set(0, lerp(-1.95, targetBodyY, ease), 0);
        sharkBody.rotation.set(pitchX, 0, Math.sin(u * Math.PI) * 0.07);

        // Subtle happy chomp on ascent, snap back into closed grin at catchTime!
        if (seqTimer < catchTime - 0.06) {
          jawPivot.rotation.x = lerp(0.04, 0.12, clamp01(u * 1.45));
        } else {
          const snapT = clamp01((seqTimer - (catchTime - 0.06)) / 0.06);
          jawPivot.rotation.x = lerp(0.12, 0.0, snapT);
        }
      } else {
        if (!chompFired) {
          chompFired = true;
          _splashPos.copy(_targetCatch);
          if (onChompCb) onChompCb(_splashPos);
        }

        const diveDur = Math.max(0.1, diveEnd - catchTime);
        const u = clamp01((seqTimer - catchTime) / diveDur);

        const pitchX = lerp(-0.56, 0.90, clamp01(u * 1.15));
        const forwardArc = u * 2.25;
        const startBodyY = _targetCatch.y - -Math.sin(-0.56) * JAW_FORWARD_OFFSET;
        const bodyY =
          startBodyY + Math.sin(Math.min(1, u * 1.55) * Math.PI * 0.5) * 0.48 - u * u * 4.55;

        const baseBodyX = _targetCatch.x - _jumpHeadingX * Math.cos(-0.56) * JAW_FORWARD_OFFSET;
        const baseBodyZ = _targetCatch.z - _jumpHeadingZ * Math.cos(-0.56) * JAW_FORWARD_OFFSET;

        sharkMover.position.set(
          baseBodyX + _jumpHeadingX * forwardArc,
          SEA_LEVEL,
          baseBodyZ + _jumpHeadingZ * forwardArc
        );
        sharkMover.rotation.y = _jumpYaw;
        sharkBody.position.set(0, bodyY, 0);
        sharkBody.rotation.set(pitchX, 0, Math.sin(u * Math.PI) * -0.05);
        jawPivot.rotation.x = 0.0;

        if (!diveSplashFired && u >= 0.54) {
          diveSplashFired = true;
          _splashPos.set(sharkMover.position.x, SEA_LEVEL + 0.06, sharkMover.position.z);
          if (onDiveCb) onDiveCb(_splashPos);
        }

        if (seqTimer >= diveEnd) {
          const cb = onCompleteCb;
          onBreachCb = null;
          onChompCb = null;
          onDiveCb = null;
          onCompleteCb = null;
          _returnStart.copy(sharkMover.position);
          returnTimer = 0;
          state = 'return';
          if (cb) cb();
        }
      }
      return;
    }

    if (state === 'beach-washin') {
      beachTimer += dt;
      const WASH_DUR = 1.15;
      const u = clamp01(beachTimer / WASH_DUR);
      const ease = 1 - Math.pow(1 - u, 2.1);
      const sx = lerp(27.4, 20.6, ease);
      const sz = 2.6;
      const groundY = getTerrainHeight(sx, sz);

      sharkMover.position.set(sx, SEA_LEVEL, sz);
      // Point shoreward (-X) riding inside the wave crest
      sharkMover.rotation.y = lerpAngle(sharkMover.rotation.y, -Math.PI * 0.5, clamp01(dt * 8.5));
      const rideY = lerp(PATROL_BODY_Y, groundY + 0.68, ease) + Math.sin(u * Math.PI) * 0.42;
      sharkBody.position.set(0, rideY, 0);
      sharkBody.rotation.set(-0.18 * Math.sin(u * Math.PI), 0, lerp(0, 0.32, u * u));
      tailPivot.rotation.y = Math.sin(elapsed * 16.0) * 0.38;
      jawPivot.rotation.x = 0.02 + Math.sin(u * Math.PI) * 0.05;
      finCollar.visible = false;
      updateRipples(dt, u < 0.55 ? 0.2 : 0);

      if (!beachWaveSplashFired && beachTimer >= 0.25) {
        beachWaveSplashFired = true;
        _splashPos.set(sx - 0.5, SEA_LEVEL + 0.08, sz);
        onBeachWaveCb?.(_splashPos);
      }

      if (u >= 1) {
        beachTimer = 0;
        beachFlopIndexFired = -1;
        state = 'beached-flop';
      }
      return;
    }

    if (state === 'beached-flop') {
      beachTimer += dt;
      const FLOP_CYCLE = 0.80;
      const FLOP_COUNT = 3;
      const TOTAL_DUR = FLOP_CYCLE * FLOP_COUNT; // 2.4s
      const flopIdx = Math.min(FLOP_COUNT - 1, Math.floor(beachTimer / FLOP_CYCLE));
      const flopU = clamp01((beachTimer - flopIdx * FLOP_CYCLE) / FLOP_CYCLE);

      // Scoot incrementally back toward the turquoise ocean with each comedic flop
      const xStops = [20.6, 21.1, 21.7, 22.3];
      const hopEase = flopU * flopU * (3 - 2 * flopU);
      const sx = lerp(xStops[flopIdx], xStops[flopIdx + 1], hopEase);
      const sz = 2.6;
      const groundY = getTerrainHeight(sx, sz);

      // Gradually turn from shoreward (-PI/2) facing slightly toward beach camera -> seaward (+PI/2)
      const totalU = clamp01(beachTimer / TOTAL_DUR);
      const yawProgress = lerp(-Math.PI * 0.5 + 0.65, Math.PI * 0.5 - 0.25, totalU);
      sharkMover.position.set(sx, SEA_LEVEL, sz);
      sharkMover.rotation.y = yawProgress;

      // Rhythmic bouncy cartoon flop!
      const hopArc = Math.sin(flopU * Math.PI);
      const flopLift = hopArc * 0.56;
      const baseRoll = 1.25;
      sharkBody.position.set(0, groundY + 0.62 + flopLift, 0);
      sharkBody.rotation.set(
        Math.sin(flopU * Math.PI * 2) * 0.22,
        0,
        baseRoll - hopArc * 0.58 + Math.sin(elapsed * 22.0) * 0.06
      );
      tailPivot.rotation.y = Math.sin(elapsed * 22.0) * 0.52;
      jawPivot.rotation.x = 0.01 + hopArc * 0.06;
      finCollar.visible = false;
      updateRipples(dt, 0);

      if (flopU >= 0.88 && flopIdx > beachFlopIndexFired) {
        beachFlopIndexFired = flopIdx;
        _splashPos.set(sx, groundY + 0.12, sz);
        onBeachFlopCb?.(_splashPos);
      }

      if (beachTimer >= TOTAL_DUR) {
        beachTimer = 0;
        beachReturnSplashFired = false;
        state = 'beach-escape';
      }
      return;
    }

    if (state === 'beach-escape') {
      beachTimer += dt;
      const ESC_DUR = 1.40;
      const u = clamp01(beachTimer / ESC_DUR);
      const sx = lerp(22.3, 26.2, u);
      const sz = lerp(2.6, 2.4, u);
      const startGroundY = getTerrainHeight(22.3, 2.6) + 0.62;
      const arcY = startGroundY + Math.sin(Math.min(1, u * 1.25) * Math.PI * 0.5) * 1.05 - u * u * 3.15;

      sharkMover.position.set(sx, SEA_LEVEL, sz);
      sharkMover.rotation.y = lerpAngle(sharkMover.rotation.y, Math.PI * 0.5, clamp01(dt * 8.0));
      sharkBody.position.set(0, arcY, 0);
      sharkBody.rotation.set(
        lerp(-0.42, 0.78, u),
        0,
        lerp(1.05, 0, clamp01(u * 1.45))
      );
      tailPivot.rotation.y = Math.sin(elapsed * 18.0) * 0.40;
      jawPivot.rotation.x = lerp(0.08, 0.0, clamp01(u * 1.6));
      finCollar.visible = false;
      updateRipples(dt, 0);

      if (!beachReturnSplashFired && u >= 0.62) {
        beachReturnSplashFired = true;
        _splashPos.set(sx, SEA_LEVEL + 0.06, sz);
        onBeachReturnCb?.(_splashPos);
      }

      if (u >= 1) {
        onBeachWaveCb = null;
        onBeachFlopCb = null;
        onBeachReturnCb = null;
        _returnStart.copy(sharkMover.position);
        returnTimer = 0;
        state = 'return';
      }
      return;
    }

    returnTimer += dt;
    const u = clamp01(returnTimer / 0.85);
    const ease = u * u * (3 - 2 * u);
    patrolAngle += dt * PATROL_SPEED;
    getPatrolPoint(patrolAngle, _patrolPos);
    getPatrolTangent(patrolAngle, _patrolTan);

    sharkMover.position.set(
      lerp(_returnStart.x, _patrolPos.x, ease),
      SEA_LEVEL,
      lerp(_returnStart.z, _patrolPos.z, ease)
    );
    const targetYaw = Math.atan2(_patrolTan.x, _patrolTan.z);
    sharkMover.rotation.y = lerpAngle(sharkMover.rotation.y, targetYaw, clamp01(dt * 4.5));
    sharkBody.position.set(0, lerp(-1.95, PATROL_BODY_Y, ease), 0);
    sharkBody.rotation.set(lerp(0.22, 0, ease), 0, 0);
    tailPivot.rotation.y = Math.sin(elapsed * 6.5) * 0.24;
    const wakeVisible = u > 0.55;
    finCollar.visible = wakeVisible;
    updateRipples(dt, wakeVisible ? 0.36 : 0);

    if (u >= 1) {
      state = 'patrol';
    }
  }

  return {
    group,
    triggerBeachCatch,
    triggerBeachWashup,
    cancelJump,
    update,
  };
}
