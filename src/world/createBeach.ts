import * as THREE from 'three';
import {
  BEACH_PROPS,
  SEA_LEVEL,
  SURFBOARD_POS,
  getTerrainHeight,
  getTerrainNormal,
} from './terrainMath';
import {
  addGlowOutline,
  addInkOutline,
  createGlowOutlineRig,
  createToonMaterial,
  updateGlowOutlineRig,
} from './toonMaterials';

export interface BeachHandle {
  group: THREE.Group;
  triggerSurfboardAnimation: () => void;
  triggerUmbrellaBounce: () => void;
  setSurfboardHighlight: (active: boolean) => void;
  update: (dt: number, elapsed: number, showHints?: boolean) => void;
}

const COLORS = {
  cream: 0xfcf5e5,
  coral: 0xef6c57,
  turquoise: 0x29a9c9,
  aqua: 0x62d4e6,
  sunnyYellow: 0xf6c344,
  teak: 0x9a653d,
  poleWood: 0xb27b4b,
  palmTrunkLight: 0x8d6342,
  palmTrunkDark: 0x704c31,
  coconut: 0x593a22,
  palmLeafA: 0x4ea248,
  palmLeafB: 0x66bb56,
  starfish: 0xf0755b,
  shellA: 0xf9eee0,
  shellB: 0xf7cfc4,
  shellC: 0xe6d5e8,
  coolerBody: 0x2fa8c2,
  coolerLid: 0xfcf8ee,
  splash: 0x58e2f5,
  droplet: 0xbcf6ff,
} as const;

function tagInteractable(obj: THREE.Object3D, id: string): void {
  obj.traverse((child) => {
    child.userData.interactable = id;
  });
}

function alignObjectToNormal(
  obj: THREE.Object3D,
  x: number,
  z: number,
  yaw: number,
  normalBlend = 1.0
): void {
  const n = getTerrainNormal(x, z);
  const up = new THREE.Vector3(0, 1, 0);
  const terrainNormal = new THREE.Vector3(n.x, n.y, n.z).normalize();
  const blended = new THREE.Vector3().lerpVectors(up, terrainNormal, normalBlend).normalize();
  const qAlign = new THREE.Quaternion().setFromUnitVectors(up, blended);
  const qYaw = new THREE.Quaternion().setFromAxisAngle(up, yaw);
  obj.quaternion.multiplyQuaternions(qAlign, qYaw);
}

// ---- PROCEDURAL CANVAS TEXTURES ----

function createSurfboardTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Warm cream base
    ctx.fillStyle = '#FCF5E5';
    ctx.fillRect(0, 0, 256, 512);

    // Subtle sunlit rail border glow
    ctx.fillStyle = '#29A9C9';
    ctx.fillRect(0, 0, 14, 512);
    ctx.fillRect(242, 0, 14, 512);

    // Retro turquoise side pin-stripes
    ctx.fillStyle = '#29A9C9';
    ctx.fillRect(72, 0, 24, 512);
    ctx.fillRect(160, 0, 24, 512);

    // Bold coral center racing stripe
    ctx.fillStyle = '#EF6C57';
    ctx.fillRect(102, 0, 52, 512);

    // Crisp cream thin pin-lines framing coral
    ctx.fillStyle = '#FCF5E5';
    ctx.fillRect(96, 0, 6, 512);
    ctx.fillRect(154, 0, 6, 512);

    // Retro sunny yellow diagonal chevron bands across upper mid-deck
    ctx.fillStyle = '#F6C344';
    ctx.beginPath();
    ctx.moveTo(0, 175);
    ctx.lineTo(256, 130);
    ctx.lineTo(256, 160);
    ctx.lineTo(0, 205);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#29A9C9';
    ctx.beginPath();
    ctx.moveTo(0, 210);
    ctx.lineTo(256, 165);
    ctx.lineTo(256, 180);
    ctx.lineTo(0, 225);
    ctx.closePath();
    ctx.fill();

    // Retro diamond surf emblem near nose
    ctx.save();
    ctx.translate(128, 108);
    ctx.fillStyle = '#FCF5E5';
    ctx.beginPath();
    ctx.arc(0, 0, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#213D5B';
    ctx.stroke();
    ctx.fillStyle = '#F6C344';
    ctx.beginPath();
    ctx.arc(0, 2, 13, Math.PI, 0);
    ctx.fill();
    ctx.fillStyle = '#29A9C9';
    ctx.fillRect(-16, 4, 32, 6);
    ctx.restore();

    // Subtle stippled surf wax pad detail on lower-middle deck
    ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
    for (let y = 260; y < 440; y += 14) {
      for (let x = 36; x < 220; x += 14) {
        const offset = (Math.floor(y / 14) % 2) * 7;
        ctx.beginPath();
        ctx.arc(x + offset, y, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createStripeTexture(
  stripeA: string,
  stripeB: string,
  accent?: string,
  stripes = 7
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const w = 256 / stripes;
    for (let i = 0; i < stripes; i++) {
      ctx.fillStyle = i % 2 === 0 ? stripeA : stripeB;
      ctx.fillRect(i * w, 0, w + 1, 256);
    }
    if (accent) {
      ctx.fillStyle = accent;
      ctx.fillRect(0, 18, 256, 12);
      ctx.fillRect(0, 226, 256, 12);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// ---- SCULPTED GEOMETRY BUILDERS ----

function createSurfboardGeometry(): THREE.BufferGeometry {
  // Elongated classic funboard/longboard silhouette in XY (width X ~0.68, height Y ~2.65)
  const shape = new THREE.Shape();
  shape.moveTo(0, 1.32); // nose tip
  shape.bezierCurveTo(0.28, 1.24, 0.36, 0.72, 0.35, 0.05);
  shape.bezierCurveTo(0.34, -0.68, 0.27, -1.16, 0.14, -1.3);
  shape.quadraticCurveTo(0, -1.36, -0.14, -1.3);
  shape.bezierCurveTo(-0.27, -1.16, -0.34, -0.68, -0.35, 0.05);
  shape.bezierCurveTo(-0.36, 0.72, -0.28, 1.24, 0, 1.32);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.078,
    bevelEnabled: true,
    bevelThickness: 0.026,
    bevelSize: 0.022,
    bevelSegments: 3,
    curveSegments: 16,
  });
  geo.translate(0, 0, -0.039);

  // Apply gentle authentic rocker curve + clean planar stripe UVs
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ny = y / 1.32;
    // Slight kick upward at nose & gentle lift at tail (rocker!)
    const rocker = ny * ny * 0.085 + (ny > 0 ? ny * ny * ny * 0.045 : 0);
    // Subtle dome crown on deck side
    const nx = x / 0.36;
    const thicknessTaper = Math.max(0.55, 1.0 - 0.3 * Math.abs(ny * ny));
    pos.setZ(i, z * thicknessTaper + rocker - 0.015 * nx * nx * (z > 0 ? 1 : -0.3));
    uv.setXY(i, (x + 0.38) / 0.76, (y + 1.36) / 2.68);
  }
  pos.needsUpdate = true;
  uv.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function createFinGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.quadraticCurveTo(0.03, 0.14, -0.05, 0.22);
  shape.quadraticCurveTo(-0.08, 0.18, -0.08, 0.08);
  shape.quadraticCurveTo(-0.1, 0.02, -0.16, 0);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.02,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.004,
    bevelSegments: 1,
    curveSegments: 8,
  });
  geo.translate(0, 0, -0.01);
  // Orient fin to jut back along -Z
  geo.rotateY(Math.PI / 2);
  return geo;
}

function createUmbrellaPanelGeometry(radius = 2.05, drop = 0.52): THREE.BufferGeometry {
  // Single curved wedge spanning 1/8 of a circle (45°), with a charming scalloped skirt drape!
  const angleSpan = (Math.PI * 2) / 8;
  const segR = 7;
  const segA = 5;
  const positions: number[] = [];
  const indices: number[] = [];

  for (let ir = 0; ir <= segR; ir++) {
    const t = ir / segR;
    const r = radius * t;
    // Soft dome profile arching gracefully outward
    const yBase = Math.cos(t * Math.PI * 0.44) * drop + (1 - t) * 0.12;
    for (let ia = 0; ia <= segA; ia++) {
      const u = ia / segA;
      const a = (u - 0.5) * angleSpan;
      // Scalloped drape along outer rim
      const scallop = t > 0.85 ? -Math.sin(u * Math.PI) * 0.13 * ((t - 0.85) / 0.15) : 0;
      const x = Math.sin(a) * r;
      const z = Math.cos(a) * r;
      positions.push(x, yBase + scallop, z);
    }
  }

  // Outer hanging scallop flap for crisp coastal beach umbrella charm
  const rimStartIdx = positions.length / 3;
  for (let ia = 0; ia <= segA; ia++) {
    const u = ia / segA;
    const a = (u - 0.5) * angleSpan;
    const x = Math.sin(a) * (radius + 0.01);
    const z = Math.cos(a) * (radius + 0.01);
    const flapDrop = -0.22 - Math.sin(u * Math.PI) * 0.11;
    const rimY = Math.cos(Math.PI * 0.44) * drop - Math.sin(u * Math.PI) * 0.13;
    positions.push(x, rimY + flapDrop, z);
  }

  const row = segA + 1;
  for (let ir = 0; ir < segR; ir++) {
    for (let ia = 0; ia < segA; ia++) {
      const a = ir * row + ia;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const topRim = segR * row;
  for (let ia = 0; ia < segA; ia++) {
    const a = topRim + ia;
    const b = a + 1;
    const c = rimStartIdx + ia;
    const d = c + 1;
    indices.push(a, c, b, b, c, d);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createPalmFrondGeometry(length = 2.95, width = 0.72): THREE.BufferGeometry {
  // Arched tropical palm frond with V-fold midrib and playful notched edges!
  const segL = 10;
  const positions: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segL; i++) {
    const t = i / segL;
    // Arch upward first, then gracefully droop down toward pointed tip
    const z = t * length;
    const y = Math.sin(t * Math.PI * 0.85) * 0.58 - t * t * 0.92;

    // Taper width & notch alternate leaflet segments subtly
    const envelope = Math.sin(Math.pow(t, 0.75) * Math.PI);
    const notch = i > 1 && i < segL && i % 2 === 1 ? 0.74 : 1.0;
    const halfW = width * 0.5 * envelope * notch;
    const vDrop = halfW * 0.32; // slight V-fold droop

    // Left edge, midrib ridge, right edge
    positions.push(-halfW, y - vDrop, z);
    positions.push(0, y + 0.045 * envelope, z);
    positions.push(halfW, y - vDrop, z);
  }

  for (let i = 0; i < segL; i++) {
    const r0 = i * 3;
    const r1 = (i + 1) * 3;
    // Left half
    indices.push(r0, r1, r0 + 1);
    indices.push(r0 + 1, r1, r1 + 1);
    // Right half
    indices.push(r0 + 1, r1 + 1, r0 + 2);
    indices.push(r0 + 2, r1 + 1, r1 + 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createStarfishGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const points = 5;
  const outer = 0.32;
  const inner = 0.13;
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (i / (points * 2)) * Math.PI * 2 - Math.PI / 2;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.055,
    bevelEnabled: true,
    bevelThickness: 0.032,
    bevelSize: 0.025,
    bevelSegments: 2,
  });
  geo.rotateX(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

// ---- MAIN BUILDER ----

export function createBeachArea(): BeachHandle {
  const group = new THREE.Group();
  group.name = 'beach_area';

  // Shared materials
  const teakMat = createToonMaterial(COLORS.teak, { steps: 3 });
  const poleWoodMat = createToonMaterial(COLORS.poleWood, { steps: 3 });
  const creamMat = createToonMaterial(COLORS.cream, { steps: 3 });
  const coralMat = createToonMaterial(COLORS.coral, { steps: 3 });
  const turquoiseMat = createToonMaterial(COLORS.turquoise, { steps: 3 });
  const yellowMat = createToonMaterial(COLORS.sunnyYellow, { steps: 3 });
  const palmTrunkLightMat = createToonMaterial(COLORS.palmTrunkLight, { steps: 3 });
  const palmTrunkDarkMat = createToonMaterial(COLORS.palmTrunkDark, { steps: 3 });
  const coconutMat = createToonMaterial(COLORS.coconut, { steps: 3 });
  const palmLeafAMat = createToonMaterial(COLORS.palmLeafA, {
    steps: 3,
    side: THREE.DoubleSide,
  });
  const palmLeafBMat = createToonMaterial(COLORS.palmLeafB, {
    steps: 3,
    side: THREE.DoubleSide,
  });
  const surfboardMat = createToonMaterial(0xffffff, {
    map: createSurfboardTexture(),
    steps: 4,
  });

  // =========================================================================
  // 1. CLICKABLE RETRO SURFBOARD (with trick animation + splash ring + droplets)
  // =========================================================================
  const surfX = SURFBOARD_POS.x;
  const surfZ = SURFBOARD_POS.z;
  const surfY = getTerrainHeight(surfX, surfZ);

  const surfRoot = new THREE.Group();
  surfRoot.name = 'beach_surfboard_root';
  surfRoot.position.set(surfX, surfY, surfZ);
  group.add(surfRoot);

  // Shared 4-layer diffuse BackSide glow rig for pulsing 3D outline on surfboard (Free Look only)
  const surfGlowRig = createGlowOutlineRig(0x30ebff);

  // Sand mound collar anchoring the surfboard cleanly into the beach
  const sandCollar = new THREE.Mesh(
    new THREE.SphereGeometry(0.46, 12, 8),
    createToonMaterial(0xf3dfb2, { steps: 3 })
  );
  sandCollar.scale.set(1.35, 0.24, 0.95);
  sandCollar.position.y = 0.01;
  sandCollar.receiveShadow = true;
  surfRoot.add(sandCollar);

  // Surfboard resting orientation group + animated flip pivot
  const surfBaseRotY = -Math.PI * 0.36; // striped face aimed toward fairway & camera!
  const surfBaseTiltX = -0.22; // leans slightly back toward the sea
  const surfBaseTiltZ = 0.14; // jaunty coastal angle
  const surfBaseY = 1.0; // buries tail ~0.36m into the sand

  const surfAnimPivot = new THREE.Group();
  surfAnimPivot.name = 'beach_surfboard_animPivot';
  surfAnimPivot.position.set(0, surfBaseY, 0);
  surfAnimPivot.rotation.set(surfBaseTiltX, surfBaseRotY, surfBaseTiltZ);
  surfRoot.add(surfAnimPivot);

  const surfMesh = new THREE.Mesh(createSurfboardGeometry(), surfboardMat);
  surfMesh.name = 'beach_surfboard_mesh';
  surfMesh.castShadow = true;
  surfMesh.receiveShadow = true;
  addInkOutline(surfMesh, 1.036);
  addGlowOutline(surfMesh, surfGlowRig, [0.22, 0.24, 0.04]);
  surfAnimPivot.add(surfMesh);

  // Raised cream wax traction ridge pad detail on lower deck
  const waxPad = new THREE.Mesh(
    new THREE.BoxGeometry(0.28, 0.38, 0.012),
    createToonMaterial(0xf6ecd8, { steps: 3 })
  );
  waxPad.position.set(0, -0.78, 0.056);
  surfMesh.add(waxPad);

  // 3 thruster bottom fins (coral center + turquoise side fins!)
  const finGeo = createFinGeometry();
  const centerFin = new THREE.Mesh(finGeo, coralMat);
  centerFin.position.set(0, -0.96, -0.025);
  centerFin.castShadow = true;
  surfMesh.add(centerFin);

  const leftFin = new THREE.Mesh(finGeo, turquoiseMat);
  leftFin.scale.setScalar(0.84);
  leftFin.position.set(0.165, -0.74, -0.02);
  leftFin.rotation.z = -0.14;
  leftFin.castShadow = true;
  surfMesh.add(leftFin);

  const rightFin = new THREE.Mesh(finGeo, turquoiseMat);
  rightFin.scale.setScalar(0.84);
  rightFin.position.set(-0.165, -0.74, -0.02);
  rightFin.rotation.z = 0.14;
  rightFin.castShadow = true;
  surfMesh.add(rightFin);

  // Tag all surfboard meshes & add generous invisible hitbox
  tagInteractable(surfAnimPivot, 'surfboard');
  const surfHitbox = new THREE.Mesh(
    new THREE.CylinderGeometry(1.15, 1.15, 3.1, 14),
    new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
      colorWrite: false,
    })
  );
  surfHitbox.name = 'surfboard_hitbox';
  surfHitbox.position.y = 1.2;
  surfHitbox.userData.interactable = 'surfboard';
  surfRoot.add(surfHitbox);

  // Splash ring & pooled cel water droplets for the surfboard trick animation
  const splashRingMat = new THREE.MeshBasicMaterial({
    color: COLORS.splash,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const splashRing = new THREE.Mesh(
    new THREE.RingGeometry(0.42, 0.72, 28),
    splashRingMat
  );
  splashRing.rotation.x = -Math.PI / 2;
  splashRing.position.y = 0.12;
  surfRoot.add(splashRing);

  const splashRingInnerMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const splashRingInner = new THREE.Mesh(
    new THREE.RingGeometry(0.28, 0.44, 24),
    splashRingInnerMat
  );
  splashRingInner.rotation.x = -Math.PI / 2;
  splashRingInner.position.y = 0.16;
  surfRoot.add(splashRingInner);

  const DROPLET_COUNT = 18;
  const dropletGeo = new THREE.SphereGeometry(0.11, 8, 6);
  const dropletMat = createToonMaterial(COLORS.droplet, { steps: 3 });
  const dropletInst = new THREE.InstancedMesh(dropletGeo, dropletMat, DROPLET_COUNT);
  dropletInst.frustumCulled = false;
  surfRoot.add(dropletInst);

  interface DropletState {
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    life: number;
    maxLife: number;
    scale: number;
  }
  const droplets: DropletState[] = [];
  for (let i = 0; i < DROPLET_COUNT; i++) {
    droplets.push({
      x: 0,
      y: -10,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      life: 0,
      maxLife: 0.7,
      scale: 0,
    });
  }

  const tmpMat4 = new THREE.Matrix4();
  const tmpPos = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  const tmpScale = new THREE.Vector3();

  function hideAllDroplets(): void {
    tmpScale.set(0, 0, 0);
    for (let i = 0; i < DROPLET_COUNT; i++) {
      tmpPos.set(0, -10, 0);
      tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
      dropletInst.setMatrixAt(i, tmpMat4);
    }
    dropletInst.instanceMatrix.needsUpdate = true;
  }
  hideAllDroplets();

  function spawnSplashBurst(power: number): void {
    for (let i = 0; i < DROPLET_COUNT; i++) {
      const d = droplets[i];
      const angle = (i / DROPLET_COUNT) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
      const speed = (1.6 + Math.random() * 1.45) * power;
      d.x = Math.cos(angle) * 0.28;
      d.y = 0.14;
      d.z = Math.sin(angle) * 0.28;
      d.vx = Math.cos(angle) * speed;
      d.vy = (2.8 + Math.random() * 2.1) * power;
      d.vz = Math.sin(angle) * speed;
      d.maxLife = 0.55 + Math.random() * 0.35;
      d.life = d.maxLife;
      d.scale = (0.75 + Math.random() * 0.7) * power;
    }
  }

  // =========================================================================
  // 2. STRIPED BEACH CHAIR (teak A-frame + coral/cream sling + pillow)
  // =========================================================================
  const chairCfg = BEACH_PROPS.chair;
  const chairY = getTerrainHeight(chairCfg.x, chairCfg.z);
  const chairGroup = new THREE.Group();
  chairGroup.name = 'beach_chair';
  chairGroup.position.set(chairCfg.x, chairY - 0.04, chairCfg.z);
  alignObjectToNormal(chairGroup, chairCfg.x, chairCfg.z, chairCfg.rotationY, 0.55);
  group.add(chairGroup);

  const railGeo = new THREE.BoxGeometry(0.08, 0.075, 1.56);
  const backLegGeo = new THREE.BoxGeometry(0.075, 0.07, 1.24);

  const leftRail = new THREE.Mesh(railGeo, teakMat);
  leftRail.position.set(-0.48, 0.5, -0.02);
  leftRail.rotation.x = -0.44;
  leftRail.castShadow = true;
  leftRail.receiveShadow = true;
  chairGroup.add(leftRail);

  const rightRail = new THREE.Mesh(railGeo, teakMat);
  rightRail.position.set(0.48, 0.5, -0.02);
  rightRail.rotation.x = -0.44;
  rightRail.castShadow = true;
  rightRail.receiveShadow = true;
  chairGroup.add(rightRail);

  const leftProp = new THREE.Mesh(backLegGeo, teakMat);
  leftProp.position.set(-0.54, 0.42, 0.06);
  leftProp.rotation.x = 0.56;
  leftProp.castShadow = true;
  chairGroup.add(leftProp);

  const rightProp = new THREE.Mesh(backLegGeo, teakMat);
  rightProp.position.set(0.54, 0.42, 0.06);
  rightProp.rotation.x = 0.56;
  rightProp.castShadow = true;
  chairGroup.add(rightProp);

  // Crossbar wooden dowels
  const dowelGeo = new THREE.CylinderGeometry(0.036, 0.036, 1.12, 10);
  dowelGeo.rotateZ(Math.PI / 2);
  const dowelTop = new THREE.Mesh(dowelGeo, teakMat);
  dowelTop.position.set(0, 0.84, -0.62);
  chairGroup.add(dowelTop);
  const dowelFront = new THREE.Mesh(dowelGeo, teakMat);
  dowelFront.position.set(0, 0.24, 0.6);
  chairGroup.add(dowelFront);
  const dowelBack = new THREE.Mesh(dowelGeo, teakMat);
  dowelBack.position.set(0, 0.14, -0.46);
  chairGroup.add(dowelBack);

  // Armrests
  const armGeo = new THREE.BoxGeometry(0.11, 0.045, 0.64);
  const armL = new THREE.Mesh(armGeo, teakMat);
  armL.position.set(-0.54, 0.56, 0.08);
  armL.rotation.x = -0.05;
  armL.castShadow = true;
  chairGroup.add(armL);
  const armR = new THREE.Mesh(armGeo, teakMat);
  armR.position.set(0.54, 0.56, 0.08);
  armR.rotation.x = -0.05;
  armR.castShadow = true;
  chairGroup.add(armR);

  // Coral-and-cream striped sling fabric with soft hammock sag
  const slingGeo = new THREE.PlaneGeometry(0.9, 1.48, 8, 12);
  const slingPos = slingGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < slingPos.count; i++) {
    const px = slingPos.getX(i);
    const py = slingPos.getY(i);
    const sagX = -0.06 * (1 - (px / 0.45) * (px / 0.45));
    const sagY = -0.1 * Math.cos((py / 0.74) * Math.PI * 0.5);
    slingPos.setZ(i, sagX + sagY);
  }
  slingPos.needsUpdate = true;
  slingGeo.computeVertexNormals();

  const chairFabricMat = createToonMaterial(0xffffff, {
    map: createStripeTexture('#EF6C57', '#FCF5E5', undefined, 7),
    steps: 3,
    side: THREE.DoubleSide,
  });
  const sling = new THREE.Mesh(slingGeo, chairFabricMat);
  sling.rotation.x = -Math.PI / 2 - 0.44;
  sling.position.set(0, 0.54, -0.02);
  sling.castShadow = true;
  sling.receiveShadow = true;
  chairGroup.add(sling);

  // Cute rolled headrest pillow
  const pillow = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.085, 0.36, 6, 12),
    creamMat
  );
  pillow.rotation.z = Math.PI / 2;
  pillow.position.set(0, 0.81, -0.49);
  pillow.castShadow = true;
  chairGroup.add(pillow);

  // Tiny coral stripe accent bands on pillow
  const pBandGeo = new THREE.CylinderGeometry(0.089, 0.089, 0.055, 12);
  pBandGeo.rotateZ(Math.PI / 2);
  const pb1 = new THREE.Mesh(pBandGeo, coralMat);
  pb1.position.set(-0.12, 0.81, -0.49);
  chairGroup.add(pb1);
  const pb2 = new THREE.Mesh(pBandGeo, coralMat);
  pb2.position.set(0.12, 0.81, -0.49);
  chairGroup.add(pb2);

  // =========================================================================
  // 3. SWAYING 8-PANEL SCALLOPED BEACH UMBRELLA
  // =========================================================================
  const umbCfg = BEACH_PROPS.umbrella;
  const umbY = getTerrainHeight(umbCfg.x, umbCfg.z);
  const umbRoot = new THREE.Group();
  umbRoot.name = 'beach_umbrella_root';
  umbRoot.position.set(umbCfg.x, umbY - 0.08, umbCfg.z);
  group.add(umbRoot);

  // Sand anchor collar
  const umbAnchor = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.24, 0.14, 10),
    createToonMaterial(0xefdaac, { steps: 3 })
  );
  umbAnchor.position.y = 0.08;
  umbRoot.add(umbAnchor);

  const umbSwayPivot = new THREE.Group();
  umbSwayPivot.name = 'beach_umbrella_swayPivot';
  umbRoot.add(umbSwayPivot);

  const poleTiltX = 0.16;
  const poleTiltZ = -0.18; // leans cozily toward the beach chair!
  umbSwayPivot.rotation.set(poleTiltX, 0, poleTiltZ);

  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.058, 0.072, 3.65, 10),
    poleWoodMat
  );
  pole.position.y = 1.82;
  pole.castShadow = true;
  pole.receiveShadow = true;
  umbSwayPivot.add(pole);

  const canopyGroup = new THREE.Group();
  canopyGroup.position.y = 3.12;
  umbSwayPivot.add(canopyGroup);

  let umbBounceTimer = -1;
  const UMB_BOUNCE_DURATION = 0.85;
  function triggerUmbrellaBounce(): void {
    umbBounceTimer = 0;
  }

  const panelGeo = createUmbrellaPanelGeometry(2.05, 0.56);
  const panelYellowMat = createToonMaterial(COLORS.sunnyYellow, {
    steps: 3,
    side: THREE.DoubleSide,
  });
  const panelCreamMat = createToonMaterial(COLORS.cream, {
    steps: 3,
    side: THREE.DoubleSide,
  });

  const ribGeo = new THREE.CylinderGeometry(0.018, 0.018, 1.85, 6);
  ribGeo.rotateX(Math.PI / 2 + 0.25);

  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    const panel = new THREE.Mesh(panelGeo, i % 2 === 0 ? panelYellowMat : panelCreamMat);
    panel.rotation.y = angle;
    panel.castShadow = true;
    panel.receiveShadow = true;
    canopyGroup.add(panel);

    // Subtle wooden rib underneath seam
    const rib = new THREE.Mesh(ribGeo, poleWoodMat);
    rib.position.set(Math.sin(angle) * 0.92, 0.25, Math.cos(angle) * 0.92);
    rib.rotation.y = angle;
    canopyGroup.add(rib);
  }

  // Sunny wooden finial ball atop the umbrella
  const finial = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), yellowMat);
  finial.position.y = 0.72;
  finial.castShadow = true;
  addInkOutline(finial, 1.07);
  canopyGroup.add(finial);

  // =========================================================================
  // 4. BEACH EXTRAS: Striped Towel, Starfish, Seashells, Cooler & Flip-Flops
  // =========================================================================
  const towelCfg = BEACH_PROPS.towel;
  const towelGeo = new THREE.PlaneGeometry(1.5, 2.35, 10, 14);
  towelGeo.rotateX(-Math.PI / 2);
  // Sample exact terrain height under every vertex so the towel drapes smoothly over the sloped sand!
  const tPos = towelGeo.attributes.position as THREE.BufferAttribute;
  const cosT = Math.cos(towelCfg.rotationY);
  const sinT = Math.sin(towelCfg.rotationY);
  for (let i = 0; i < tPos.count; i++) {
    const lx = tPos.getX(i);
    const lz = tPos.getZ(i);
    const wx = towelCfg.x + lx * cosT + lz * sinT;
    const wz = towelCfg.z - lx * sinT + lz * cosT;
    const ripple = Math.sin(lx * 5.0 + lz * 2.5) * 0.012;
    tPos.setY(i, getTerrainHeight(wx, wz) + 0.045 + ripple);
  }
  tPos.needsUpdate = true;
  towelGeo.computeVertexNormals();

  const towelMat = createToonMaterial(0xffffff, {
    map: createStripeTexture('#29A9C9', '#FCF8EE', '#7AD8E0', 7),
    steps: 3,
    side: THREE.DoubleSide,
  });
  const towelMesh = new THREE.Mesh(towelGeo, towelMat);
  towelMesh.name = 'beach_towel';
  towelMesh.position.set(towelCfg.x, 0, towelCfg.z);
  towelMesh.rotation.y = towelCfg.rotationY;
  towelMesh.receiveShadow = true;
  towelMesh.castShadow = false;
  group.add(towelMesh);

  // Tiny fringe tassels along both ends of the towel
  const fringeGeo = new THREE.CylinderGeometry(0.018, 0.014, 0.14, 6);
  fringeGeo.rotateX(Math.PI / 2);
  for (const endZ of [-1.2, 1.2]) {
    for (let f = -5; f <= 5; f++) {
      const lx = f * 0.135;
      const wx = towelCfg.x + lx * cosT + endZ * sinT;
      const wz = towelCfg.z - lx * sinT + endZ * cosT;
      const tassel = new THREE.Mesh(fringeGeo, creamMat);
      tassel.position.set(wx, getTerrainHeight(wx, wz) + 0.04, wz);
      tassel.rotation.y = towelCfg.rotationY;
      group.add(tassel);
    }
  }

  // Cute Coral Starfish near the towel/surfboard
  const starX = 17.85;
  const starZ = 1.05;
  const starfish = new THREE.Mesh(
    createStarfishGeometry(),
    createToonMaterial(COLORS.starfish, { steps: 3 })
  );
  starfish.name = 'beach_starfish';
  starfish.position.set(starX, getTerrainHeight(starX, starZ) + 0.01, starZ);
  alignObjectToNormal(starfish, starX, starZ, 0.65, 1.0);
  starfish.castShadow = true;
  starfish.receiveShadow = true;
  addInkOutline(starfish, 1.06);
  group.add(starfish);

  // 5 Stylized Seashells scattered organically on the sand
  const shellGeo = new THREE.SphereGeometry(0.14, 10, 8);
  const shellMats = [
    createToonMaterial(COLORS.shellA, { steps: 3 }),
    createToonMaterial(COLORS.shellB, { steps: 3 }),
    createToonMaterial(COLORS.shellC, { steps: 3 }),
  ];
  const shellSpots = [
    { x: 17.2, z: 3.1, s: 1.05, r: 0.4, m: 0 },
    { x: 18.0, z: -0.6, s: 0.85, r: 1.9, m: 1 },
    { x: 15.6, z: 1.9, s: 0.92, r: -0.8, m: 2 },
    { x: 17.6, z: -2.2, s: 0.78, r: 2.5, m: 0 },
    { x: 16.0, z: 2.8, s: 0.72, r: 1.1, m: 1 },
  ];
  for (const s of shellSpots) {
    const shell = new THREE.Mesh(shellGeo, shellMats[s.m]);
    shell.scale.set(1.2 * s.s, 0.5 * s.s, 1.0 * s.s);
    shell.position.set(s.x, getTerrainHeight(s.x, s.z) + 0.025 * s.s, s.z);
    alignObjectToNormal(shell, s.x, s.z, s.r, 1.0);
    shell.castShadow = true;
    shell.receiveShadow = true;
    group.add(shell);
  }

  // Retro Turquoise & Cream Beach Cooler beside the chair
  const coolerX = chairCfg.x - 1.3;
  const coolerZ = chairCfg.z - 0.55;
  const coolerGroup = new THREE.Group();
  coolerGroup.name = 'beach_cooler';
  coolerGroup.position.set(coolerX, getTerrainHeight(coolerX, coolerZ) - 0.03, coolerZ);
  alignObjectToNormal(coolerGroup, coolerX, coolerZ, 0.35, 0.7);
  group.add(coolerGroup);

  const coolerBody = new THREE.Mesh(
    new THREE.BoxGeometry(0.86, 0.54, 0.54),
    createToonMaterial(COLORS.coolerBody, { steps: 3 })
  );
  coolerBody.position.y = 0.27;
  coolerBody.castShadow = true;
  coolerBody.receiveShadow = true;
  addInkOutline(coolerBody, 1.035);
  coolerGroup.add(coolerBody);

  const coolerLid = new THREE.Mesh(
    new THREE.BoxGeometry(0.92, 0.14, 0.6),
    createToonMaterial(COLORS.coolerLid, { steps: 3 })
  );
  coolerLid.position.y = 0.59;
  coolerLid.castShadow = true;
  coolerGroup.add(coolerLid);

  const latch = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 0.04), coralMat);
  latch.position.set(0, 0.52, 0.29);
  coolerGroup.add(latch);

  const handleGeo = new THREE.BoxGeometry(0.06, 0.08, 0.28);
  const hL = new THREE.Mesh(handleGeo, creamMat);
  hL.position.set(-0.45, 0.43, 0);
  coolerGroup.add(hL);
  const hR = new THREE.Mesh(handleGeo, creamMat);
  hR.position.set(0.45, 0.43, 0);
  coolerGroup.add(hR);

  // Cute Pair of Coastal Flip-Flops tucked beside the chair/towel
  const buildFlipFlop = (fx: number, fz: number, yaw: number): void => {
    const ff = new THREE.Group();
    const sole = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.075, 0.2, 4, 10),
      yellowMat
    );
    sole.scale.set(1.0, 0.35, 1.0);
    sole.rotation.x = Math.PI / 2;
    sole.castShadow = true;
    ff.add(sole);

    const strap = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.018, 6, 12, Math.PI), coralMat);
    strap.position.set(0, 0.025, 0.03);
    strap.rotation.y = Math.PI / 2;
    strap.rotation.z = 0.4;
    ff.add(strap);

    ff.position.set(fx, getTerrainHeight(fx, fz) + 0.028, fz);
    alignObjectToNormal(ff, fx, fz, yaw, 0.9);
    group.add(ff);
  };
  buildFlipFlop(chairCfg.x + 0.82, chairCfg.z + 0.62, 0.3);
  buildFlipFlop(chairCfg.x + 0.98, chairCfg.z + 0.42, 0.05);

  // =========================================================================
  // 5. THREE CURVED COASTAL PALM TREES (segmented trunks, coconuts, swaying fronds)
  // =========================================================================
  interface PalmFrondAnim {
    pivot: THREE.Group;
    baseRotX: number;
    baseRotZ: number;
    phase: number;
    amp: number;
  }
  const frondAnims: PalmFrondAnim[] = [];

  const frondGeo = createPalmFrondGeometry(2.95, 0.78);
  const coconutGeo = new THREE.SphereGeometry(0.22, 10, 8);
  const trunkSegGeo = new THREE.CylinderGeometry(0.24, 0.31, 0.78, 9);
  const trunkCollarGeo = new THREE.TorusGeometry(0.28, 0.05, 6, 10);
  trunkCollarGeo.rotateX(Math.PI / 2);

  BEACH_PROPS.palms.forEach((palm, pIdx) => {
    const px = palm.x;
    const pz = palm.z;
    const py = getTerrainHeight(px, pz);

    const palmGroup = new THREE.Group();
    palmGroup.name = `beach_palm_${pIdx}`;
    palmGroup.position.set(px, py - 0.3, pz);
    palmGroup.scale.setScalar(palm.scale);
    group.add(palmGroup);

    // Build curved trunk spline leaning gracefully toward the ocean/breeze
    const dirAngle = pIdx === 0 ? 0.35 : pIdx === 1 ? -0.42 : 0.18;
    const leanDist = 1.65 + Math.abs(palm.lean) * 3.4;
    const leanSign = palm.lean >= 0 ? 1 : -1;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(Math.cos(dirAngle) * leanDist * 0.25 * leanSign, 2.0, Math.sin(dirAngle) * 0.5),
      new THREE.Vector3(Math.cos(dirAngle) * leanDist * 0.72 * leanSign, 4.1, Math.sin(dirAngle) * 0.9),
      new THREE.Vector3(Math.cos(dirAngle) * leanDist * leanSign, 6.0, Math.sin(dirAngle) * 1.1),
    ]);

    const segments = 9;
    const tangent = new THREE.Vector3();
    const upAxis = new THREE.Vector3(0, 1, 0);
    for (let s = 0; s < segments; s++) {
      const t = (s + 0.5) / segments;
      const pt = curve.getPoint(t);
      curve.getTangent(t, tangent);

      const segMesh = new THREE.Mesh(
        trunkSegGeo,
        s % 2 === 0 ? palmTrunkLightMat : palmTrunkDarkMat
      );
      const taper = 1.0 - t * 0.42;
      segMesh.scale.set(taper * (s === 0 ? 1.25 : 1.0), 1.08, taper * (s === 0 ? 1.25 : 1.0));
      segMesh.position.copy(pt);
      segMesh.quaternion.setFromUnitVectors(upAxis, tangent);
      segMesh.castShadow = true;
      segMesh.receiveShadow = true;
      palmGroup.add(segMesh);

      if (s > 0 && s < segments - 1) {
        const ring = new THREE.Mesh(trunkCollarGeo, palmTrunkDarkMat);
        ring.position.copy(pt);
        ring.quaternion.copy(segMesh.quaternion);
        ring.scale.setScalar(taper * 0.98);
        palmGroup.add(ring);
      }
    }

    // Crown top with cluster of coconuts + 7 swaying arched palm fronds
    const crownPos = curve.getPoint(1);
    const crown = new THREE.Group();
    crown.position.copy(crownPos);
    palmGroup.add(crown);

    const cocoCount = 4;
    for (let c = 0; c < cocoCount; c++) {
      const ca = (c / cocoCount) * Math.PI * 2 + pIdx * 0.6;
      const coco = new THREE.Mesh(coconutGeo, coconutMat);
      coco.position.set(Math.cos(ca) * 0.25, -0.18 + (c % 2) * 0.08, Math.sin(ca) * 0.25);
      coco.castShadow = true;
      crown.add(coco);
    }

    const frondCount = 7;
    for (let f = 0; f < frondCount; f++) {
      const fa = (f / frondCount) * Math.PI * 2 + pIdx * 0.45;
      const frondPivot = new THREE.Group();
      frondPivot.rotation.y = fa;
      const baseRotX = -0.18 - (f % 2) * 0.2;
      const baseRotZ = (f % 3 - 1) * 0.05;
      frondPivot.rotation.x = baseRotX;
      frondPivot.rotation.z = baseRotZ;
      crown.add(frondPivot);

      const frond = new THREE.Mesh(
        frondGeo,
        f % 2 === 0 ? palmLeafAMat : palmLeafBMat
      );
      frond.scale.setScalar(0.92 + (f % 3) * 0.09);
      frond.castShadow = true;
      frond.receiveShadow = true;
      frondPivot.add(frond);

      frondAnims.push({
        pivot: frondPivot,
        baseRotX,
        baseRotZ,
        phase: pIdx * 2.1 + f * 0.85,
        amp: 0.065 + (f % 2) * 0.025,
      });
    }
  });

  // =========================================================================
  // 5b. OCEAN-MATCHED CEL-SHADED BREAKING WAVE SURGE (washes surfboard & shark ashore!)
  // =========================================================================
  const WAVE_WIDTH = 14.0;
  const WAVE_LENGTH = 21.5;
  const WAVE_SEG_X = 24;
  const WAVE_SEG_Z = 32;
  const waveGeo = new THREE.PlaneGeometry(WAVE_WIDTH, WAVE_LENGTH, WAVE_SEG_X, WAVE_SEG_Z);
  waveGeo.rotateX(-Math.PI / 2);

  const wavePosAttr = waveGeo.attributes.position as THREE.BufferAttribute;
  const waveUvAttr = waveGeo.attributes.uv as THREE.BufferAttribute;
  const waveBaseLocalX = new Float32Array(wavePosAttr.count);
  const waveBaseLocalZ = new Float32Array(wavePosAttr.count);
  const waveCrestArray = new Float32Array(wavePosAttr.count);

  for (let i = 0; i < wavePosAttr.count; i++) {
    const lx = wavePosAttr.getX(i); // -WAVE_WIDTH/2 (shore) .. +WAVE_WIDTH/2 (sea)
    const lz = wavePosAttr.getZ(i);
    waveBaseLocalX[i] = lx;
    waveBaseLocalZ[i] = lz;

    // Explicit UVs: u = 0 at leading beach edge (-X) -> 1 at offshore tail (+X), v = 0..1 along Z
    const u = (lx + WAVE_WIDTH * 0.5) / WAVE_WIDTH;
    const v = (lz + WAVE_LENGTH * 0.5) / WAVE_LENGTH;
    waveUvAttr.setXY(i, u, v);
  }
  waveUvAttr.needsUpdate = true;

  const waveCrestAttr = new THREE.BufferAttribute(waveCrestArray, 1);
  waveGeo.setAttribute('aCrest', waveCrestAttr);

  const waveUniforms = {
    uTime: { value: 0 },
    uOpacity: { value: 0 },
    uFoamBoost: { value: 1.0 },
  };

  const waveMat = new THREE.ShaderMaterial({
    uniforms: waveUniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute float aCrest;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying float vCrest;

      void main() {
        vUv = uv;
        vCrest = aCrest;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uOpacity;
      uniform float uFoamBoost;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying float vCrest;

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

        // Exact createOcean() coastal turquoise & white-wash palette
        vec3 colShallow = vec3(0.28, 0.85, 0.84); // #47D9D6
        vec3 colMid = vec3(0.14, 0.65, 0.84);     // #24A6D6
        vec3 colFoam = vec3(0.97, 0.99, 1.0);

        float bodyBlend = smoothstep(0.08, 0.68, vUv.x);
        vec3 waterCol = mix(colShallow, colMid, bodyBlend);

        // Two shared noise lookups matching createOcean()
        float nA = valueNoise(xz * 0.24 + vec2(uTime * 0.16, -uTime * 0.12));
        float nB = valueNoise(xz * 0.52 + vec2(uTime * 0.18, -uTime * 0.20));
        float foamNoise = valueNoise(vec2(xz.x * 0.72 + uTime * 1.15, xz.y * 0.58 - uTime * 0.28));

        // Stepped cel water caustic shimmer
        float caustic = smoothstep(0.60, 0.67, nA * 0.58 + nB * 0.42);
        waterCol = mix(waterCol, colShallow * 1.15, caustic * 0.26);

        // Crisp stepped cel white-wash foam along the wavy leading beach edge
        float leadEdge = 0.22 + (foamNoise - 0.5) * 0.12;
        float leadingFoam = 1.0 - smoothstep(leadEdge - 0.03, leadEdge + 0.025, vUv.x);

        // Frothy lacy trailing foam webs behind the lip
        float laceSignal =
          sin(vUv.x * 24.0 + foamNoise * 3.8 + uTime * 2.6) * 0.22 +
          (nB * 0.60 + foamNoise * 0.40);
        float trailingLace =
          smoothstep(0.56, 0.64, laceSignal) *
          (1.0 - smoothstep(0.24, 0.86, vUv.x));

        // Bright white foam along the breaking crest curl
        float crestFoam = smoothstep(0.28, 0.68, vCrest * uFoamBoost + (foamNoise - 0.5) * 0.20);

        float foam = clamp(max(leadingFoam, max(trailingLace * 0.88, crestFoam)), 0.0, 1.0);
        waterCol = mix(waterCol, colFoam, foam * 0.94);

        // Soft organic leading cutout, back sea fade & +/-Z shoreline wing feathering
        float edgeCutoff = max(0.0, (nB - 0.5) * 0.055);
        float alphaLead = smoothstep(edgeCutoff, edgeCutoff + 0.045, vUv.x);
        float alphaBack = smoothstep(1.0, 0.72, vUv.x);
        float alphaWings = smoothstep(0.0, 0.16, vUv.y) * smoothstep(1.0, 0.84, vUv.y);
        float alpha = uOpacity * alphaLead * alphaBack * alphaWings;
        if (alpha < 0.01) discard;

        gl_FragColor = vec4(waterCol, alpha);
      }
    `,
  });
  const waveMesh = new THREE.Mesh(waveGeo, waveMat);
  waveMesh.name = 'beach_washup_wave';
  waveMesh.visible = false;
  waveMesh.frustumCulled = false;
  waveMesh.receiveShadow = false;
  waveMesh.castShadow = false;
  group.add(waveMesh);

  // Pooled tumbling cel-shaded white foam crest puffs along the breaking wave lip
  const FOAM_PUFF_COUNT = 14;
  const foamPuffGeo = new THREE.SphereGeometry(0.42, 10, 8);
  const foamPuffMat = createToonMaterial(0xf7fcff, { steps: 3 });
  const foamPuffInst = new THREE.InstancedMesh(foamPuffGeo, foamPuffMat, FOAM_PUFF_COUNT);
  foamPuffInst.name = 'beach_wave_foam_puffs';
  foamPuffInst.visible = false;
  foamPuffInst.frustumCulled = false;
  foamPuffInst.castShadow = false;
  foamPuffInst.receiveShadow = false;
  group.add(foamPuffInst);

  interface FoamPuffSeed {
    zFrac: number;
    xJitter: number;
    phase: number;
    baseScale: number;
    rollSpeed: number;
  }
  const foamPuffSeeds: FoamPuffSeed[] = [];
  for (let i = 0; i < FOAM_PUFF_COUNT; i++) {
    const zFrac = -0.68 + (i / (FOAM_PUFF_COUNT - 1)) * 1.36;
    foamPuffSeeds.push({
      zFrac,
      xJitter: (Math.sin(i * 4.3) * 0.5) * 0.45,
      phase: i * 1.17,
      baseScale: 0.72 + ((i * 37) % 10) * 0.065,
      rollSpeed: 3.2 + (i % 4) * 0.65,
    });
  }

  // =========================================================================
  // 6. ANIMATION STATE & ZERO-ALLOCATION UPDATE LOOP
  // =========================================================================
  let surfHighlighted = false;
  let surfHighlightBlend = 0;
  let waveActive = false;
  let waveTime = 0;
  let waveBreakSplashFired = false;
  const WAVE_DURATION = 2.85;
  const WAVE_SURGE_END = 1.20;
  const WAVE_CENTER_Z = 2.4;

  function triggerSurfboardAnimation(): void {
    waveActive = true;
    waveTime = 0;
    waveBreakSplashFired = false;
    waveMesh.visible = true;
    foamPuffInst.visible = true;
    waveUniforms.uOpacity.value = 0.01;
    waveUniforms.uFoamBoost.value = 1.0;
  }

  function setSurfboardHighlight(active: boolean): void {
    surfHighlighted = active;
  }

  function update(dt: number, elapsed: number, showHints = true): void {
    const safeDt = Math.min(Math.max(dt, 0.0001), 0.05);

    // 1. Surfboard pulsing 3D glow outline (Free Look mode only!)
    const targetH = surfHighlighted ? 1 : 0;
    surfHighlightBlend += (targetH - surfHighlightBlend) * (1 - Math.exp(-safeDt * 10));
    updateGlowOutlineRig(surfGlowRig, elapsed, 3.8, 3.1, showHints, surfHighlightBlend);

    // 2. Rolling ocean-matched breaking wave surge + foam puffs + wet-sand surfboard wobble
    if (waveActive) {
      waveTime += safeDt;
      const t = waveTime / WAVE_DURATION;

      if (t >= 1.0) {
        waveActive = false;
        waveMesh.visible = false;
        foamPuffInst.visible = false;
        waveUniforms.uOpacity.value = 0;
        surfAnimPivot.position.y = surfBaseY;
        surfAnimPivot.scale.set(1, 1, 1);
        surfAnimPivot.rotation.set(surfBaseTiltX, surfBaseRotY, surfBaseTiltZ);
        splashRingMat.opacity = 0;
        splashRingInnerMat.opacity = 0;
      } else {
        let waveFrontX: number;
        let crestHeight: number;
        let washThickness: number;
        let opacity: number;
        let foamBoost: number;
        let puffEnv: number;

        if (waveTime < WAVE_SURGE_END) {
          // Surge west up the beach past the surfboard (front 25.5 -> 16.2, water covers ~16.2..30.2!)
          const u = waveTime / WAVE_SURGE_END;
          const ease = 1 - Math.pow(1 - u, 2.15);
          waveFrontX = 25.5 + (16.2 - 25.5) * ease;
          crestHeight = 1.12 * Math.sin(Math.min(1, u * 1.12) * Math.PI * 0.85);
          washThickness = 0.16 + 0.08 * Math.sin(u * Math.PI);
          opacity = Math.min(0.96, u * 3.8);
          foamBoost = 0.95 + 0.45 * Math.sin(u * Math.PI);
          puffEnv = Math.sin(Math.min(1, u * 1.05) * Math.PI);
          if (!waveBreakSplashFired && u >= 0.56) {
            waveBreakSplashFired = true;
            spawnSplashBurst(1.0);
          }
        } else {
          // Brief peak linger, then dissolve and slide smoothly back to sea (16.2 -> 25.8)
          const u = (waveTime - WAVE_SURGE_END) / (WAVE_DURATION - WAVE_SURGE_END);
          const slideU = u < 0.16 ? 0 : (u - 0.16) / 0.84;
          const ease = slideU * slideU * (3 - 2 * slideU);
          waveFrontX = 16.2 + (25.8 - 16.2) * ease;
          crestHeight = 0.34 * Math.pow(1 - u, 1.5);
          washThickness = 0.18 * (1 - u * 0.45);
          opacity = 0.95 * Math.pow(1 - u, 1.25);
          foamBoost = 1.15 - u * 0.45;
          puffEnv = Math.max(0, 1 - u * 1.65);
        }

        const waveCenterX = waveFrontX + WAVE_WIDTH * 0.5;
        waveUniforms.uTime.value = elapsed;
        waveUniforms.uOpacity.value = opacity;
        waveUniforms.uFoamBoost.value = foamBoost;

        const pCount = wavePosAttr.count;
        for (let i = 0; i < pCount; i++) {
          const lx = waveBaseLocalX[i];
          const lz = waveBaseLocalZ[i];
          const zNorm = lz / (WAVE_LENGTH * 0.5); // -1..1
          const curveOffset =
            zNorm * zNorm * 1.85 + Math.sin(lz * 0.72 + elapsed * 3.1) * 0.34;
          const wx = waveCenterX + lx + curveOffset;
          const wz = WAVE_CENTER_Z + lz;
          const edgeFadeZ = Math.max(0, 1 - zNorm * zNorm);

          // u = 0 at leading beach edge (-X) -> 1 at offshore tail (+X)
          const u = (lx + WAVE_WIDTH * 0.5) / WAVE_WIDTH;
          const crestProfile =
            Math.exp(-Math.pow((u - 0.18) / 0.14, 2)) * edgeFadeZ +
            Math.exp(-Math.pow((u - 0.42) / 0.24, 2)) * 0.22 * edgeFadeZ;
          const ripple = Math.sin(u * Math.PI * 3.0 + elapsed * 4.2) * 0.045 * edgeFadeZ;
          const sideTuck = (1 - edgeFadeZ) * -0.14;
          const groundY = getTerrainHeight(wx, wz);
          const wy =
            Math.max(SEA_LEVEL + 0.03, groundY + washThickness) +
            crestHeight * crestProfile +
            ripple +
            sideTuck;

          wavePosAttr.setXYZ(i, wx, wy, wz);
          waveCrestArray[i] = Math.min(1.0, crestProfile * (crestHeight / 0.85));
        }
        wavePosAttr.needsUpdate = true;
        waveCrestAttr.needsUpdate = true;
        waveGeo.computeVertexNormals();

        // Tumbling white cel-shaded foam puffs riding the breaking crest lip
        for (let i = 0; i < FOAM_PUFF_COUNT; i++) {
          const p = foamPuffSeeds[i];
          const zNorm = p.zFrac;
          const lz = zNorm * (WAVE_LENGTH * 0.5);
          const curveOffset =
            zNorm * zNorm * 1.85 + Math.sin(lz * 0.72 + elapsed * 3.1) * 0.34;
          const crestLocalX = -WAVE_WIDTH * 0.5 + WAVE_WIDTH * 0.17;
          const px =
            waveCenterX +
            crestLocalX +
            curveOffset +
            p.xJitter +
            Math.sin(elapsed * p.rollSpeed + p.phase) * 0.24;
          const pz = WAVE_CENTER_Z + lz;
          const edgeFadeZ = Math.max(0, 1 - zNorm * zNorm);
          const groundY = getTerrainHeight(px, pz);
          const bounce = Math.abs(Math.sin(elapsed * p.rollSpeed + p.phase)) * 0.22;
          const py =
            Math.max(SEA_LEVEL + 0.05, groundY + washThickness) +
            crestHeight * 0.88 * edgeFadeZ +
            bounce * puffEnv;
          const s = Math.max(0.0001, p.baseScale * puffEnv * edgeFadeZ * (0.8 + bounce * 0.9));
          tmpPos.set(px, py, pz);
          tmpScale.set(s * 1.25, s * 0.78, s * 1.15);
          tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
          foamPuffInst.setMatrixAt(i, tmpMat4);
        }
        foamPuffInst.instanceMatrix.needsUpdate = true;

        // Playful wet-sand surf wobble as the wave washes around the surfboard
        if (t >= 0.18 && t <= 0.78) {
          const w = (t - 0.18) / 0.60;
          const env = Math.sin(w * Math.PI);
          surfAnimPivot.position.y = surfBaseY + env * 0.18;
          surfAnimPivot.rotation.set(
            surfBaseTiltX + Math.sin(w * Math.PI * 3.2) * 0.16 * env,
            surfBaseRotY + Math.sin(w * Math.PI * 2.0) * 0.10 * env,
            surfBaseTiltZ + Math.cos(w * Math.PI * 3.6) * 0.18 * env
          );
        } else if (t > 0.78) {
          const w = (t - 0.78) / 0.22;
          const damp = Math.exp(-w * 4.8);
          surfAnimPivot.position.y = surfBaseY;
          surfAnimPivot.rotation.set(
            surfBaseTiltX + Math.sin(w * Math.PI * 4) * 0.06 * damp,
            surfBaseRotY,
            surfBaseTiltZ + Math.cos(w * Math.PI * 4) * 0.08 * damp
          );
        } else {
          surfAnimPivot.position.y = surfBaseY;
          surfAnimPivot.rotation.set(surfBaseTiltX, surfBaseRotY, surfBaseTiltZ);
        }

        // Expanding foam rings around the surfboard tail as the wave hits
        if (t >= 0.20 && t < 0.70) {
          const sr = (t - 0.20) / 0.50;
          splashRing.scale.setScalar(0.65 + sr * 2.8);
          splashRingMat.opacity = (1 - sr) * 0.88;
          splashRingInner.scale.setScalar(0.5 + sr * 2.15);
          splashRingInnerMat.opacity = (1 - sr) * 0.75;
        } else {
          splashRingMat.opacity = 0;
          splashRingInnerMat.opacity = 0;
        }
      }
    } else {
      // Subtle sunlit breathing sway on idle surfboard
      surfAnimPivot.position.y = surfBaseY;
      surfAnimPivot.rotation.set(
        surfBaseTiltX,
        surfBaseRotY,
        surfBaseTiltZ + Math.sin(elapsed * 1.3) * 0.018
      );
      splashRingMat.opacity = 0;
      splashRingInnerMat.opacity = 0;
    }

    // 3. Pooled cel water droplets update (zero allocations!)
    let anyDropletAlive = false;
    for (let i = 0; i < DROPLET_COUNT; i++) {
      const d = droplets[i];
      if (d.life > 0) {
        anyDropletAlive = true;
        d.life -= safeDt;
        d.vy -= 9.8 * safeDt;
        d.x += d.vx * safeDt;
        d.y += d.vy * safeDt;
        d.z += d.vz * safeDt;
        const lifeFrac = d.life > 0 ? d.life / d.maxLife : 0;
        const s = d.scale * Math.sin(Math.min(1, lifeFrac * 1.4) * Math.PI * 0.5) * lifeFrac;
        tmpPos.set(d.x, Math.max(0.02, d.y), d.z);
        tmpScale.setScalar(Math.max(0.0001, s));
      } else {
        tmpPos.set(0, -10, 0);
        tmpScale.set(0, 0, 0);
      }
      tmpMat4.compose(tmpPos, tmpQuat, tmpScale);
      dropletInst.setMatrixAt(i, tmpMat4);
    }
    if (anyDropletAlive || waveActive) {
      dropletInst.instanceMatrix.needsUpdate = true;
    }

    // 4. Gently swaying beach umbrella in the coastal breeze (+ elastic bounce when hit!)
    let extraTiltX = 0;
    let extraTiltZ = 0;
    if (umbBounceTimer >= 0) {
      umbBounceTimer += safeDt;
      if (umbBounceTimer >= UMB_BOUNCE_DURATION) {
        umbBounceTimer = -1;
        canopyGroup.scale.set(1, 1, 1);
      } else {
        const u = umbBounceTimer / UMB_BOUNCE_DURATION;
        const decay = Math.exp(-u * 4.2);
        const s = Math.sin(u * Math.PI * 5.2) * decay;
        canopyGroup.scale.set(1 + s * 0.14, 1 - s * 0.18, 1 + s * 0.14);
        extraTiltX = -Math.sin(u * Math.PI * 3.8) * decay * 0.14;
        extraTiltZ = Math.sin(u * Math.PI * 4.2) * decay * 0.22;
      }
    }
    umbSwayPivot.rotation.x = poleTiltX + Math.sin(elapsed * 1.45) * 0.026 + extraTiltX;
    umbSwayPivot.rotation.z = poleTiltZ + Math.cos(elapsed * 1.12 + 0.6) * 0.032 + extraTiltZ;

    // 5. Gently swaying palm tree fronds with staggered breeze phases
    for (let i = 0; i < frondAnims.length; i++) {
      const f = frondAnims[i];
      f.pivot.rotation.x = f.baseRotX + Math.sin(elapsed * 1.65 + f.phase) * f.amp;
      f.pivot.rotation.z = f.baseRotZ + Math.cos(elapsed * 1.25 + f.phase * 0.7) * (f.amp * 0.55);
    }
  }

  // Initialize first frame cleanly
  update(0.016, 0);

  return {
    group,
    triggerSurfboardAnimation,
    triggerUmbrellaBounce,
    setSurfboardHighlight,
    update,
  };
}
