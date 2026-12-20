import * as THREE from 'three';
import { SEA_LEVEL, TOTORO_POS } from './terrainMath';
import {
  addGlowOutline,
  addInkOutline,
  createGlowOutlineRig,
  createToonMaterial,
  updateGlowOutlineRig,
} from './toonMaterials';

export { TOTORO_POS };

export interface TotoroStatueHandle {
  group: THREE.Group;
  triggerEasterEgg: () => void;
  triggerHolyLight: () => void;
  setHighlight: (active: boolean) => void;
  update: (dt: number, elapsed: number, showHints?: boolean) => void;
}

function createHolyLightBeamTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0.0, 'rgba(255, 252, 224, 0.0)');
    grad.addColorStop(0.28, 'rgba(255, 244, 180, 0.35)');
    grad.addColorStop(0.68, 'rgba(255, 236, 148, 0.72)');
    grad.addColorStop(0.92, 'rgba(255, 248, 200, 0.85)');
    grad.addColorStop(1.0, 'rgba(255, 252, 232, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 256);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

interface SpiritMote {
  mesh: THREE.Mesh;
  baseAngle: number;
  radius: number;
  baseY: number;
  speed: number;
  bobPhase: number;
  baseScale: number;
}

function tagTotoro(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    child.userData.interactable = 'totoro';
  });
}

/**
 * Giant weathered mossy stone Totoro statue rising from a sea stack south of the
 * tee box — hidden completely behind the initial hero camera as a secret easter egg!
 */
