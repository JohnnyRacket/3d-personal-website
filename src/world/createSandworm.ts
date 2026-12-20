import * as THREE from 'three';
import { getTerrainHeight } from './terrainMath';
import { addInkOutline, createToonMaterial } from './toonMaterials';

export interface SandwormHandle {
  group: THREE.Group;
  triggerSwallow: (
    ballPos: THREE.Vector3,
    onSwallowBall: () => void,
    onComplete: () => void
  ) => void;
  cancel: () => void;
  update: (dt: number, elapsed: number) => void;
}

const TOTAL_DURATION = 2.85;
const RUMBLE_END = 0.80;
const SWALLOW_TIME = 1.48;
const DIVE_START = 1.95;

function clamp01(t: number): number {
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

function easeOutBack(t: number): number {
  const c1 = 1.5;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

function easeInCubic(t: number): number {
  return t * t * t;
}

function easeOutCubic(t: number): number {
  const inv = 1 - t;
  return 1 - inv * inv * inv;
}

interface RippleRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  delay: number;
}

interface SandClump {
  mesh: THREE.Mesh;
  angle: number;
  baseRadius: number;
  baseScale: number;
  phase: number;
}

interface ToothPivot {
  pivot: THREE.Group;
  baseAngle: number;
  openTilt: number;
  closedTilt: number;
}

/**
 * Secret Dune sandworm (Shai-Hulud) easter egg hidden silently beneath the sand trap.
 * Completely invisible (group.visible = false) with zero hints, signs, tooltips, or hitboxes.
 */
export function createSandworm(): SandwormHandle {
  const group = new THREE.Group();
  group.name = 'sandworm_easter_egg';
  group.visible = false;

  // Cel-shaded desert carapace palette
  const segColors = [0x9e7d58, 0x7e6143, 0xb8966d] as const;
  const segMaterials = segColors.map((hex) => createToonMaterial(hex, { steps: 3 }));
  const ridgeMat = createToonMaterial(0x694e34, { steps: 3 });
  const toothMat = createToonMaterial(0xf8f0dc, { steps: 3 });
  const outerMawMat = new THREE.MeshBasicMaterial({ color: 0x1d0b09 });
  const outerMawDoubleMat = new THREE.MeshBasicMaterial({ color: 0x1d0b09, side: THREE.DoubleSide });
  const innerSpiceCoreMat = new THREE.MeshBasicMaterial({ color: 0x9e441a });
  const sandMoundMat = createToonMaterial(0xd9be84, { steps: 3 });
  const sandClumpMat = createToonMaterial(0xc8a96e, { steps: 3 });

  // --- Expanding sand ripples & trembling breach crater (ground level) ---
  const craterGroup = new THREE.Group();
  craterGroup.name = 'sandworm_crater';
  group.add(craterGroup);

  const rippleGeo = new THREE.RingGeometry(0.62, 0.96, 28);
  rippleGeo.rotateX(-Math.PI * 0.5);
  const ripples: RippleRing[] = [];
  for (let i = 0; i < 3; i++) {
    const mat = new THREE.MeshBasicMaterial({
      color: i === 0 ? 0xe5cca0 : 0xc6a66a,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(rippleGeo, mat);
    mesh.position.y = 0.085 + i * 0.015;
    craterGroup.add(mesh);
    ripples.push({ mesh, mat, delay: i * 0.22 });
  }

  // Trembling sand mound that swells before the breach
  const moundGeo = new THREE.SphereGeometry(1.75, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5);
  const mound = new THREE.Mesh(moundGeo, sandMoundMat);
  mound.scale.set(1.0, 0.12, 1.0);
  mound.position.y = -0.18;
  mound.receiveShadow = true;
  craterGroup.add(mound);

  // Dark pit hole revealed once the worm breaches
  const pitGeo = new THREE.CircleGeometry(2.12, 22);
  pitGeo.rotateX(-Math.PI * 0.5);
  const pitMesh = new THREE.Mesh(pitGeo, outerMawMat);
  pitMesh.position.y = 0.08;
  pitMesh.scale.setScalar(0.01);
  craterGroup.add(pitMesh);

  // Collar of bursting golden sand clumps
  const clumps: SandClump[] = [];
  const clumpGeo = new THREE.DodecahedronGeometry(0.42, 0);
  const clumpCount = 10;
  for (let i = 0; i < clumpCount; i++) {
    const angle = (i / clumpCount) * Math.PI * 2 + (i % 2) * 0.16;
    const mesh = new THREE.Mesh(clumpGeo, sandClumpMat);
    const baseRadius = 1.68 + (i % 3) * 0.28;
    const baseScale = 0.72 + (i % 4) * 0.18;
    mesh.position.set(Math.cos(angle) * baseRadius, 0.08, Math.sin(angle) * baseRadius);
    mesh.scale.set(baseScale * 1.15, baseScale * 0.75, baseScale);
    mesh.rotation.set(i * 0.7, angle, i * 0.4);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    addInkOutline(mesh, 1.06, 0x4b3b28);
    craterGroup.add(mesh);
    clumps.push({ mesh, angle, baseRadius, baseScale, phase: i * 1.13 });
  }

  // --- Articulated segmented sandworm body ---
  const bodyRoot = new THREE.Group();
  bodyRoot.name = 'sandworm_body';
  group.add(bodyRoot);

  // Stack 9 overlapping armored carapace rings extending downward from the head/maw
  const segments: THREE.Group[] = [];
  const segCount = 9;
  const segHeight = 0.78;
  const headY = (segCount - 1) * segHeight + segHeight * 0.52;

  for (let i = 0; i < segCount; i++) {
    // i = 0 is bottom tail segment, i = segCount - 1 is thick armored head collar
    const t = i / (segCount - 1);
    const radius = 1.18 + Math.sin(t * Math.PI * 0.78) * 0.46;
    const segGroup = new THREE.Group();
    segGroup.position.y = i * segHeight;

    const cylGeo = new THREE.CylinderGeometry(
      radius * (i === segCount - 1 ? 1.04 : 1.02),
      radius * 0.94,
      segHeight * 1.14,
      16,
      1,
      i === segCount - 1
    );
    const segMesh = new THREE.Mesh(cylGeo, segMaterials[i % segMaterials.length]);
    segMesh.castShadow = true;
    segMesh.receiveShadow = true;
    addInkOutline(segMesh, 1.034, 0x2b1e14);
    segGroup.add(segMesh);

    // Armored dorsal ridge ring between plates
    const ringGeo = new THREE.TorusGeometry(radius * 0.99, 0.115, 7, 18);
    ringGeo.rotateX(Math.PI * 0.5);
    const ridgeMesh = new THREE.Mesh(ringGeo, ridgeMat);
    ridgeMesh.position.y = segHeight * 0.44;
    ridgeMesh.castShadow = true;
    addInkOutline(ridgeMesh, 1.048, 0x24170f);
    segGroup.add(ridgeMesh);

    bodyRoot.add(segGroup);
    segments.push(segGroup);
  }

  // --- Iconic circular Maker Maw + 3 concentric rows of ivory crystal teeth ---
  const headGroup = new THREE.Group();
  headGroup.name = 'sandworm_maw';
  headGroup.position.y = headY;
  bodyRoot.add(headGroup);

  const mawRadius = 1.62;

  // Thick armored tri-lobe lip rim
  const lipGeo = new THREE.TorusGeometry(mawRadius * 0.94, 0.28, 10, 22);
  lipGeo.rotateX(Math.PI * 0.5);
  const lipMesh = new THREE.Mesh(lipGeo, segMaterials[2]);
  lipMesh.castShadow = true;
  addInkOutline(lipMesh, 1.055, 0x24170f);
  headGroup.add(lipMesh);

  // Dark outer maw funnel wall (genuinely recessed 3D abyss!)
  const outerFunnelGeo = new THREE.CylinderGeometry(
    mawRadius * 0.90,
    mawRadius * 0.48,
    0.52,
    22,
    1,
    true
  );
  const outerFunnel = new THREE.Mesh(outerFunnelGeo, outerMawDoubleMat);
  outerFunnel.position.y = -0.22;
  headGroup.add(outerFunnel);

  // Deep dark maw floor
  const outerPitGeo = new THREE.CircleGeometry(mawRadius * 0.54, 20);
  outerPitGeo.rotateX(-Math.PI * 0.5);
  const outerPit = new THREE.Mesh(outerPitGeo, outerMawMat);
  outerPit.position.y = -0.46;
  headGroup.add(outerPit);

  // Inner glowing spice-orange throat wall
  const throatGeo = new THREE.CylinderGeometry(mawRadius * 0.45, mawRadius * 0.22, 0.34, 18, 1, true);
  const throatMatDouble = new THREE.MeshBasicMaterial({
    color: 0x7a3416,
    side: THREE.DoubleSide,
  });
  const throat = new THREE.Mesh(throatGeo, throatMatDouble);
  throat.position.y = -0.29;
  headGroup.add(throat);

  // Warm inner spice core disc
  const deepCoreGeo = new THREE.CircleGeometry(mawRadius * 0.24, 16);
  deepCoreGeo.rotateX(-Math.PI * 0.5);
  const deepCore = new THREE.Mesh(deepCoreGeo, innerSpiceCoreMat);
  deepCore.position.y = -0.43;
  headGroup.add(deepCore);

  // Three concentric rows of inward-curving ivory crystal teeth
  const teeth: ToothPivot[] = [];
  const toothRows = [
    { count: 16, radius: mawRadius * 0.86, len: 0.72, thick: 0.11, y: 0.12, openTilt: 0.34, closedTilt: 1.24, outline: true },
    { count: 12, radius: mawRadius * 0.62, len: 0.58, thick: 0.09, y: 0.08, openTilt: 0.48, closedTilt: 1.32, outline: false },
    { count: 8, radius: mawRadius * 0.38, len: 0.42, thick: 0.075, y: 0.04, openTilt: 0.62, closedTilt: 1.36, outline: false },
  ] as const;

  for (let r = 0; r < toothRows.length; r++) {
    const row = toothRows[r];
    const coneGeo = new THREE.ConeGeometry(row.thick, row.len, 6);
    coneGeo.translate(0, row.len * 0.5, 0);

    for (let i = 0; i < row.count; i++) {
      const baseAngle = (i / row.count) * Math.PI * 2 + r * 0.24;
      const radialHolder = new THREE.Group();
      radialHolder.rotation.y = baseAngle;
      radialHolder.position.y = row.y;

      const pivot = new THREE.Group();
      pivot.position.set(row.radius, 0, 0);
      // Local +Z points tangent; tilting +Z rotates tooth tip inward toward -X center!
      pivot.rotation.z = row.openTilt;

      const toothMesh = new THREE.Mesh(coneGeo, toothMat);
      if (row.outline) {
        addInkOutline(toothMesh, 1.09, 0x3b2c1d);
      }
      pivot.add(toothMesh);
      radialHolder.add(pivot);
      headGroup.add(radialHolder);

      teeth.push({
        pivot,
        baseAngle,
        openTilt: row.openTilt,
        closedTilt: row.closedTilt,
      });
    }
  }

  // --- Animation state ---
  let active = false;
  let timer = 0;
  let swallowedFired = false;
  let onSwallowCb: (() => void) | null = null;
  let onCompleteCb: (() => void) | null = null;
  let baseGroundY = 0;

  const buriedY = -(headY + 1.45);
  const peakY = 4.95 - headY; // Places top maw ~4.95m above the bunker sand, cleanly framed!

  function resetVisuals(): void {
    bodyRoot.position.set(0, buriedY, 0);
    bodyRoot.rotation.set(0, 0, 0);
    mound.scale.set(1.0, 0.1, 1.0);
    mound.position.set(0, -0.18, 0);
    pitMesh.scale.setScalar(0.01);
    for (let i = 0; i < ripples.length; i++) {
      ripples[i].mat.opacity = 0;
      ripples[i].mesh.scale.setScalar(0.4);
    }
    for (let i = 0; i < clumps.length; i++) {
      const c = clumps[i];
      c.mesh.position.set(
        Math.cos(c.angle) * c.baseRadius,
        -0.25,
        Math.sin(c.angle) * c.baseRadius
      );
      c.mesh.scale.set(c.baseScale, c.baseScale * 0.7, c.baseScale);
    }
    for (let i = 0; i < teeth.length; i++) {
      teeth[i].pivot.rotation.z = teeth[i].openTilt;
    }
    for (let i = 0; i < segments.length; i++) {
      segments[i].position.x = 0;
      segments[i].position.z = 0;
      segments[i].rotation.set(0, 0, 0);
    }
  }

  function triggerSwallow(
    ballPos: THREE.Vector3,
    onSwallowBall: () => void,
    onComplete: () => void
  ): void {
    baseGroundY = getTerrainHeight(ballPos.x, ballPos.z);
    group.position.set(ballPos.x, baseGroundY, ballPos.z);
    group.visible = true;

    active = true;
    timer = 0;
    swallowedFired = false;
    onSwallowCb = onSwallowBall;
    onCompleteCb = onComplete;
    resetVisuals();
  }

  function cancel(): void {
    active = false;
    timer = 0;
    swallowedFired = false;
    onSwallowCb = null;
    onCompleteCb = null;
    group.visible = false;
    resetVisuals();
  }

  function update(dt: number, elapsed: number): void {
    if (!active) return;

    timer += dt;

    // Fire exact ball-swallow callback right as teeth clench shut
    if (!swallowedFired && timer >= SWALLOW_TIME) {
      swallowedFired = true;
      if (onSwallowCb) onSwallowCb();
    }

    // 1. Expanding sand ripple crater rings throughout rumble & breach
    for (let i = 0; i < ripples.length; i++) {
      const r = ripples[i];
      const localT = timer - r.delay;
      if (localT <= 0) {
        r.mat.opacity = 0;
        r.mesh.scale.setScalar(0.35);
      } else {
        const cycle = (localT % 0.92) / 0.92;
        const fadeEnv =
          timer < DIVE_START
            ? 1.0
            : 1.0 - clamp01((timer - DIVE_START) / (TOTAL_DURATION - DIVE_START));
        r.mesh.scale.setScalar(0.55 + cycle * 4.4);
        r.mat.opacity = Math.sin(cycle * Math.PI) * 0.72 * fadeEnv;
      }
    }

    // 2. Stage 1: Rumble & swelling sand mound (0.0 -> 0.80s)
    if (timer < RUMBLE_END) {
      const u = clamp01(timer / RUMBLE_END);
      const shakeAmt = 0.04 + u * 0.14;
      const sx = Math.sin(elapsed * 58.0) * shakeAmt;
      const sz = Math.cos(elapsed * 64.0) * shakeAmt;

      mound.scale.set(1.0 + u * 0.45, 0.12 + u * 0.72, 1.0 + u * 0.45);
      mound.position.set(sx, -0.14 + u * 0.28, sz);
      pitMesh.scale.setScalar(0.01);
      bodyRoot.position.set(0, buriedY, 0);

      for (let i = 0; i < clumps.length; i++) {
        const c = clumps[i];
        const hop = Math.abs(Math.sin(elapsed * 26.0 + c.phase)) * u * 0.26;
        const rad = c.baseRadius * (0.65 + u * 0.35);
        c.mesh.position.set(Math.cos(c.angle) * rad + sx, -0.15 + u * 0.35 + hop, Math.sin(c.angle) * rad + sz);
      }
    } else if (timer < DIVE_START) {
      // 3. Stage 2: Explosive Erupt & Swallow (0.80 -> 1.95s)
      const u = clamp01((timer - RUMBLE_END) / (DIVE_START - RUMBLE_END));
      const riseT = clamp01((timer - RUMBLE_END) / 0.42);
      const riseEase = easeOutBack(riseT);

      // Mound collapses outward into sand collar around dark crater pit
      mound.scale.set(1.45, 0.18, 1.45);
      mound.position.set(0, -0.22, 0);
      pitMesh.scale.setScalar(0.45 + easeOutCubic(riseT) * 0.82);

      // Burst straight upward with dramatic coiled sway/arch
      const sway = Math.sin(u * Math.PI * 2.2) * 0.42;
      const nod = Math.sin((timer - RUMBLE_END) * 5.2) * 0.18;
      bodyRoot.position.set(
        sway * 0.35,
        buriedY + (peakY - buriedY) * riseEase,
        Math.cos(u * Math.PI * 1.8) * 0.24
      );
      bodyRoot.rotation.z = -0.14 - sway * 0.2;
      bodyRoot.rotation.x = 0.34 + nod; // Angled slightly toward the camera so the abyssal maw & teeth pop!

      // Articulated segment writhe
      for (let i = 0; i < segments.length; i++) {
        const frac = i / (segCount - 1);
        const w = Math.sin(elapsed * 9.5 + i * 0.65) * 0.14 * frac;
        segments[i].position.x = w;
        segments[i].position.z = Math.cos(elapsed * 8.0 + i * 0.55) * 0.11 * frac;
      }

      // Sand clump breach collar bursting upward then settling
      const clumpLift = Math.sin(clamp01((timer - RUMBLE_END) / 0.65) * Math.PI) * 1.15;
      for (let i = 0; i < clumps.length; i++) {
        const c = clumps[i];
        const rad = c.baseRadius * (1.08 + riseT * 0.32);
        const jitter = Math.sin(c.phase + timer * 12) * 0.14;
        c.mesh.position.set(
          Math.cos(c.angle) * rad,
          0.16 + clumpLift * (0.65 + (i % 3) * 0.2) + jitter * 0.35,
          Math.sin(c.angle) * rad
        );
        c.mesh.rotation.x += dt * (2.5 + (i % 3));
      }

      // Teeth flare wide before SWALLOW_TIME, then violently clench shut!
      let jawClose = 0;
      if (timer < SWALLOW_TIME - 0.12) {
        // Flare ultra-wide during lunge, keeping tips tucked slightly during initial breach
        const flareEnv = clamp01((timer - RUMBLE_END - 0.18) / 0.28);
        jawClose = -0.16 * flareEnv;
      } else {
        const snapT = clamp01((timer - (SWALLOW_TIME - 0.12)) / 0.14);
        jawClose = -0.18 * (1 - snapT) + 1.0 * easeInCubic(snapT);
      }
      for (let i = 0; i < teeth.length; i++) {
        const tp = teeth[i];
        const target = tp.openTilt + (tp.closedTilt - tp.openTilt) * jawClose;
        tp.pivot.rotation.z = target;
      }
    } else if (timer < TOTAL_DURATION) {
      // 4. Stage 3: Coiling dive back underground (1.95 -> 2.85s)
      const u = clamp01((timer - DIVE_START) / (TOTAL_DURATION - DIVE_START));
      const diveEase = easeInCubic(u);

      bodyRoot.position.y = peakY + (buriedY - peakY) * diveEase;
      bodyRoot.position.x = Math.sin(u * Math.PI * 2) * 0.25 * (1 - u);
      bodyRoot.rotation.x = 0.34 * (1 - u);
      bodyRoot.rotation.z = -0.14 * (1 - u) + Math.sin(u * Math.PI) * 0.16 * (1 - u);

      pitMesh.scale.setScalar(Math.max(0.01, 1.27 * (1 - u)));
      mound.scale.set(1.3 - u * 0.4, 0.15 * (1 - u), 1.3 - u * 0.4);
      mound.position.y = -0.22 - u * 0.12;

      for (let i = 0; i < clumps.length; i++) {
        const c = clumps[i];
        const rad = c.baseRadius * (1.4 - u * 0.55);
        c.mesh.position.set(
          Math.cos(c.angle) * rad,
          0.16 * (1 - u) - u * 0.38,
          Math.sin(c.angle) * rad
        );
      }

      for (let i = 0; i < teeth.length; i++) {
        teeth[i].pivot.rotation.z = teeth[i].closedTilt;
      }
    } else {
      // Done! Hide completely and notify engine
      const cb = onCompleteCb;
      cancel();
      if (cb) cb();
    }
  }

  return {
    group,
    triggerSwallow,
    cancel,
    update,
  };
}
