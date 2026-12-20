import * as THREE from 'three';
import { BALL_RADIUS, getTerrainHeight } from './terrainMath';
import { addGlowOutline, addInkOutline, createGlowOutlineRig, createToonMaterial, updateGlowOutlineRig } from './toonMaterials';

export type GolferPose = 'idle' | 'aim' | 'backswing' | 'follow-through' | 'celebrate';

export interface GolferHandle {
  group: THREE.Group;
  setAimAngle: (aimAngleRad: number) => void;
  setPose: (pose: GolferPose, value?: number) => void;
  setHighlight: (active: boolean) => void;
  update: (dt: number, elapsed: number, showHints?: boolean) => void;
  getBallSpawnPosition: (aimAngleRad: number, out?: THREE.Vector3) => THREE.Vector3;
  setPosition: (x: number, z: number) => void;
}

const BALL_OFFSET_RIGHT = 0.74;
const BALL_OFFSET_FORWARD = 0.28;

const COLORS = {
  skin: 0xf6d0b1,
  skinShadow: 0xe6b692,
  cheek: 0xef9f91,
  hair: 0x5a3825,
  beardDark: 0x472a1b,
  eye: 0x221916,
  white: 0xfcfbf7,
  glove: 0xf8f6ef,
  mouth: 0x4b211a,
  navy: 0x213d5b,
  cream: 0xfcf8ee,
  gold: 0xe8be52,
  polo: 0x2ca89d,
  poloTrim: 0x1e867d,
  shorts: 0xc9b387,
  belt: 0x5e3d26,
  leatherDark: 0x3e2416,
  leatherFootbed: 0x8a5430,
  leatherStrap: 0x5c341b,
  sole: 0x29a9c9,
  grip: 0x23292e,
  shaft: 0xcfd8dc,
  chrome: 0xe6edf0,
  groove: 0x45535c,
  highlight: 0xffd15c,
} as const;

function tagInteractable(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    child.userData.interactable = 'golfer';
  });
}

function createClubHeadGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  // Heel-anchored classic rounded teardrop 60° lob wedge blade silhouette (no geo.center()!)
  // x ∈ [-0.155, 0.012], y ∈ [0.0, 0.084]; after translate Z=-0.014 and rotateY(+PI/2):
  //   front hitting face is at x = 0 facing +X (target), back muscle at x = -0.014,
  //   heel wraps z = 0, toe reaches z = +0.155, leading edge lies cleanly along y = 0.
  shape.moveTo(0.012, 0.008);
  shape.quadraticCurveTo(0.008, 0.0, -0.012, 0.0);
  shape.lineTo(-0.118, 0.0);
  shape.quadraticCurveTo(-0.156, 0.006, -0.155, 0.044);
  shape.quadraticCurveTo(-0.152, 0.084, -0.095, 0.084);
  shape.quadraticCurveTo(-0.025, 0.080, 0.008, 0.048);
  shape.quadraticCurveTo(0.014, 0.026, 0.012, 0.008);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.014,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.003,
    bevelSegments: 2,
    curveSegments: 10,
  });
  geo.translate(0, 0, -0.014);
  geo.rotateY(Math.PI / 2);
  return geo;
}

function createCapBrimGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-0.215, 0.0);
  shape.quadraticCurveTo(-0.225, 0.16, -0.155, 0.255);
  shape.quadraticCurveTo(0.0, 0.34, 0.155, 0.255);
  shape.quadraticCurveTo(0.225, 0.16, 0.215, 0.0);
  shape.quadraticCurveTo(0.0, -0.035, -0.215, 0.0);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.026,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.006,
    bevelSegments: 2,
    curveSegments: 12,
  });
  // Lay flat extending toward +Z and curve slightly downward at edges
  geo.rotateX(Math.PI / 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const droop = -0.35 * x * x - 0.1 * Math.max(0, z) * Math.max(0, z);
    pos.setY(i, y + droop);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

interface ArmRig {
  shoulder: THREE.Group;
  upperLen: number;
  foreLen: number;
  upper: THREE.Mesh;
  elbow: THREE.Group;
  fore: THREE.Mesh;
  hand: THREE.Group;
}

function buildArm(
  side: 1 | -1,
  gloved: boolean,
  poloMat: THREE.Material,
  skinMat: THREE.Material,
  gloveMat: THREE.Material,
  navyMat: THREE.Material
): ArmRig {
  const upperLen = 0.25;
  const foreLen = 0.24;

  const shoulder = new THREE.Group();
  shoulder.position.set(side * 0.255, 0.41, 0.01);

  // Short collared polo sleeve
  const sleeveGeo = new THREE.CylinderGeometry(0.072, 0.082, 0.15, 10);
  const sleeve = new THREE.Mesh(sleeveGeo, poloMat);
  sleeve.position.y = -0.04;
  sleeve.castShadow = true;
  sleeve.receiveShadow = true;
  shoulder.add(sleeve);

  const upperGeo = new THREE.CapsuleGeometry(0.052, upperLen - 0.08, 6, 10);
  const upper = new THREE.Mesh(upperGeo, skinMat);
  upper.position.y = -upperLen * 0.5;
  upper.castShadow = true;
  shoulder.add(upper);

  const elbow = new THREE.Group();
  elbow.position.y = -upperLen;
  shoulder.add(elbow);

  const foreGeo = new THREE.CapsuleGeometry(0.045, foreLen - 0.07, 6, 10);
  const fore = new THREE.Mesh(foreGeo, skinMat);
  fore.position.y = -foreLen * 0.5;
  fore.castShadow = true;
  elbow.add(fore);

  const hand = new THREE.Group();
  hand.position.y = -foreLen;
  const palm = new THREE.Mesh(
    new THREE.SphereGeometry(0.055, 12, 10),
    gloved ? gloveMat : skinMat
  );
  palm.scale.set(0.95, 1.05, 0.9);
  palm.castShadow = true;
  hand.add(palm);

  if (gloved) {
    const strap = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.022, 10), navyMat);
    strap.position.y = 0.048;
    hand.add(strap);
  }

  elbow.add(hand);

  return { shoulder, upperLen, foreLen, upper, elbow, fore, hand };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function createGolfer(): GolferHandle {
  const group = new THREE.Group();
  group.name = 'golfer_root';

  // Shared materials
  const skinMat = createToonMaterial(COLORS.skin, { steps: 3 });
  const cheekMat = createToonMaterial(COLORS.cheek, { steps: 3 });
  const hairMat = createToonMaterial(COLORS.hair, { steps: 3 });
  const beardDarkMat = createToonMaterial(COLORS.beardDark, { steps: 3 });
  const eyeMat = new THREE.MeshBasicMaterial({ color: COLORS.eye });
  const whiteMat = new THREE.MeshBasicMaterial({ color: COLORS.white });
  const gloveMat = createToonMaterial(COLORS.glove, { steps: 3 });
  const mouthMat = new THREE.MeshBasicMaterial({ color: COLORS.mouth });
  const navyMat = createToonMaterial(COLORS.navy, { steps: 3 });
  const creamMat = createToonMaterial(COLORS.cream, { steps: 3 });
  const goldMat = createToonMaterial(COLORS.gold, { steps: 3 });
  const poloMat = createToonMaterial(COLORS.polo, { steps: 4 });
  const poloTrimMat = createToonMaterial(COLORS.poloTrim, { steps: 3 });
  const shortsMat = createToonMaterial(COLORS.shorts, { steps: 3 });
  const beltMat = createToonMaterial(COLORS.belt, { steps: 3 });
  const leatherDarkMat = createToonMaterial(COLORS.leatherDark, { steps: 3 });
  const leatherFootbedMat = createToonMaterial(COLORS.leatherFootbed, { steps: 3 });
  const leatherStrapMat = createToonMaterial(COLORS.leatherStrap, { steps: 3 });
  const soleMat = createToonMaterial(COLORS.sole, { steps: 3 });
  const gripMat = createToonMaterial(COLORS.grip, { steps: 3 });
  const shaftMat = createToonMaterial(COLORS.shaft, { steps: 4 });
  const chromeMat = createToonMaterial(COLORS.chrome, { steps: 4 });
  const grooveMat = new THREE.MeshBasicMaterial({ color: COLORS.groove });

  // Ground contact shadow + golden highlight ring
  const shadowMesh = new THREE.Mesh(
    new THREE.CircleGeometry(0.56, 24),
    new THREE.MeshBasicMaterial({
      color: 0x163829,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    })
  );
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.025;
  group.add(shadowMesh);

  // Shared 4-layer concentric feathered BackSide glow rig for pulsing 3D outline on golfer (Free Look only)
  const glowRig = createGlowOutlineRig(0xffe252);

  // Scale root for hover pop & joyful hop squash/stretch
  const scaleRoot = new THREE.Group();
  scaleRoot.name = 'golfer_scaleRoot';
  group.add(scaleRoot);

  // Body rig rotated so front (+Z) faces the ball (+X in aim space), left shoulder points to target (-Z)
  const bodyRig = new THREE.Group();
  bodyRig.name = 'golfer_bodyRig';
  bodyRig.rotation.y = Math.PI / 2;
  scaleRoot.add(bodyRig);

  // ---- LEGS & BROWN LEATHER FLIP FLOPS ----
  const sandalSoleGeo = new THREE.CylinderGeometry(0.112, 0.108, 0.024, 16);
  const sandalBedGeo = new THREE.CylinderGeometry(0.106, 0.106, 0.02, 16);
  const footGeo = new THREE.SphereGeometry(0.095, 14, 12);
  const ankleGeo = new THREE.CylinderGeometry(0.056, 0.058, 0.12, 12);
  const toeGeo = new THREE.SphereGeometry(0.032, 8, 6);
  const strapSegGeo = new THREE.CapsuleGeometry(0.017, 0.11, 5, 8);
  const toePostGeo = new THREE.CylinderGeometry(0.012, 0.014, 0.055, 8);
  const calfGeo = new THREE.CapsuleGeometry(0.066, 0.28, 6, 12);
  const shortLegGeo = new THREE.CylinderGeometry(0.112, 0.098, 0.2, 12);

  const buildLeg = (side: 1 | -1): THREE.Group => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.185, 0, 0);

    // Dark brown rubber bottom sole
    const bottomSole = new THREE.Mesh(sandalSoleGeo, leatherDarkMat);
    bottomSole.scale.set(0.95, 1, 1.72);
    bottomSole.position.set(0, 0.012, 0.062);
    bottomSole.castShadow = true;
    bottomSole.receiveShadow = true;
    addInkOutline(bottomSole, 1.045, 0x26160d);
    addGlowOutline(bottomSole, glowRig, 0.135);
    leg.add(bottomSole);

    // Warm saddle-brown leather footbed
    const footbed = new THREE.Mesh(sandalBedGeo, leatherFootbedMat);
    footbed.scale.set(0.92, 1, 1.66);
    footbed.position.set(0, 0.032, 0.062);
    footbed.receiveShadow = true;
    leg.add(footbed);

    // Bare fair-skinned foot resting snugly on the leather footbed
    const ankle = new THREE.Mesh(ankleGeo, skinMat);
    ankle.position.set(0, 0.13, -0.01);
    ankle.castShadow = true;
    leg.add(ankle);

    const footBody = new THREE.Mesh(footGeo, skinMat);
    footBody.scale.set(0.84, 0.56, 1.56);
    footBody.position.set(0, 0.082, 0.058);
    footBody.castShadow = true;
    footBody.receiveShadow = true;
    leg.add(footBody);

    // Cute rounded toes peeking out the front of the flip flop
    for (let t = 0; t < 4; t++) {
      const tx = (t - 1.5) * 0.036 * side;
      const tz = 0.195 - Math.abs(t - 0.5) * 0.012;
      const toe = new THREE.Mesh(toeGeo, skinMat);
      toe.scale.set(0.95, 0.72, 1.15);
      toe.position.set(tx, 0.062, tz);
      leg.add(toe);
    }

    // Classic brown leather V-strap & toe post
    const toePost = new THREE.Mesh(toePostGeo, leatherStrapMat);
    toePost.position.set(side * -0.025, 0.064, 0.168);
    toePost.rotation.x = -0.22;
    leg.add(toePost);

    const strapL = new THREE.Mesh(strapSegGeo, leatherStrapMat);
    strapL.position.set(-0.048 + side * -0.008, 0.098, 0.105);
    strapL.rotation.set(1.12, 0.36, -0.34);
    leg.add(strapL);

    const strapR = new THREE.Mesh(strapSegGeo, leatherStrapMat);
    strapR.position.set(0.048 + side * -0.008, 0.098, 0.105);
    strapR.rotation.set(1.12, -0.36, 0.34);
    leg.add(strapR);

    // Fair calf (no white sock!)
    const calf = new THREE.Mesh(calfGeo, skinMat);
    calf.position.set(0, 0.37, 0);
    calf.castShadow = true;
    addGlowOutline(calf, glowRig, 0.145);
    leg.add(calf);

    // Shorts leg cuff
    const cuff = new THREE.Mesh(shortLegGeo, shortsMat);
    cuff.position.set(0, 0.61, 0);
    cuff.castShadow = true;
    cuff.receiveShadow = true;
    leg.add(cuff);

    return leg;
  };

  bodyRig.add(buildLeg(1));
  bodyRig.add(buildLeg(-1));

  // ---- HIPS / PELVIS ----
  const hipsPivot = new THREE.Group();
  hipsPivot.name = 'golfer_hips';
  hipsPivot.position.set(0, 0.71, 0);
  bodyRig.add(hipsPivot);

  const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.245, 16, 12), shortsMat);
  pelvis.scale.set(1.06, 0.68, 0.86);
  pelvis.castShadow = true;
  pelvis.receiveShadow = true;
  addGlowOutline(pelvis, glowRig, 0.17);
  hipsPivot.add(pelvis);

  // Leather belt & gold buckle
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.238, 0.246, 0.068, 16), beltMat);
  belt.scale.set(1.06, 1, 0.86);
  belt.position.y = 0.095;
  hipsPivot.add(belt);

  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.082, 0.068, 0.03), goldMat);
  buckle.position.set(0, 0.095, 0.214);
  hipsPivot.add(buckle);

  // ---- TORSO / POLO ----
  const torsoPivot = new THREE.Group();
  torsoPivot.name = 'golfer_torso';
  torsoPivot.position.set(0, 0.14, 0);
  hipsPivot.add(torsoPivot);

  const torsoGeo = new THREE.CylinderGeometry(0.228, 0.252, 0.49, 18);
  const torso = new THREE.Mesh(torsoGeo, poloMat);
  torso.scale.set(1.06, 1, 0.84);
  torso.position.y = 0.245;
  torso.castShadow = true;
  torso.receiveShadow = true;
  addInkOutline(torso, 1.045);
  addGlowOutline(torso, glowRig, 0.18);
  torsoPivot.add(torso);

  // Rounded chest shoulder cap
  const chestCap = new THREE.Mesh(new THREE.SphereGeometry(0.232, 16, 12), poloMat);
  chestCap.scale.set(1.1, 0.56, 0.84);
  chestCap.position.y = 0.455;
  chestCap.castShadow = true;
  torsoPivot.add(chestCap);

  // Polo placket + buttons + tiny crest
  const placket = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.18, 0.025), poloTrimMat);
  placket.position.set(0, 0.39, 0.195);
  torsoPivot.add(placket);

  const buttonGeo = new THREE.SphereGeometry(0.013, 8, 8);
  const btn1 = new THREE.Mesh(buttonGeo, creamMat);
  btn1.position.set(0, 0.42, 0.21);
  torsoPivot.add(btn1);
  const btn2 = new THREE.Mesh(buttonGeo, creamMat);
  btn2.position.set(0, 0.36, 0.21);
  torsoPivot.add(btn2);

  const chestCrest = new THREE.Mesh(new THREE.CircleGeometry(0.028, 12), goldMat);
  chestCrest.position.set(0.115, 0.36, 0.205);
  torsoPivot.add(chestCrest);

  // Sculpted folded polo collar
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.138, 0.036, 8, 18), poloTrimMat);
  collar.rotation.x = Math.PI / 2 - 0.12;
  collar.position.set(0, 0.515, 0.0);
  collar.castShadow = true;
  torsoPivot.add(collar);

  // ---- HEAD, FULL BEARD, HAIR, GOLF HAT ----
  const headPivot = new THREE.Group();
  headPivot.name = 'golfer_head';
  headPivot.position.set(0, 0.55, 0.01);
  torsoPivot.add(headPivot);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.098, 0.1, 12), skinMat);
  neck.position.y = 0.01;
  headPivot.add(neck);

  const headCenterY = 0.25;
  const headGeo = new THREE.SphereGeometry(0.282, 22, 18);
  const head = new THREE.Mesh(headGeo, skinMat);
  head.scale.set(1.03, 1.0, 0.99);
  head.position.set(0, headCenterY, 0);
  head.castShadow = true;
  head.receiveShadow = true;
  addInkOutline(head, 1.045);
  addGlowOutline(head, glowRig, 0.18);
  headPivot.add(head);

  // Cute ears
  const earGeo = new THREE.SphereGeometry(0.058, 10, 10);
  const earL = new THREE.Mesh(earGeo, skinMat);
  earL.scale.set(0.55, 1.0, 0.8);
  earL.position.set(0.285, headCenterY - 0.01, -0.02);
  headPivot.add(earL);
  const earR = new THREE.Mesh(earGeo, skinMat);
  earR.scale.set(0.55, 1.0, 0.8);
  earR.position.set(-0.285, headCenterY - 0.01, -0.02);
  headPivot.add(earR);

  // Rosy cheek hints
  const cheekGeo = new THREE.SphereGeometry(0.05, 10, 8);
  const cheekL = new THREE.Mesh(cheekGeo, cheekMat);
  cheekL.scale.set(1.2, 0.65, 0.4);
  cheekL.position.set(0.155, headCenterY - 0.05, 0.228);
  cheekL.rotation.y = 0.42;
  headPivot.add(cheekL);
  const cheekR = new THREE.Mesh(cheekGeo, cheekMat);
  cheekR.scale.set(1.2, 0.65, 0.4);
  cheekR.position.set(-0.155, headCenterY - 0.05, 0.228);
  cheekR.rotation.y = -0.42;
  headPivot.add(cheekR);

  // Expressive eyes with white sparkle catchlights
  const eyeGeo = new THREE.SphereGeometry(0.036, 12, 10);
  const sparkleBigGeo = new THREE.SphereGeometry(0.012, 8, 8);
  const sparkleSmallGeo = new THREE.SphereGeometry(0.007, 6, 6);

  const buildEye = (side: 1 | -1): THREE.Group => {
    const e = new THREE.Group();
    e.position.set(side * 0.105, headCenterY + 0.028, 0.25);
    e.rotation.y = side * 0.2;

    const pupil = new THREE.Mesh(eyeGeo, eyeMat);
    pupil.scale.set(0.86, 1.24, 0.48);
    e.add(pupil);

    const sp1 = new THREE.Mesh(sparkleBigGeo, whiteMat);
    sp1.position.set(0.01, 0.019, 0.016);
    e.add(sp1);

    const sp2 = new THREE.Mesh(sparkleSmallGeo, whiteMat);
    sp2.position.set(-0.011, -0.016, 0.016);
    e.add(sp2);

    return e;
  };
  headPivot.add(buildEye(1));
  headPivot.add(buildEye(-1));

  // Sculpted brown eyebrows
  const browGeo = new THREE.CapsuleGeometry(0.018, 0.068, 5, 8);
  const browL = new THREE.Mesh(browGeo, hairMat);
  browL.position.set(0.108, headCenterY + 0.098, 0.242);
  browL.rotation.z = Math.PI / 2 - 0.12;
  browL.rotation.y = 0.2;
  headPivot.add(browL);

  const browR = new THREE.Mesh(browGeo, hairMat);
  browR.position.set(-0.108, headCenterY + 0.098, 0.242);
  browR.rotation.z = Math.PI / 2 + 0.12;
  browR.rotation.y = -0.2;
  headPivot.add(browR);

  // Cute round nose
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.052, 12, 10), skinMat);
  nose.scale.set(1.05, 0.88, 1.0);
  nose.position.set(0, headCenterY - 0.025, 0.285);
  headPivot.add(nose);

  // ---- FULL SCULPTED CHESTNUT BROWN BEARD & MUSTACHE ----
  const beardGroup = new THREE.Group();
  beardGroup.name = 'golfer_beard';
  headPivot.add(beardGroup);

  // Main jawline beard cup hugging chin and cheeks (clearly visible from front, 3/4, and side!)
  const beardMain = new THREE.Mesh(new THREE.SphereGeometry(0.258, 18, 14), hairMat);
  beardMain.scale.set(1.04, 0.72, 0.96);
  beardMain.position.set(0, headCenterY - 0.145, 0.065);
  beardMain.castShadow = true;
  addInkOutline(beardMain, 1.04);
  addGlowOutline(beardMain, glowRig, 0.165);
  beardGroup.add(beardMain);

  // Full sculpted chin puff (gives BotW silhouette charm)
  const chinPuff = new THREE.Mesh(new THREE.SphereGeometry(0.155, 16, 12), hairMat);
  chinPuff.scale.set(1.12, 0.96, 1.04);
  chinPuff.position.set(0, headCenterY - 0.215, 0.148);
  chinPuff.castShadow = true;
  beardGroup.add(chinPuff);

  // Subtle darker lower chin under-volume for crisp cel contrast
  const chinUnder = new THREE.Mesh(new THREE.SphereGeometry(0.115, 12, 10), beardDarkMat);
  chinUnder.scale.set(1.18, 0.65, 0.85);
  chinUnder.position.set(0, headCenterY - 0.262, 0.105);
  beardGroup.add(chinUnder);

  // Cheek/sideburn beard wraps connecting seamlessly up to temples under the cap
  const sideBeardGeo = new THREE.CapsuleGeometry(0.068, 0.14, 6, 10);
  const sideBeardL = new THREE.Mesh(sideBeardGeo, hairMat);
  sideBeardL.position.set(0.235, headCenterY - 0.06, 0.088);
  sideBeardL.rotation.z = 0.22;
  sideBeardL.rotation.x = 0.22;
  sideBeardL.castShadow = true;
  beardGroup.add(sideBeardL);

  const sideBeardR = new THREE.Mesh(sideBeardGeo, hairMat);
  sideBeardR.position.set(-0.235, headCenterY - 0.06, 0.088);
  sideBeardR.rotation.z = -0.22;
  sideBeardR.rotation.x = 0.22;
  sideBeardR.castShadow = true;
  beardGroup.add(sideBeardR);

  // Sculpted handlebar/chevron mustache right under nose
  const stacheGeo = new THREE.CapsuleGeometry(0.038, 0.11, 6, 10);
  const stacheL = new THREE.Mesh(stacheGeo, hairMat);
  stacheL.position.set(0.068, headCenterY - 0.082, 0.266);
  stacheL.rotation.z = Math.PI / 2 - 0.28;
  stacheL.rotation.y = 0.22;
  stacheL.castShadow = true;
  beardGroup.add(stacheL);

  const stacheR = new THREE.Mesh(stacheGeo, hairMat);
  stacheR.position.set(-0.068, headCenterY - 0.082, 0.266);
  stacheR.rotation.z = Math.PI / 2 + 0.28;
  stacheR.rotation.y = -0.22;
  stacheR.castShadow = true;
  beardGroup.add(stacheR);

  // Happy smiling mouth peeking cleanly under the mustache!
  const smile = new THREE.Mesh(
    new THREE.SphereGeometry(0.056, 12, 8, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.42),
    mouthMat
  );
  smile.scale.set(1.22, 0.85, 0.4);
  smile.position.set(0, headCenterY - 0.105, 0.275);
  beardGroup.add(smile);

  const teeth = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.018, 0.014), whiteMat);
  teeth.position.set(0, headCenterY - 0.114, 0.288);
  beardGroup.add(teeth);

  // ---- BROWN HAIR PEEKING OUT AROUND TEMPLES, SIDES & BACK ----
  const hairBack = new THREE.Mesh(new THREE.SphereGeometry(0.285, 18, 14), hairMat);
  hairBack.scale.set(1.03, 0.82, 0.92);
  hairBack.position.set(0, headCenterY + 0.015, -0.068);
  hairBack.castShadow = true;
  headPivot.add(hairBack);

  const hairTuftGeo = new THREE.SphereGeometry(0.072, 10, 8);
  const tuftLocations = [
    [0.245, headCenterY + 0.055, 0.05],
    [-0.245, headCenterY + 0.055, 0.05],
    [0.22, headCenterY + 0.01, -0.14],
    [-0.22, headCenterY + 0.01, -0.14],
    [0.09, headCenterY - 0.04, -0.245],
    [-0.09, headCenterY - 0.04, -0.245],
  ];
  for (const [tx, ty, tz] of tuftLocations) {
    const tuft = new THREE.Mesh(hairTuftGeo, hairMat);
    tuft.position.set(tx, ty, tz);
    headPivot.add(tuft);
  }

  // ---- STYLISH GOLF CAP (Navy crown + Cream front panel + Brim + Gold button) ----
  const capGroup = new THREE.Group();
  capGroup.name = 'golfer_cap';
  capGroup.position.set(0, headCenterY + 0.095, -0.005);
  capGroup.rotation.x = -0.08;
  headPivot.add(capGroup);

  const crown = new THREE.Mesh(
    new THREE.SphereGeometry(0.295, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.56),
    navyMat
  );
  crown.scale.set(1.03, 0.9, 1.04);
  crown.castShadow = true;
  crown.receiveShadow = true;
  addInkOutline(crown, 1.042);
  addGlowOutline(crown, glowRig, 0.18);
  capGroup.add(crown);

  // Cream front panel arc
  const frontPanel = new THREE.Mesh(
    new THREE.SphereGeometry(0.299, 16, 12, Math.PI * 0.28, Math.PI * 0.44, 0.08, Math.PI * 0.46),
    creamMat
  );
  frontPanel.scale.set(1.03, 0.9, 1.04);
  capGroup.add(frontPanel);

  // Tiny gold emblem patch on the cream front panel
  const capEmblem = new THREE.Mesh(new THREE.CircleGeometry(0.036, 12), goldMat);
  capEmblem.position.set(0, 0.135, 0.28);
  capEmblem.rotation.x = -0.45;
  capGroup.add(capEmblem);

  // Hat sweatband trim ring
  const hatBand = new THREE.Mesh(new THREE.TorusGeometry(0.292, 0.02, 8, 24), navyMat);
  hatBand.rotation.x = Math.PI / 2;
  hatBand.scale.set(1.02, 1.04, 1);
  hatBand.position.y = -0.015;
  capGroup.add(hatBand);

  // Curved brim (navy top with cream edge accent)
  const brim = new THREE.Mesh(createCapBrimGeometry(), navyMat);
  brim.position.set(0, 0.002, 0.215);
  brim.rotation.x = 0.08;
  brim.castShadow = true;
  addInkOutline(brim, 1.035);
  addGlowOutline(brim, glowRig, 0.155);
  capGroup.add(brim);

  const brimTrim = new THREE.Mesh(createCapBrimGeometry(), creamMat);
  brimTrim.scale.set(0.985, 0.45, 0.985);
  brimTrim.position.set(0, -0.012, 0.22);
  brimTrim.rotation.x = 0.08;
  capGroup.add(brimTrim);

  // Gold top button
  const capButton = new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), goldMat);
  capButton.scale.set(1.1, 0.72, 1.1);
  capButton.position.set(0, 0.27, 0);
  capGroup.add(capButton);

  // ---- ARMS & HANDS ----
  const leftArm = buildArm(1, true, poloMat, skinMat, gloveMat, navyMat);
  const rightArm = buildArm(-1, false, poloMat, skinMat, gloveMat, navyMat);
  torsoPivot.add(leftArm.shoulder);
  torsoPivot.add(rightArm.shoulder);

  // ---- 60° LOB WEDGE & SWING PIVOT ----
  // swingPivot sits near chest/shoulders so the hands always track naturally onto the grip!
  const swingPivot = new THREE.Group();
  swingPivot.name = 'golfer_swingPivot';
  swingPivot.position.set(0, 0.28, 0.22);
  torsoPivot.add(swingPivot);

  const clubPivot = new THREE.Group();
  clubPivot.name = 'golfer_clubPivot';
  swingPivot.add(clubPivot);

  // Grip targets in clubPivot space (left hand higher on grip, right hand lower)
  const leftGripAnchor = new THREE.Object3D();
  leftGripAnchor.position.set(0, -0.22, 0);
  clubPivot.add(leftGripAnchor);

  const rightGripAnchor = new THREE.Object3D();
  rightGripAnchor.position.set(0, -0.31, 0);
  clubPivot.add(rightGripAnchor);

  // Dark rubber grip
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.019, 0.26, 12), gripMat);
  grip.position.set(0, -0.28, 0);
  grip.castShadow = true;
  clubPivot.add(grip);

  // Turquoise grip accent ring + white butt cap
  const buttCap = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.022, 12), whiteMat);
  buttCap.position.set(0, -0.15, 0);
  clubPivot.add(buttCap);

  const gripRing = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.016, 12), soleMat);
  gripRing.position.set(0, -0.20, 0);
  clubPivot.add(gripRing);

  // Sleek metallic shaft
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0125, 0.009, 0.69, 10), shaftMat);
  shaft.position.set(0, -0.745, 0);
  shaft.castShadow = true;
  clubPivot.add(shaft);

  // Black tapered ferrule collar aligning straight down the shaft axis
  const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.010, 0.013, 0.045, 10), gripMat);
  ferrule.position.set(0, -1.078, 0);
  ferrule.castShadow = true;
  clubPivot.add(ferrule);

  // Straight chrome hosel sleeve running smoothly into the clubhead heel
  const hosel = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.0155, 0.068, 10), chromeMat);
  hosel.position.set(0, -1.124, 0);
  hosel.castShadow = true;
  addInkOutline(hosel, 1.08);
  clubPivot.add(hosel);

  // Clean lie-angle pivot at hosel base: local XZ sits level with turf, +X = target, +Z = heel->toe
  const clubHeadLiePivot = new THREE.Group();
  clubHeadLiePivot.name = 'golfer_lobWedgeHead';
  clubHeadLiePivot.position.set(0, -1.148, 0);
  clubHeadLiePivot.rotation.x = 0.39;
  clubPivot.add(clubHeadLiePivot);

  // Smooth rounded heel fillet blending hosel cleanly into blade & bounce sole
  const heelFillet = new THREE.Mesh(new THREE.SphereGeometry(0.0165, 10, 8), chromeMat);
  heelFillet.position.set(0, 0.012, 0.005);
  heelFillet.castShadow = true;
  clubHeadLiePivot.add(heelFillet);

  // Solid rounded forged bounce sole resting level along the turf
  const bounceSole = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.0125, 0.118, 4, 8),
    chromeMat
  );
  bounceSole.rotation.x = Math.PI / 2;
  bounceSole.position.set(-0.015, 0.009, 0.072);
  bounceSole.castShadow = true;
  bounceSole.receiveShadow = true;
  clubHeadLiePivot.add(bounceSole);

  // Lofted blade hinged cleanly back around its leading edge
  const bladeLoftPivot = new THREE.Group();
  bladeLoftPivot.position.set(0, 0.004, 0.004);
  bladeLoftPivot.rotation.z = THREE.MathUtils.degToRad(52);
  clubHeadLiePivot.add(bladeLoftPivot);

  const wedgeHead = new THREE.Mesh(createClubHeadGeometry(), chromeMat);
  wedgeHead.castShadow = true;
  wedgeHead.receiveShadow = true;
  addInkOutline(wedgeHead, 1.04);
  bladeLoftPivot.add(wedgeHead);

  // Crisp flush groove lines on the lob wedge hitting face
  const grooveGeo = new THREE.BoxGeometry(0.0025, 0.0038, 0.094);
  for (let i = 0; i < 4; i++) {
    const g = new THREE.Mesh(grooveGeo, grooveMat);
    g.position.set(0.0045, 0.018 + i * 0.013, 0.076);
    bladeLoftPivot.add(g);
  }

  // Tag ALL character meshes as interactable
  tagInteractable(scaleRoot);

  // Generous invisible cylinder hitbox for effortless desktop & mobile tapping
  const hitbox = new THREE.Mesh(
    new THREE.CylinderGeometry(1.15, 1.15, 2.6, 16),
    new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
      colorWrite: false,
    })
  );
  hitbox.name = 'golfer_hitbox';
  hitbox.position.y = 1.3;
  hitbox.userData.interactable = 'golfer';
  group.add(hitbox);

  // ---- ANIMATION STATE & PRE-ALLOCATED TEMPS (zero per-frame allocations!) ----
  let currentPose: GolferPose = 'idle';
  let poseValue = 0;
  let aimAngle = 0;
  let highlighted = false;
  let highlightBlend = 0;

  let smoothHipsY = 0;
  let smoothTorsoY = 0;
  let smoothTorsoX = 0;
  let smoothHeadY = 0;
  let smoothHeadX = 0;
  let smoothSwingZ = 0;
  let smoothSwingX = -0.58;
  let smoothClubY = 0;
  let smoothHop = 0;
  let smoothScalePop = 1;

  const tmpTargetWorld = new THREE.Vector3();
  const tmpShoulderWorld = new THREE.Vector3();
  const tmpToTarget = new THREE.Vector3();
  const tmpDirLocal = new THREE.Vector3();
  const tmpDown = new THREE.Vector3(0, -1, 0);
  const tmpParentQuat = new THREE.Quaternion();
  const tmpInvParentQuat = new THREE.Quaternion();
  const tmpDesiredQuat = new THREE.Quaternion();

  function aimArmAtWorldPoint(arm: ArmRig, targetWorld: THREE.Vector3, elbowBend: number): void {
    arm.shoulder.getWorldPosition(tmpShoulderWorld);
    tmpToTarget.subVectors(targetWorld, tmpShoulderWorld);
    const dist = tmpToTarget.length();
    if (dist < 0.001) return;

    // Convert direction into torsoPivot local space
    torsoPivot.getWorldQuaternion(tmpParentQuat);
    tmpInvParentQuat.copy(tmpParentQuat).invert();
    tmpDirLocal.copy(tmpToTarget).normalize().applyQuaternion(tmpInvParentQuat);

    tmpDesiredQuat.setFromUnitVectors(tmpDown, tmpDirLocal);
    arm.shoulder.quaternion.copy(tmpDesiredQuat);

    // Subtle natural bend at elbow based on reach
    const maxReach = arm.upperLen + arm.foreLen;
    const clampedBend = clamp((1.0 - dist / maxReach) * 1.15 + elbowBend, 0.04, 1.35);
    arm.elbow.rotation.set(-clampedBend * 0.45, 0, 0);
  }

  function setAimAngle(aimAngleRad: number): void {
    aimAngle = aimAngleRad;
    group.rotation.y = -aimAngleRad;
  }

  function setPose(pose: GolferPose, value = 0): void {
    currentPose = pose;
    poseValue = clamp(value, 0, 1);
  }

  function setHighlight(active: boolean): void {
    highlighted = active;
  }

  function setPosition(x: number, z: number): void {
    const y = getTerrainHeight(x, z);
    group.position.set(x, y, z);
  }

  function getBallSpawnPosition(aimAngleRad: number, out?: THREE.Vector3): THREE.Vector3 {
    const dest = out ?? new THREE.Vector3();
    const fx = Math.sin(aimAngleRad);
    const fz = -Math.cos(aimAngleRad);
    const rx = Math.cos(aimAngleRad);
    const rz = Math.sin(aimAngleRad);
    const bx = group.position.x + rx * BALL_OFFSET_RIGHT + fx * BALL_OFFSET_FORWARD;
    const bz = group.position.z + rz * BALL_OFFSET_RIGHT + fz * BALL_OFFSET_FORWARD;
    const by = getTerrainHeight(bx, bz) + BALL_RADIUS;
    return dest.set(bx, by, bz);
  }

  function update(dt: number, elapsed: number, showHints = true): void {
    const safeDt = Math.min(Math.max(dt, 0.0001), 0.05);
    const blend = 1.0 - Math.exp(-safeDt * 12.0);

    // Pulsing 3D glow outline around golfer silhouette (Free Look mode only!)
    const targetHighlight = highlighted ? 1 : 0;
    highlightBlend = lerp(highlightBlend, targetHighlight, 1.0 - Math.exp(-safeDt * 10.0));
    updateGlowOutlineRig(glowRig, elapsed, 0.0, 3.3, showHints, highlightBlend);

    // Pose targets
    let tgtHipsY = 0;
    let tgtTorsoY = 0;
    let tgtTorsoX = 0.16;
    let tgtHeadY = 0;
    let tgtHeadX = -0.08;
    let tgtSwingZ = 0;
    let tgtSwingX = -0.44;
    let tgtClubY = 0;
    let tgtHop = 0;
    let breathY = Math.sin(elapsed * 2.4) * 0.018;
    let squashX = 1;
    let squashY = 1;

    switch (currentPose) {
      case 'idle': {
        // Gentle breathing, friendly glance toward viewer/target, tiny waggle right behind the ball!
        tgtTorsoX = 0.16 + Math.sin(elapsed * 2.4) * 0.015;
        tgtHeadY = Math.sin(elapsed * 0.85) * 0.22 - 0.18;
        tgtHeadX = -0.06 + Math.sin(elapsed * 1.4) * 0.04;
        tgtSwingZ = -0.09 + Math.sin(elapsed * 2.8) * 0.04;
        tgtSwingX = -0.60 + Math.sin(elapsed * 2.2) * 0.025;
        tgtClubY = 0.04;
        break;
      }
      case 'aim': {
        // Focused athletic setup: 60° lob wedge rests cleanly right behind the ball at address
        tgtHipsY = 0;
        tgtTorsoX = 0.28 + Math.sin(elapsed * 2.8) * 0.008;
        tgtHeadY = 0.16; // glance slightly toward target line
        tgtHeadX = 0.16; // eyes down on the ball
        tgtSwingZ = -0.10 + Math.sin(elapsed * 3.4) * 0.015;
        tgtSwingX = -0.67;
        tgtClubY = 0.05;
        breathY = Math.sin(elapsed * 2.8) * 0.006;
        break;
      }
      case 'backswing': {
        // Smooth windup: hips, shoulders, torso coil back up into a crisp lob-wedge backswing!
        const v = poseValue;
        const ease = v * v * (3 - 2 * v);
        tgtHipsY = -0.46 * ease;
        tgtTorsoY = -0.72 * ease;
        tgtTorsoX = lerp(0.28, 0.22, ease);
        tgtHeadY = 0.68 * ease; // steady eyes locked down on ball
        tgtHeadX = 0.18;
        tgtSwingZ = -1.92 * ease; // coil club up & back to golfer's right (-X)
        tgtSwingX = lerp(-0.66, -0.24, ease);
        tgtClubY = lerp(0.05, 0.2, ease);
        breathY = 0;
        break;
      }
      case 'follow-through': {
        // Strike-synced swing: coils down from top-of-backswing through impact (v≈0.32) to high finish!
        const v = poseValue;
        const accel = v < 0.34
          ? Math.pow(v / 0.34, 1.45) * 0.42
          : 0.42 + (1 - Math.pow(1 - (v - 0.34) / 0.66, 2.2)) * 0.58;
        tgtHipsY = lerp(-0.46, 0.56, accel);
        tgtTorsoY = lerp(-0.72, 0.92, accel);
        tgtTorsoX = lerp(0.24, 0.06, accel);
        tgtHeadY = v < 0.34 ? lerp(0.55, 0.14, v / 0.34) : lerp(0.14, 0.35, (v - 0.34) / 0.66);
        tgtHeadX = v < 0.34 ? 0.18 : lerp(0.18, -0.28, (v - 0.34) / 0.66);
        tgtSwingZ = lerp(-1.92, 2.15, accel); // crosses 0 right at the ball near v≈0.32!
        tgtSwingX = lerp(-0.32, -0.26, accel) - Math.sin(accel * Math.PI) * 0.34;
        tgtClubY = lerp(0.18, 0.24, accel);
        breathY = 0;
        break;
      }
      case 'celebrate': {
        // Joyful bouncing hop with left arm fist pump & club raised triumphantly!
        const hopWave = Math.sin(elapsed * 8.5);
        tgtHop = Math.max(0, hopWave) * 0.26;
        squashY = hopWave > 0 ? 1 + hopWave * 0.055 : 1 + hopWave * 0.04;
        squashX = 1 / Math.sqrt(squashY);
        tgtHipsY = Math.sin(elapsed * 4.2) * 0.18;
        tgtTorsoY = -0.35 + Math.sin(elapsed * 4.2) * 0.1;
        tgtTorsoX = -0.05;
        tgtHeadY = -0.45 + Math.sin(elapsed * 3.0) * 0.18;
        tgtHeadX = -0.18;
        tgtSwingZ = -1.55 + Math.sin(elapsed * 8.5) * 0.16;
        tgtSwingX = 0.08;
        tgtClubY = 0.32;
        breathY = 0;
        break;
      }
    }

    // Extra snappy response during follow-through strike so club visibly accelerates into the ball!
    const poseLerp =
      currentPose === 'follow-through'
        ? 1.0 - Math.exp(-safeDt * 34.0)
        : currentPose === 'backswing'
          ? 1.0 - Math.exp(-safeDt * 22.0)
          : blend;

    smoothHipsY = lerp(smoothHipsY, tgtHipsY, poseLerp);
    smoothTorsoY = lerp(smoothTorsoY, tgtTorsoY, poseLerp);
    smoothTorsoX = lerp(smoothTorsoX, tgtTorsoX, poseLerp);
    smoothHeadY = lerp(smoothHeadY, tgtHeadY, poseLerp);
    smoothHeadX = lerp(smoothHeadX, tgtHeadX, poseLerp);
    smoothSwingZ = lerp(smoothSwingZ, tgtSwingZ, poseLerp);
    smoothSwingX = lerp(smoothSwingX, tgtSwingX, poseLerp);
    smoothClubY = lerp(smoothClubY, tgtClubY, poseLerp);
    smoothHop = lerp(smoothHop, tgtHop, 1.0 - Math.exp(-safeDt * 18.0));

    const targetScalePop = highlighted ? 1.065 : 1.0;
    smoothScalePop = lerp(smoothScalePop, targetScalePop, 1.0 - Math.exp(-safeDt * 12.0));

    scaleRoot.scale.set(
      smoothScalePop * squashX,
      smoothScalePop * squashY,
      smoothScalePop * squashX
    );
    scaleRoot.position.y = smoothHop;

    hipsPivot.rotation.y = smoothHipsY;
    torsoPivot.position.y = 0.14 + breathY;
    torsoPivot.rotation.set(smoothTorsoX, smoothTorsoY, 0);
    headPivot.rotation.set(smoothHeadX, smoothHeadY, 0);

    // Subtle eyebrow raise when celebrating!
    const browLift = currentPose === 'celebrate' ? 0.025 : currentPose === 'aim' ? -0.01 : 0;
    browL.position.y = headCenterY + 0.098 + browLift;
    browR.position.y = headCenterY + 0.098 + browLift;

    swingPivot.rotation.set(smoothSwingX, 0, smoothSwingZ);
    clubPivot.position.y = smoothClubY;

    // Ensure world matrices reflect latest torso & club transforms before IK-aligning arms!
    group.updateMatrixWorld(true);

    if (currentPose === 'celebrate') {
      // Right hand holds the club up triumphantly; left arm does an exuberant fist pump!
      rightGripAnchor.getWorldPosition(tmpTargetWorld);
      aimArmAtWorldPoint(rightArm, tmpTargetWorld, 0.12);

      const pump = Math.sin(elapsed * 8.5) * 0.18;
      leftArm.shoulder.rotation.set(-2.45 + pump, 0, 0.35);
      leftArm.elbow.rotation.set(-0.65 - pump * 0.5, 0, 0);
    } else {
      // Both hands locked cleanly onto the 60° lob wedge grip!
      leftGripAnchor.getWorldPosition(tmpTargetWorld);
      aimArmAtWorldPoint(leftArm, tmpTargetWorld, 0.06);

      rightGripAnchor.getWorldPosition(tmpTargetWorld);
      aimArmAtWorldPoint(rightArm, tmpTargetWorld, 0.1);
    }
  }

  // Initialize cleanly facing North (aimAngle = 0)
  setAimAngle(aimAngle);
  update(0.016, 0);

  return {
    group,
    setAimAngle,
    setPose,
    setHighlight,
    update,
    getBallSpawnPosition,
    setPosition,
  };
}