export function createTotoroStatue(): TotoroStatueHandle {
  const group = new THREE.Group();
  group.name = 'totoro_statue_easter_egg';
  group.position.set(TOTORO_POS.x, SEA_LEVEL, TOTORO_POS.z);

  // Face North (Math.PI) so Totoro gazes serenely back at the island & golfer
  const statueRoot = new THREE.Group();
  statueRoot.name = 'totoro_statue_facing';
  statueRoot.rotation.y = Math.PI;
  group.add(statueRoot);

  // Shared BotW weathered granite & moss toon palette
  const stoneMainMat = createToonMaterial('#8B9088', { steps: 4 });
  const stoneDarkMat = createToonMaterial('#6E736B', { steps: 3 });
  const stoneBellyMat = createToonMaterial('#BEBFA9', { steps: 3 });
  const rockBaseMat = createToonMaterial('#72776F', { steps: 4 });
  const mossMainMat = createToonMaterial('#5DA845', { steps: 3 });
  const mossBrightMat = createToonMaterial('#7AC452', { steps: 3 });
  const leafMat = createToonMaterial('#4B9A46', { steps: 4, side: THREE.DoubleSide });
  const eyeWhiteMat = createToonMaterial('#F2F0E4', { steps: 3 });
  const noseDarkMat = createToonMaterial('#3B3E3A', { steps: 3 });

  // Emissive chevron/pupil glow materials awakened by clicking Totoro
  const runeMat = createToonMaterial('#5A6058', {
    steps: 3,
    emissive: new THREE.Color('#8CFFCF'),
    emissiveIntensity: 0.0,
  });
  const pupilMat = createToonMaterial('#2A2E29', {
    steps: 3,
    emissive: new THREE.Color('#FFE48C'),
    emissiveIntensity: 0.0,
  });

  // ---------------------------------------------------------------------------
  // 1. Sea-stack rock pedestal rising out of the ocean
  // ---------------------------------------------------------------------------
  const pedestalGroup = new THREE.Group();
  pedestalGroup.name = 'totoro_sea_stack';
  statueRoot.add(pedestalGroup);

  const stackGeo = new THREE.CylinderGeometry(5.8, 8.2, 4.4, 14, 2);
  const stackPos = stackGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < stackPos.count; i++) {
    const vx = stackPos.getX(i);
    const vy = stackPos.getY(i);
    const vz = stackPos.getZ(i);
    const wobble = 1.0 + 0.12 * Math.sin(Math.atan2(vz, vx) * 5.0 + vy * 0.6);
    stackPos.setXYZ(i, vx * wobble, vy, vz * wobble);
  }
  stackPos.needsUpdate = true;
  stackGeo.computeVertexNormals();

  const mainStack = new THREE.Mesh(stackGeo, rockBaseMat);
  mainStack.position.y = -0.15; // submerged below sea level up to y ≈ 2.05
  mainStack.castShadow = true;
  mainStack.receiveShadow = true;
  addInkOutline(mainStack, 1.03, 0x26302a);
  pedestalGroup.add(mainStack);

  // Mossy ledge cap on top of sea stack
  const ledgeCap = new THREE.Mesh(new THREE.CylinderGeometry(5.6, 5.9, 0.45, 14), mossMainMat);
  ledgeCap.position.y = 1.92;
  ledgeCap.receiveShadow = true;
  pedestalGroup.add(ledgeCap);

  // Flanking crag stones around base waterline
  const cragGeo = new THREE.DodecahedronGeometry(2.1, 0);
  const cragSpots: [number, number, number, number, number, number][] = [
    [-6.2, 0.4, 2.2, 1.2, 1.1, 1.0],
    [6.4, 0.25, -1.6, 1.35, 0.9, 1.1],
    [-4.1, 0.35, -5.8, 1.1, 0.95, 1.2],
    [4.4, 0.6, 5.2, 0.95, 1.25, 0.9],
  ];
  for (let i = 0; i < cragSpots.length; i++) {
    const [cx, cy, cz, sx, sy, sz] = cragSpots[i];
    const crag = new THREE.Mesh(cragGeo, stoneDarkMat);
    crag.position.set(cx, cy, cz);
    crag.scale.set(sx, sy, sz);
    crag.rotation.set(i * 0.4, i * 1.1, i * 0.2);
    crag.receiveShadow = true;
    addInkOutline(crag, 1.04, 0x26302a);
    pedestalGroup.add(crag);
  }

  // Animated cel-shaded ocean foam ring pulsing around sea stack waterline
  const foamRingMat = new THREE.MeshBasicMaterial({
    color: 0xf6fcff,
    transparent: true,
    opacity: 0.85,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const foamRing = new THREE.Mesh(new THREE.RingGeometry(7.3, 8.9, 32), foamRingMat);
  foamRing.rotation.x = -Math.PI / 2;
  foamRing.position.y = 0.08;
  group.add(foamRing);

  const outerWaveMat = new THREE.MeshBasicMaterial({
    color: 0xdff8ff,
    transparent: true,
    opacity: 0.55,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const outerWave = new THREE.Mesh(new THREE.RingGeometry(9.1, 9.7, 32), outerWaveMat);
  outerWave.rotation.x = -Math.PI / 2;
  outerWave.position.y = 0.06;
  group.add(outerWave);

  // ---------------------------------------------------------------------------
  // 2. Sculpted Stone Totoro Colossus (seated majestically from y = 2.0 to ~16.5)
  // ---------------------------------------------------------------------------
  const bodyPivot = new THREE.Group();
  bodyPivot.name = 'totoro_body_pivot';
  bodyPivot.position.y = 2.05;
  statueRoot.add(bodyPivot);

  // Shared 4-layer feathered BackSide glow rig for pulsing 3D clickable outline (Free Look only)
  const glowRig = createGlowOutlineRig(0x78ffc4);

  // Plump pear-shaped LatheGeometry body + rounded head
  const profile: THREE.Vector2[] = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(4.2, 0.0),
    new THREE.Vector2(5.1, 1.3),
    new THREE.Vector2(5.45, 3.2),
    new THREE.Vector2(5.2, 5.4),
    new THREE.Vector2(4.5, 7.6),
    new THREE.Vector2(3.85, 9.2),
    new THREE.Vector2(3.45, 10.6),
    new THREE.Vector2(2.75, 11.75),
    new THREE.Vector2(1.4, 12.45),
    new THREE.Vector2(0.0, 12.6),
  ];
  const bodyGeo = new THREE.LatheGeometry(profile, 28);
  // Subtle front-to-back cozy roundness (wider X than Z)
  bodyGeo.scale(1.06, 1.0, 0.92);
  bodyGeo.computeVertexNormals();

  const bodyMesh = new THREE.Mesh(bodyGeo, stoneMainMat);
  bodyMesh.name = 'totoro_torso';
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  addInkOutline(bodyMesh, 1.028, 0x26302a);
  addGlowOutline(bodyMesh, glowRig, 1.15);
  bodyPivot.add(bodyMesh);

  // Lighter carved stone belly oval on the front (+Z)
  const bellyGeo = new THREE.SphereGeometry(4.1, 22, 18);
  const bellyMesh = new THREE.Mesh(bellyGeo, stoneBellyMat);
  bellyMesh.name = 'totoro_belly';
  bellyMesh.position.set(0, 4.45, 2.25);
  bellyMesh.scale.set(0.95, 1.12, 0.72);
  bellyMesh.receiveShadow = true;
  bodyPivot.add(bellyMesh);

  // Iconic Totoro chevron belly markings (3 upper, 4 lower) — glow softly when awakened!
  const chevronArmGeo = new THREE.BoxGeometry(0.62, 0.22, 0.22);
  const addChevron = (x: number, y: number, z: number, scale: number, rotX: number): void => {
    const cg = new THREE.Group();
    cg.position.set(x, y, z);
    cg.rotation.x = rotX;
    cg.scale.setScalar(scale);

    const leftArm = new THREE.Mesh(chevronArmGeo, runeMat);
    leftArm.position.set(-0.22, 0.08, 0);
    leftArm.rotation.z = 0.45;
    cg.add(leftArm);

    const rightArm = new THREE.Mesh(chevronArmGeo, runeMat);
    rightArm.position.set(0.22, 0.08, 0);
    rightArm.rotation.z = -0.45;
    cg.add(rightArm);

    bodyPivot.add(cg);
  };
  // Upper row (3 chevrons)
  addChevron(-1.65, 6.25, 4.66, 1.05, -0.22);
  addChevron(0.0, 6.48, 4.86, 1.15, -0.20);
  addChevron(1.65, 6.25, 4.66, 1.05, -0.22);
  // Lower row (4 chevrons)
  addChevron(-2.25, 4.95, 4.64, 0.92, -0.05);
  addChevron(-0.78, 5.18, 5.06, 0.98, -0.04);
  addChevron(0.78, 5.18, 5.06, 0.98, -0.04);
  addChevron(2.25, 4.95, 4.64, 0.92, -0.05);

  // Tucked stone arms resting calmly at sides
  const armGeo = new THREE.SphereGeometry(1.45, 16, 12);
  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(armGeo, stoneMainMat);
    arm.position.set(side * 4.95, 5.15, 0.65);
    arm.scale.set(0.72, 2.05, 0.92);
    arm.rotation.z = side * -0.22;
    arm.rotation.x = 0.16;
    arm.castShadow = true;
    arm.receiveShadow = true;
    addInkOutline(arm, 1.04, 0x26302a);
    addGlowOutline(arm, glowRig, 0.85);
    bodyPivot.add(arm);
  }

  // Cute stone feet peeking beneath the belly
  const footGeo = new THREE.SphereGeometry(1.5, 14, 10);
  for (const side of [-1, 1]) {
    const foot = new THREE.Mesh(footGeo, stoneDarkMat);
    foot.position.set(side * 2.25, 0.55, 3.65);
    foot.scale.set(0.95, 0.58, 1.25);
    foot.receiveShadow = true;
    addInkOutline(foot, 1.04, 0x26302a);
    bodyPivot.add(foot);
  }

  // Round stone tail at the back (-Z)
  const tail = new THREE.Mesh(new THREE.SphereGeometry(1.9, 14, 12), stoneDarkMat);
  tail.position.set(0, 1.75, -4.45);
  tail.scale.set(1.0, 0.92, 1.15);
  tail.castShadow = true;
  addInkOutline(tail, 1.04, 0x26302a);
  bodyPivot.add(tail);

  // ---------------------------------------------------------------------------
  // 3. Tall Pointed Ears & Iconic Serene Face
  // ---------------------------------------------------------------------------
  const earGeo = new THREE.ConeGeometry(1.05, 3.5, 12);
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(earGeo, stoneMainMat);
    ear.position.set(side * 2.05, 13.35, 0.15);
    ear.rotation.z = side * -0.14;
    ear.rotation.x = 0.08;
    ear.scale.set(0.95, 1.0, 0.72);
    ear.castShadow = true;
    addInkOutline(ear, 1.05, 0x26302a);
    addGlowOutline(ear, glowRig, 0.78);
    bodyPivot.add(ear);
  }

  // Wide round eyes
  const scleraGeo = new THREE.SphereGeometry(0.68, 14, 12);
  const pupilGeo = new THREE.SphereGeometry(0.32, 12, 10);
  for (const side of [-1, 1]) {
    const eye = new THREE.Mesh(scleraGeo, eyeWhiteMat);
    eye.position.set(side * 1.48, 10.32, 3.12);
    eye.scale.set(1.0, 1.0, 0.45);
    addInkOutline(eye, 1.12, 0x26302a);
    bodyPivot.add(eye);

    const pupil = new THREE.Mesh(pupilGeo, pupilMat);
    pupil.position.set(side * 1.46, 10.32, 3.38);
    pupil.scale.set(1.0, 1.0, 0.45);
    bodyPivot.add(pupil);
  }

  // Cute stone oval nose
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.46, 12, 10), noseDarkMat);
  nose.position.set(0, 9.88, 3.68);
  nose.scale.set(1.38, 0.68, 0.6);
  bodyPivot.add(nose);

  // Subtle carved serene smile arc
  const smile = new THREE.Mesh(
    new THREE.TorusGeometry(0.95, 0.085, 8, 20, Math.PI * 0.72),
    noseDarkMat
  );
  smile.position.set(0, 9.52, 3.66);
  smile.rotation.z = Math.PI * 1.14;
  smile.scale.set(1.22, 0.48, 0.55);
  bodyPivot.add(smile);

  // Sculpted stone whiskers (3 on each cheek)
  const whiskerGeo = new THREE.CylinderGeometry(0.08, 0.05, 2.35, 6);
  whiskerGeo.rotateZ(Math.PI / 2);
  const whiskerTilts = [0.22, 0.0, -0.22];
  for (const side of [-1, 1]) {
    for (let w = 0; w < 3; w++) {
      const wh = new THREE.Mesh(whiskerGeo, stoneDarkMat);
      wh.position.set(side * 3.72, 9.65 - w * 0.42, 2.15 - w * 0.1);
      wh.rotation.z = side * whiskerTilts[w];
      wh.rotation.y = side * -0.45;
      bodyPivot.add(wh);
    }
  }

  // ---------------------------------------------------------------------------
  // 4. Giant Leaf Hat & Cozy Moss Patches
  // ---------------------------------------------------------------------------
  const leafGroup = new THREE.Group();
  leafGroup.name = 'totoro_leaf_hat';
  leafGroup.position.set(0, 12.68, 0.2);
  leafGroup.rotation.set(0.14, 0.2, -0.08);
  const leafShape = new THREE.Shape();
  leafShape.moveTo(0, -1.9);
  leafShape.bezierCurveTo(2.1, -1.6, 2.4, 1.3, 0, 2.6);
  leafShape.bezierCurveTo(-2.4, 1.3, -2.1, -1.6, 0, -1.9);
  const leafGeo = new THREE.ExtrudeGeometry(leafShape, {
    depth: 0.18,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.08,
    bevelSegments: 2,
  });
  leafGeo.rotateX(Math.PI / 2);
  const leafMesh = new THREE.Mesh(leafGeo, leafMat);
  leafMesh.castShadow = true;
  addInkOutline(leafMesh, 1.04, 0x243426);
  addGlowOutline(leafMesh, glowRig, 0.68);
  leafGroup.add(leafMesh);

  // Leaf stem curling up
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.95, 8), stoneDarkMat);
  stem.position.set(0, 0.35, -1.85);
  stem.rotation.x = -0.38;
  leafGroup.add(stem);
  bodyPivot.add(leafGroup);

  // Moss patches across shoulders, head & left ear
  const mossPuffGeo = new THREE.SphereGeometry(1, 10, 8);
  const mossPatches: [number, number, number, number, number, number, boolean][] = [
    [-3.6, 8.6, 0.8, 1.7, 0.45, 1.4, false],
    [3.5, 8.2, -0.4, 1.6, 0.42, 1.3, true],
    [-2.05, 12.55, 0.38, 0.58, 0.32, 0.52, true],
    [-4.2, 6.2, -1.6, 1.45, 0.48, 1.15, false],
    [2.1, 12.1, -1.2, 1.3, 0.4, 1.1, false],
    [-3.6, 0.15, 2.2, 1.65, 0.35, 1.35, true],
    [3.9, 0.12, 1.4, 1.45, 0.32, 1.25, false],
  ];
  for (let i = 0; i < mossPatches.length; i++) {
    const [mx, my, mz, sx, sy, sz, bright] = mossPatches[i];
    const m = new THREE.Mesh(mossPuffGeo, bright ? mossBrightMat : mossMainMat);
    m.position.set(mx, my, mz);
    m.scale.set(sx, sy, sz);
    m.receiveShadow = true;
    bodyPivot.add(m);
  }

  // ---------------------------------------------------------------------------
  // 5. Floating Spirit Motes (subtle lazily drifting shrine fireflies)
  // ---------------------------------------------------------------------------
  const moteGeo = new THREE.SphereGeometry(0.28, 8, 6);
  const moteMat = new THREE.MeshBasicMaterial({
    color: 0xbaffde,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  const motes: SpiritMote[] = [];
  for (let i = 0; i < 10; i++) {
    const m = new THREE.Mesh(moteGeo, moteMat);
    group.add(m);
    motes.push({
      mesh: m,
      baseAngle: (i / 10) * Math.PI * 2,
      radius: 6.2 + (i % 3) * 1.4,
      baseY: 4.5 + (i % 5) * 2.1,
      speed: 0.25 + (i % 4) * 0.08,
      bobPhase: i * 1.1,
      baseScale: 0.75 + (i % 3) * 0.35,
    });
  }

  // ---------------------------------------------------------------------------
  // 6. Heavenly Holy Light Beam (shines down from the sky when hit by a ball!)
  // ---------------------------------------------------------------------------
  const holyLightGroup = new THREE.Group();
  holyLightGroup.name = 'totoro_holy_light';
  holyLightGroup.visible = false;
  group.add(holyLightGroup);

  const beamTex = createHolyLightBeamTexture();
  const outerBeamMat = new THREE.MeshBasicMaterial({
    map: beamTex,
    color: 0xffe58f,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const outerBeam = new THREE.Mesh(
    new THREE.CylinderGeometry(4.4, 9.2, 44, 24, 1, true),
    outerBeamMat
  );
  outerBeam.position.y = 21.8;
  holyLightGroup.add(outerBeam);

  const innerBeamMat = new THREE.MeshBasicMaterial({
    map: beamTex,
    color: 0xfffdf0,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const innerBeam = new THREE.Mesh(
    new THREE.CylinderGeometry(2.0, 4.9, 44, 20, 1, true),
    innerBeamMat
  );
  innerBeam.position.y = 21.8;
  holyLightGroup.add(innerBeam);

  // Glowing golden halo hovering gracefully above Totoro's ears & leaf
  const haloMat = new THREE.MeshBasicMaterial({
    color: 0xfff6b8,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const haloRing = new THREE.Mesh(new THREE.TorusGeometry(3.8, 0.24, 10, 32), haloMat);
  haloRing.rotation.x = Math.PI / 2;
  haloRing.position.y = 17.5;
  holyLightGroup.add(haloRing);

  // Radiant golden pool shimmering on the ocean surface around the sea stack
  const poolMat = new THREE.MeshBasicMaterial({
    color: 0xffe896,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const poolDisc = new THREE.Mesh(new THREE.CircleGeometry(10.5, 32), poolMat);
  poolDisc.rotation.x = -Math.PI / 2;
  poolDisc.position.y = 0.14;
  holyLightGroup.add(poolDisc);

  // Generous invisible hitbox for easy clicking from across the island
  const hitbox = new THREE.Mesh(
    new THREE.CylinderGeometry(6.4, 7.6, 17.5, 14),
    new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
      colorWrite: false,
    })
  );
  hitbox.name = 'totoro_hitbox';
  hitbox.position.y = 8.6;
  group.add(hitbox);

  tagTotoro(group);

  // Animation state (zero allocations in update loop)
  let highlightTarget = 0;
  let highlightCurrent = 0;
  let awakenTimer = 0;
  let awakenGlow = 0;
  let holyLightTimer = 0;
  const HOLY_LIGHT_DURATION = 4.6;

  const triggerEasterEgg = (): void => {
    awakenTimer = 3.2;
    awakenGlow = 1.0;
  };

  const triggerHolyLight = (): void => {
    awakenTimer = HOLY_LIGHT_DURATION;
    awakenGlow = 1.0;
    holyLightTimer = HOLY_LIGHT_DURATION;
    holyLightGroup.visible = true;
  };

  const setHighlight = (active: boolean): void => {
    highlightTarget = active ? 1 : 0;
  };

  const update = (dt: number, elapsed: number, showHints = true): void => {
    const safeDt = Math.min(dt, 0.05);

    // Subtle concentric ocean foam pulse around the sea stack base
    const f1 = 1.0 + 0.045 * Math.sin(elapsed * 1.8);
    foamRing.scale.set(f1, f1, 1);
    const f2 = 1.0 + 0.08 * Math.sin(elapsed * 1.4 + 1.2);
    outerWave.scale.set(f2, f2, 1);
    outerWaveMat.opacity = 0.28 + 0.24 * (0.5 + 0.5 * Math.cos(elapsed * 1.4 + 1.2));

    // Pulsing 3D glow outline around Totoro's silhouette (Free Look mode only!)
    highlightCurrent += (highlightTarget - highlightCurrent) * Math.min(1, safeDt * 10);
    updateGlowOutlineRig(glowRig, elapsed, 5.1, 2.8, showHints, highlightCurrent);

    // Easter egg spirit awakening glow + gentle monumental bob
    if (awakenTimer > 0) {
      awakenTimer = Math.max(0, awakenTimer - safeDt);
      awakenGlow = Math.min(1, awakenGlow + safeDt * 3.5);
    } else {
      awakenGlow = Math.max(0, awakenGlow - safeDt * 0.55);
    }

    const idleGlow = 0.06 + 0.04 * Math.sin(elapsed * 1.3);
    runeMat.emissiveIntensity = idleGlow + awakenGlow * 1.15;
    pupilMat.emissiveIntensity = awakenGlow * 0.85;

    if (awakenGlow > 0.01) {
      const s = 1.0 + Math.sin(elapsed * 5.2) * awakenGlow * 0.025;
      bodyPivot.scale.set(s, 1.0 + (s - 1.0) * 1.4, s);
      leafGroup.rotation.z = -0.08 + Math.sin(elapsed * 6.0) * awakenGlow * 0.09;
    } else {
      bodyPivot.scale.set(1, 1, 1);
      leafGroup.rotation.z = -0.08 + Math.sin(elapsed * 0.9) * 0.025;
    }

    // Heavenly Holy Light shaft fade-in / shimmer / gentle fade-out
    if (holyLightTimer > 0) {
      holyLightTimer = Math.max(0, holyLightTimer - safeDt);
      const elapsedLight = HOLY_LIGHT_DURATION - holyLightTimer;
      let intensity = 1.0;
      if (elapsedLight < 0.35) {
        intensity = elapsedLight / 0.35;
      } else if (holyLightTimer < 1.2) {
        intensity = holyLightTimer / 1.2;
      }
      const shimmer = 0.9 + 0.1 * Math.sin(elapsed * 7.5);
      holyLightGroup.visible = true;
      outerBeamMat.opacity = intensity * 0.42 * shimmer;
      innerBeamMat.opacity = intensity * 0.56 * shimmer;
      haloMat.opacity = intensity * 0.92 * shimmer;
      poolMat.opacity = intensity * 0.34 * shimmer;
      outerBeam.rotation.y = elapsed * 0.4;
      innerBeam.rotation.y = -elapsed * 0.7;
      haloRing.position.y = 17.5 + Math.sin(elapsed * 2.8) * 0.32;
      const haloScale = 0.92 + 0.12 * intensity + 0.04 * Math.sin(elapsed * 4.5);
      haloRing.scale.setScalar(haloScale);
      runeMat.emissiveIntensity = Math.max(runeMat.emissiveIntensity, 1.45 * intensity);
      pupilMat.emissiveIntensity = Math.max(pupilMat.emissiveIntensity, 1.1 * intensity);
    } else {
      holyLightGroup.visible = false;
    }

    // Swirling shrine spirit motes (faster & brighter when awakened)
    const speedBoost = 1.0 + awakenGlow * 2.2;
    moteMat.opacity = 0.28 + awakenGlow * 0.65;
    for (let i = 0; i < motes.length; i++) {
      const m = motes[i];
      const ang = m.baseAngle + elapsed * m.speed * speedBoost;
      const rad = m.radius + Math.sin(elapsed * 1.1 + m.bobPhase) * 0.65;
      m.mesh.position.set(
        Math.cos(ang) * rad,
        m.baseY + Math.sin(elapsed * 1.5 + m.bobPhase) * 0.95 + awakenGlow * 1.2,
        Math.sin(ang) * rad
      );
      const ms = m.baseScale * (0.75 + 0.25 * Math.sin(elapsed * 3.0 + m.bobPhase)) * (1 + awakenGlow * 0.55);
      m.mesh.scale.setScalar(ms);
    }
  };

  return {
    group,
    triggerEasterEgg,
    triggerHolyLight,
    setHighlight,
    update,
  };
}
