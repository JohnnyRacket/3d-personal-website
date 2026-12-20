import * as THREE from 'three';
import { BALL_RADIUS, ZUKO_CAVE, ZUKO_CAVE_ROCKS, getTerrainHeight } from './terrainMath';
import {
  addGlowOutline,
  addInkOutline,
  createGlowOutlineRig,
  createToonMaterial,
  updateGlowOutlineRig,
} from './toonMaterials';

export interface ZukoCaveHandle {
  group: THREE.Group;
  triggerStealSequence: (
    ballPos: THREE.Vector3,
    onGrabBall: () => void,
    onComplete: () => void
  ) => void;
  triggerPeekGreeting: () => void;
  cancelSteal: () => void;
  setHighlight: (active: boolean) => void;
  update: (dt: number, elapsed: number, showHints?: boolean) => void;
}

type ZukoState = 'hiding' | 'alert' | 'dash-out' | 'grab' | 'dash-back' | 'peek-out' | 'peek-hold' | 'peek-back';

function createCaveSignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#332820';
    ctx.fillRect(0, 0, 512, 256);

    ctx.strokeStyle = '#9E7852';
    ctx.lineWidth = 14;
    ctx.strokeRect(14, 14, 484, 228);

    // Cute glowing emerald paw print icon
    ctx.fillStyle = '#6CF289';
    ctx.beginPath();
    ctx.arc(88, 138, 22, 0, Math.PI * 2);
    ctx.fill();
    const toes: [number, number][] = [
      [62, 102],
      [82, 88],
      [104, 92],
      [118, 110],
    ];
    for (const [tx, ty] of toes) {
      ctx.beginPath();
      ctx.arc(tx, ty, 10, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = '#FCF4DF';
    ctx.font = '700 50px "Fredoka", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText("ZUKO'S CAVE", 142, 128);

    ctx.fillStyle = '#A8E5B5';
    ctx.font = '600 24px "Nunito", system-ui, sans-serif';
    ctx.fillText('BEWARE: BALL THIEF', 146, 174);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createZukoCoatTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Warm golden-olive brown agouti base so markings stay crisp even in toon shadow
    ctx.fillStyle = '#826D52';
    ctx.fillRect(0, 0, size, size);

    // Brighter warm golden-tan flanks matching Photos 1 & 2
    for (const fx of [66, 190]) {
      const grad = ctx.createRadialGradient(fx, 130, 8, fx, 130, 78);
      grad.addColorStop(0, 'rgba(157, 134, 98, 0.85)');
      grad.addColorStop(1, 'rgba(157, 134, 98, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
    }

    // Soft warm golden-buff belly along left/right UV edges (u=0 and u=1)
    const leftBelly = ctx.createLinearGradient(0, 0, 42, 0);
    leftBelly.addColorStop(0, '#C8B088');
    leftBelly.addColorStop(1, 'rgba(200, 176, 136, 0)');
    ctx.fillStyle = leftBelly;
    ctx.fillRect(0, 0, 42, size);

    const rightBelly = ctx.createLinearGradient(size, 0, size - 42, 0);
    rightBelly.addColorStop(0, '#C8B088');
    rightBelly.addColorStop(1, 'rgba(200, 176, 136, 0)');
    ctx.fillStyle = rightBelly;
    ctx.fillRect(size - 42, 0, 42, size);

    // Subtle dorsal tone along the spine (x = 128)
    const spineShade = ctx.createLinearGradient(96, 0, 160, 0);
    spineShade.addColorStop(0, 'rgba(42, 32, 23, 0)');
    spineShade.addColorStop(0.5, 'rgba(42, 32, 23, 0.22)');
    spineShade.addColorStop(1, 'rgba(42, 32, 23, 0)');
    ctx.fillStyle = spineShade;
    ctx.fillRect(96, 0, 64, size);

    // Deterministic agouti ticking (zero flicker, warm fine fur texture)
    let seed = 4219;
    const rand = (): number => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    ctx.lineCap = 'round';
    for (let i = 0; i < 620; i++) {
      const tx = rand() * size;
      const ty = rand() * size;
      const len = 4 + rand() * 7;
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(90, 72, 52, 0.34)' : 'rgba(176, 150, 110, 0.36)';
      ctx.lineWidth = 1.0 + rand() * 0.8;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(tx + (rand() - 0.5) * 2.0, ty + len);
      ctx.stroke();
    }

    // 4 crisp parallel black shoulder stripes flowing straight back from neck (Photo 1)
    ctx.strokeStyle = '#1D1611';
    ctx.lineCap = 'round';
    for (const [sx, w, endX] of [
      [104, 4.6, 98],
      [120, 5.2, 122],
      [136, 5.2, 134],
      [152, 4.6, 158],
    ]) {
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(sx, 0);
      ctx.quadraticCurveTo(sx, 40, endX, 78);
      ctx.stroke();
    }

    // Crisp tapered central dorsal spine stripe (width ~10px instead of thick smudge)
    ctx.fillStyle = '#1D1611';
    ctx.beginPath();
    ctx.moveTo(122, 66);
    ctx.lineTo(134, 66);
    ctx.lineTo(132, 256);
    ctx.lineTo(124, 256);
    ctx.closePath();
    ctx.fill();

    // Slim, crisp flank rib mackerel stripes with bright golden-tan spacing between
    const stripeRows = [
      { y: 54, w: 4.5, start: 28, span: 82, curve: 12 },
      { y: 76, w: 5.2, start: 18, span: 88, curve: 14 },
      { y: 98, w: 5.0, start: 16, span: 90, curve: 14 },
    ];
    for (const row of stripeRows) {
      ctx.lineWidth = row.w;
      for (const side of [-1, 1] as const) {
        ctx.beginPath();
        ctx.moveTo(128 + side * row.start, row.y);
        ctx.quadraticCurveTo(
          128 + side * (row.span * 0.56),
          row.y + row.curve * 0.65,
          128 + side * row.span,
          row.y + row.curve
        );
        ctx.stroke();
      }
    }

    // Crisp broken-mackerel spotted tabby markings across lower back & haunches (y = 115..244)
    ctx.fillStyle = '#1F1712';
    const spotBands = [120, 138, 156, 174, 192, 210, 228, 242];
    for (let bi = 0; bi < spotBands.length; bi++) {
      const baseY = spotBands[bi];
      for (const side of [-1, 1] as const) {
        const offsets = bi % 2 === 0 ? [18, 40, 62, 84] : [26, 48, 70, 90];
        for (let oi = 0; oi < offsets.length; oi++) {
          const sx = 128 + side * (offsets[oi] + (rand() - 0.5) * 4);
          const sy = baseY + (rand() - 0.5) * 4 + oi * 1.1;
          const rx = 3.5 + rand() * 2.0;
          const ry = 2.4 + rand() * 1.2;
          const angle = side * (0.24 + rand() * 0.2);
          ctx.beginPath();
          ctx.ellipse(sx, sy, rx, ry, angle, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createZukoHeadTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Base warm brown-taupe agouti matching torso coat
    ctx.fillStyle = '#826D52';
    ctx.fillRect(0, 0, size, size);

    // Subtle warm golden-tan fur ticking across entire head
    let seed = 8123;
    const rand = (): number => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    ctx.lineCap = 'round';
    for (let i = 0; i < 420; i++) {
      const tx = rand() * size;
      const ty = rand() * size;
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(84, 66, 48, 0.28)' : 'rgba(176, 150, 110, 0.30)';
      ctx.lineWidth = 1.0 + rand() * 0.7;
      ctx.beginPath();
      ctx.moveTo(tx, ty);
      ctx.lineTo(tx + (rand() - 0.5) * 1.8, ty + 4 + rand() * 5);
      ctx.stroke();
    }

    // Back-of-head & crown warm golden-tan lane foundation (centered on x=192)
    const napeGlow = ctx.createRadialGradient(192, 130, 14, 192, 130, 62);
    napeGlow.addColorStop(0, '#A88F68');
    napeGlow.addColorStop(1, 'rgba(168, 143, 104, 0)');
    ctx.fillStyle = napeGlow;
    ctx.fillRect(120, 60, 144, 160);

    // Dark solid charcoal-brown/black crown cap across top/back (Photo 1)
    ctx.fillStyle = '#1E1712';
    ctx.beginPath();
    ctx.ellipse(192, 42, 62, 34, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(0, 0, size, 28);

    // 4 crisp parallel black stripes running down back of head & neck (Photo 1)
    ctx.strokeStyle = '#1A1410';
    ctx.lineCap = 'round';
    for (const [nx, w] of [
      [168, 6.0],
      [184, 6.8],
      [200, 6.8],
      [216, 6.0],
    ]) {
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(nx, 62);
      ctx.lineTo(nx, 224);
      ctx.stroke();
    }

    // Warm sandy-cream eye-bridge & muzzle highlight on front face (x = 64)
    const muzzleGlow = ctx.createRadialGradient(64, 142, 8, 64, 142, 42);
    muzzleGlow.addColorStop(0, 'rgba(206, 185, 152, 0.92)');
    muzzleGlow.addColorStop(1, 'rgba(206, 185, 152, 0)');
    ctx.fillStyle = muzzleGlow;
    ctx.fillRect(16, 98, 96, 86);

    // Crisp forehead tabby "M" centered at front (x = 64, y = 52..100)
    ctx.strokeStyle = '#1D1611';
    ctx.lineWidth = 4.6;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(46, 96);
    ctx.lineTo(52, 58);
    ctx.lineTo(64, 80);
    ctx.lineTo(76, 58);
    ctx.lineTo(82, 96);
    ctx.stroke();

    // Sweeping dark espresso cheek-liner stripes from outer eye corners (Photo 2)
    ctx.lineWidth = 4.0;
    for (const side of [-1, 1] as const) {
      ctx.beginPath();
      ctx.moveTo(64 + side * 20, 126);
      ctx.quadraticCurveTo(64 + side * 38, 132, 64 + side * 56, 138);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(64 + side * 22, 142);
      ctx.quadraticCurveTo(64 + side * 38, 150, 64 + side * 54, 158);
      ctx.stroke();
    }

    // Cute dark espresso chin shading below mouth (Photo 2)
    ctx.fillStyle = '#2A2019';
    ctx.beginPath();
    ctx.ellipse(64, 204, 24, 18, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createZukoTailTexture(): THREE.CanvasTexture {
  const width = 64;
  const height = 256;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Warm golden-tan tail base so rings pop along the entire visible length
    ctx.fillStyle = '#A08862';
    ctx.fillRect(0, 0, width, height);

    // 6 crisp alternating dark espresso-black rings spanning y = 66..248
    const ringCenters = [78, 108, 138, 168, 198, 228];
    ctx.fillStyle = '#18130F';
    for (const cy of ringCenters) {
      ctx.fillRect(0, cy - 7, width, 14);
    }

    // Solid jet-charcoal black upper tip (y = 0..66) with soft jagged fur edge
    ctx.fillStyle = '#141210';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(width, 0);
    ctx.lineTo(width, 62);
    for (let x = width; x >= 0; x -= 8) {
      const jag = x % 16 === 0 ? 68 : 56;
      ctx.lineTo(x, jag);
    }
    ctx.closePath();
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function normalizeCapsuleUvV(geo: THREE.CapsuleGeometry): THREE.CapsuleGeometry {
  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  if (!bb) return geo;
  const minY = bb.min.y;
  const spanY = Math.max(bb.max.y - minY, 0.0001);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    uv.setY(i, (pos.getY(i) - minY) / spanY);
  }
  uv.needsUpdate = true;
  return geo;
}

function tagZuko(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    child.userData.interactable = 'zuko';
  });
}

/**
 * Builds the mountainous BotW stone cave behind the Par 3 green and John's
 * mischievous brown tabby cat Zuko (with luminous blinking green eyes).
 */
export function createZukoCave(): ZukoCaveHandle {
  const group = new THREE.Group();
  group.name = 'zuko_cave_group';

  const caveGroundY = getTerrainHeight(ZUKO_CAVE.x, ZUKO_CAVE.z);
  group.position.set(ZUKO_CAVE.x, caveGroundY, ZUKO_CAVE.z);

  // Shared materials
  const rockMainMat = createToonMaterial('#827E74', { steps: 4 });
  const rockDarkMat = createToonMaterial('#67635B', { steps: 3 });
  const rockLightMat = createToonMaterial('#9B968A', { steps: 3 });
  const mossMat = createToonMaterial('#5FA846', { steps: 3 });
  const mossLightMat = createToonMaterial('#7AC454', { steps: 3 });
  const bushMat = createToonMaterial('#4B9642', { steps: 3 });
  const caveVoidMat = new THREE.MeshBasicMaterial({ color: 0x070a09 });

  // ---------------------------------------------------------------------------
  // 1. Towering Mountainous Cave Backboard
  // ---------------------------------------------------------------------------
  const mountain = new THREE.Group();
  mountain.name = 'zuko_mountain';
  group.add(mountain);

  // Deep pitch-black cavern recess centered at (0, 0, -0.5 -> -5.5)
  const voidBox = new THREE.Mesh(
    new THREE.BoxGeometry(ZUKO_CAVE.mouthWidth - 0.15, ZUKO_CAVE.mouthHeight - 0.1, 4.8),
    caveVoidMat
  );
  voidBox.position.set(0, ZUKO_CAVE.mouthHeight * 0.5 - 0.15, -2.1);
  mountain.add(voidBox);

  // Rounded dark cave mouth arch backplate so opening reads crisp and spooky-cute
  const archBack = new THREE.Mesh(
    new THREE.CircleGeometry(ZUKO_CAVE.mouthWidth * 0.5, 22, 0, Math.PI),
    caveVoidMat
  );
  archBack.position.set(0, 1.55, 0.25);
  mountain.add(archBack);

  const lowerBack = new THREE.Mesh(
    new THREE.PlaneGeometry(ZUKO_CAVE.mouthWidth, 1.85),
    caveVoidMat
  );
  lowerBack.position.set(0, 0.72, 0.25);
  mountain.add(lowerBack);

  // Ground dark shadow carpet right inside cave mouth
  const caveFloor = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 4.8), caveVoidMat);
  caveFloor.rotation.x = -Math.PI / 2;
  caveFloor.position.set(0, 0.04, -2.0);
  mountain.add(caveFloor);

  // Sculpted rugged stone arch pillars framing the cave entrance (shared with physics hitboxes!)
  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  for (let i = 0; i < ZUKO_CAVE_ROCKS.length; i++) {
    const rock = ZUKO_CAVE_ROCKS[i];
    const mat =
      rock.tone === 'dark' ? rockDarkMat : rock.tone === 'light' ? rockLightMat : rockMainMat;
    const m = new THREE.Mesh(rockGeo, mat);
    m.position.set(rock.x, rock.y - 0.35, rock.z);
    m.scale.set(rock.sx, rock.sy, rock.sz);
    m.rotation.set(i * 0.27, i * 0.63, (i % 3 - 1) * 0.12);
    m.castShadow = true;
    m.receiveShadow = true;
    addInkOutline(m, 1.032, 0x262c28);
    mountain.add(m);
  }

  // Lush BotW moss caps & small summit bushes clinging to the rocky peak
  const mossPuffGeo = new THREE.SphereGeometry(1, 10, 8);
  const mossCaps: [number, number, number, number, number, number, boolean][] = [
    [0.0, 4.95, -0.1, 2.2, 0.48, 1.5, true],
    [-2.8, 3.3, -0.1, 1.5, 0.38, 1.2, false],
    [2.9, 3.4, -0.05, 1.55, 0.4, 1.25, true],
    [-4.8, 4.0, -0.9, 2.0, 0.45, 1.6, false],
    [4.9, 4.2, -0.8, 2.05, 0.46, 1.6, true],
    [-1.1, 9.85, -4.0, 1.9, 0.52, 1.65, true],
    [1.8, 9.0, -3.7, 1.6, 0.48, 1.4, false],
  ];
  for (const [mx, my, mz, sx, sy, sz, bright] of mossCaps) {
    const mp = new THREE.Mesh(mossPuffGeo, bright ? mossLightMat : mossMat);
    mp.position.set(mx, my - 0.25, mz);
    mp.scale.set(sx, sy, sz);
    mp.receiveShadow = true;
    mountain.add(mp);
  }

  // Cute tiny pine tufts perched on the mountain shoulders
  const coneGeo = new THREE.ConeGeometry(0.95, 2.1, 7);
  const bushSpots: [number, number, number, number][] = [
    [-5.3, 4.9, -1.5, 0.92],
    [5.4, 5.1, -1.4, 0.98],
    [0.3, 10.65, -4.15, 0.8],
  ];
  for (const [tx, ty, tz, s] of bushSpots) {
    const pine = new THREE.Mesh(coneGeo, bushMat);
    pine.position.set(tx, ty, tz);
    pine.scale.setScalar(s);
    pine.castShadow = true;
    addInkOutline(pine, 1.05, 0x223222);
    mountain.add(pine);
  }

  // Shared 4-layer feathered BackSide glow rig for pulsing 3D outline on Zuko's cave sign (Free Look only)
  const glowRig = createGlowOutlineRig(0x5eff82);

  // Charming wooden paw-print sign just left of the cave mouth
  const signGroup = new THREE.Group();
  signGroup.name = 'zuko_cave_sign';
  signGroup.position.set(-4.35, 0, 2.55);
  signGroup.rotation.y = 0.28;
  const woodMat = createToonMaterial('#7C5332', { steps: 3 });
  const signPost = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 1.55, 8), woodMat);
  signPost.position.set(0, 0.72, -0.09);
  signPost.castShadow = true;
  addGlowOutline(signPost, glowRig, 0.20);
  signGroup.add(signPost);
  const signBoard = new THREE.Mesh(new THREE.BoxGeometry(2.15, 1.08, 0.12), woodMat);
  signBoard.position.y = 1.65;
  signBoard.castShadow = true;
  addInkOutline(signBoard, 1.035, 0x2c1e14);
  addGlowOutline(signBoard, glowRig, [0.34, 0.34, 0.032]);
  signGroup.add(signBoard);
  const signFace = new THREE.Mesh(
    new THREE.PlaneGeometry(1.98, 0.94),
    new THREE.MeshBasicMaterial({ map: createCaveSignTexture() })
  );
  signFace.position.set(0, 1.65, 0.068);
  signGroup.add(signFace);

  // Dedicated invisible hitbox wrapping the sign so clicking the glowing sign always triggers Zuko's cave!
  const signHitbox = new THREE.Mesh(
    new THREE.BoxGeometry(2.8, 2.6, 1.4),
    new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
      colorWrite: false,
    })
  );
  signHitbox.name = 'zuko_sign_hitbox';
  signHitbox.position.set(0, 1.3, 0);
  signGroup.add(signHitbox);
  group.add(signGroup);

  // ---------------------------------------------------------------------------
  // 2. Zuko — Spotted Brown Tabby Cat with Glowing Emerald-Green Eyes!
  // ---------------------------------------------------------------------------
  const zukoRoot = new THREE.Group();
  zukoRoot.name = 'zuko_cat';
  // Hide right inside the pitch-black cave mouth so glowing green eyes peer straight out!
  const HIDE_Z = -0.35;
  const PEEK_Z = 2.65;
  zukoRoot.position.set(0, 0, HIDE_Z);
  group.add(zukoRoot);

  const zukoBodyPivot = new THREE.Group();
  zukoRoot.add(zukoBodyPivot);

  const coatTex = createZukoCoatTexture();
  const headTex = createZukoHeadTexture();
  const tailTex = createZukoTailTexture();
  const catCoatMat = createToonMaterial('#FFFFFF', { steps: 3, map: coatTex });
  const catHeadMat = createToonMaterial('#FFFFFF', { steps: 3, map: headTex });
  const catTailMat = createToonMaterial('#FFFFFF', { steps: 3, map: tailTex });
  const catBaseMat = createToonMaterial('#826D52', { steps: 3 });
  const catDarkEarMat = createToonMaterial('#2E241C', { steps: 3 });
  const catStripeMat = createToonMaterial('#1E1712', { steps: 3 });
  const catBuffMat = createToonMaterial('#CEB896', { steps: 3 });
  const catEarTuftMat = createToonMaterial('#D8C4A2', { steps: 3 });
  const catPawMat = createToonMaterial('#CEB58D', { steps: 3 });
  const catChinMat = createToonMaterial('#2A2019', { steps: 3 });
  const catBlackTipMat = createToonMaterial('#141210', { steps: 3 });
  const catNoseMat = createToonMaterial('#8F5342', { steps: 3 });
  // Luminous glowing emerald-green cat eyes!
  const catEyeMat = new THREE.MeshBasicMaterial({ color: 0x5eff7b });
  const catPupilMat = new THREE.MeshBasicMaterial({ color: 0x0b160d });

  // Torso (scaled slightly larger than life ~1.55m wide feel so he's adorable & readable!)
  const torso = new THREE.Mesh(
    normalizeCapsuleUvV(new THREE.CapsuleGeometry(0.46, 0.68, 8, 14)),
    catCoatMat
  );
  torso.rotation.x = Math.PI / 2;
  torso.position.set(0, 0.68, 0);
  torso.castShadow = true;
  addInkOutline(torso, 1.045, 0x1d1916);
  zukoBodyPivot.add(torso);

  // Warm sandy-buff chest patch
  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.35, 10, 8), catBuffMat);
  chest.position.set(0, 0.64, 0.42);
  chest.scale.set(0.88, 0.92, 0.65);
  zukoBodyPivot.add(chest);

  // Head pivot
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 1.06, 0.56);
  zukoBodyPivot.add(headPivot);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.46, 18, 14), catHeadMat);
  head.scale.set(1.12, 0.96, 0.98);
  head.castShadow = true;
  addInkOutline(head, 1.05, 0x1d1916);
  headPivot.add(head);

  // Warm sandy-cream muzzle puffs + dark espresso chin spot (Photo 2)
  const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.21, 10, 8), catBuffMat);
  muzzle.position.set(0, -0.09, 0.34);
  muzzle.scale.set(1.2, 0.78, 0.72);
  headPivot.add(muzzle);

  const chinNub = new THREE.Mesh(new THREE.SphereGeometry(0.10, 8, 6), catChinMat);
  chinNub.position.set(0, -0.17, 0.36);
  chinNub.scale.set(1.1, 0.55, 0.7);
  headPivot.add(chinNub);

  // Warm brick-terracotta brown nose (Photo 2)
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 6), catNoseMat);
  nose.position.set(0, -0.04, 0.48);
  nose.scale.set(1.25, 0.78, 0.6);
  headPivot.add(nose);

  // Dark charcoal-brown pointed ears with fuzzy pale sandy-cream inner ear tufts (no pink!)
  const earGeo = new THREE.ConeGeometry(0.18, 0.4, 8);
  const earTuftGeo = new THREE.ConeGeometry(0.115, 0.27, 6);
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(earGeo, catDarkEarMat);
    ear.position.set(side * 0.32, 0.42, 0.02);
    ear.rotation.z = side * -0.28;
    addInkOutline(ear, 1.07, 0x1d1916);
    headPivot.add(ear);

    const earTuft = new THREE.Mesh(earTuftGeo, catEarTuftMat);
    earTuft.position.set(side * 0.32, 0.38, 0.082);
    earTuft.rotation.z = side * -0.28;
    headPivot.add(earTuft);
  }

  // Luminous glowing emerald-green eyes with dark vertical slit pupils!
  const eyePivots: THREE.Group[] = [];
  const eyeGeo = new THREE.SphereGeometry(0.14, 12, 10);
  const pupilGeo = new THREE.BoxGeometry(0.045, 0.16, 0.04);
  for (const side of [-1, 1]) {
    const ep = new THREE.Group();
    ep.position.set(side * 0.21, 0.07, 0.44);
    const eye = new THREE.Mesh(eyeGeo, catEyeMat);
    eye.scale.set(1.0, 0.92, 0.42);
    ep.add(eye);

    const pupil = new THREE.Mesh(pupilGeo, catPupilMat);
    pupil.position.set(0, 0, 0.058);
    ep.add(pupil);

    headPivot.add(ep);
    eyePivots.push(ep);
  }

  // Cute tiny whiskers
  const whiskGeo = new THREE.CylinderGeometry(0.012, 0.008, 0.38, 5);
  whiskGeo.rotateZ(Math.PI / 2);
  const whiskMat = new THREE.MeshBasicMaterial({ color: 0xe8ecf0 });
  for (const side of [-1, 1]) {
    for (const [wy, wz, rz] of [
      [-0.08, 0.36, 0.15],
      [-0.14, 0.34, -0.1],
    ]) {
      const w = new THREE.Mesh(whiskGeo, whiskMat);
      w.position.set(side * 0.35, wy, wz);
      w.rotation.z = side * rz;
      w.rotation.y = side * -0.35;
      headPivot.add(w);
    }
  }

  // Stolen golf ball held triumphantly in Zuko's jaws (hidden until grab!)
  const stolenBall = new THREE.Mesh(
    new THREE.SphereGeometry(BALL_RADIUS * 1.15, 12, 10),
    new THREE.MeshBasicMaterial({ color: 0xffffff })
  );
  stolenBall.position.set(0, -0.14, 0.62);
  stolenBall.visible = false;
  addInkOutline(stolenBall, 1.09, 0x24302a);
  headPivot.add(stolenBall);

  // 4 articulated brown tabby legs with slim dark bands & sandy-buff paws
  const legGeo = new THREE.CapsuleGeometry(0.11, 0.34, 6, 8);
  const legBandGeo = new THREE.TorusGeometry(0.112, 0.018, 5, 10);
  const legPivots: THREE.Group[] = [];
  const legCoords: [number, number][] = [
    [-0.24, 0.36],
    [0.24, 0.36],
    [-0.24, -0.36],
    [0.24, -0.36],
  ];
  for (let i = 0; i < legCoords.length; i++) {
    const [lx, lz] = legCoords[i];
    const lp = new THREE.Group();
    lp.position.set(lx, 0.48, lz);
    const leg = new THREE.Mesh(legGeo, catBaseMat);
    leg.position.y = -0.22;
    leg.castShadow = true;
    addInkOutline(leg, 1.06, 0x1d1916);
    lp.add(leg);

    for (const bandY of [-0.14, -0.27]) {
      const band = new THREE.Mesh(legBandGeo, catStripeMat);
      band.position.y = bandY;
      band.rotation.x = Math.PI / 2;
      lp.add(band);
    }

    const paw = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), catPawMat);
    paw.position.set(0, -0.4, 0.05);
    paw.scale.set(1.0, 0.65, 1.25);
    lp.add(paw);

    // 2 crisp dark espresso toe-divider ticks on the front of each paw (Photo 1)
    const toeTickGeo = new THREE.BoxGeometry(0.016, 0.04, 0.032);
    for (const tx of [-0.038, 0.038]) {
      const tick = new THREE.Mesh(toeTickGeo, catStripeMat);
      tick.position.set(tx, -0.415, 0.175);
      lp.add(tick);
    }

    zukoBodyPivot.add(lp);
    legPivots.push(lp);
  }

  // Ringed brown tabby tail ending in a plush solid black tip!
  const tailPivot = new THREE.Group();
  tailPivot.position.set(0, 0.85, -0.6);
  const tailMesh = new THREE.Mesh(
    normalizeCapsuleUvV(new THREE.CapsuleGeometry(0.095, 0.92, 6, 12)),
    catTailMat
  );
  tailMesh.position.set(0, 0.38, -0.18);
  tailMesh.rotation.x = -0.45;
  addInkOutline(tailMesh, 1.07, 0x1d1916);

  const tailTipBulb = new THREE.Mesh(new THREE.SphereGeometry(0.135, 10, 8), catBlackTipMat);
  tailTipBulb.position.set(0, 0.48, 0);
  tailTipBulb.scale.set(1.06, 1.38, 1.06);
  addInkOutline(tailTipBulb, 1.06, 0x181513);
  tailMesh.add(tailTipBulb);

  tailPivot.add(tailMesh);
  zukoBodyPivot.add(tailPivot);

  // Generous invisible hitbox covering cave mouth & Zuko
  const hitbox = new THREE.Mesh(
    new THREE.BoxGeometry(8.5, 6.2, 6.5),
    new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
      colorWrite: false,
    })
  );
  hitbox.name = 'zuko_hitbox';
  hitbox.position.set(0, 2.8, 0.0);
  group.add(hitbox);

  tagZuko(group);

  // ---------------------------------------------------------------------------
  // State machine (zero per-frame heap allocations)
  // ---------------------------------------------------------------------------
  let state: ZukoState = 'hiding';
  let stateTimer = 0;
  let blinkTimer = 2.6;
  let highlightTarget = 0;
  let highlightCurrent = 0;

  // Local steal coordinates relative to cave group
  let targetLocalX = 0;
  let targetLocalZ = 5.0;
  let onGrabCb: (() => void) | null = null;
  let onCompleteCb: (() => void) | null = null;

  // Collect non-eye parts so hiding in the cave leaves ONLY Zuko's glowing green eyes!
  const eyePartSet = new Set<THREE.Object3D>();
  for (let i = 0; i < eyePivots.length; i++) {
    eyePivots[i].traverse((obj) => eyePartSet.add(obj));
  }
  const setBodyShadowDarkening = (hiddenAmount: number): void => {
    const visible = hiddenAmount < 0.92;
    zukoBodyPivot.traverse((obj) => {
      if (obj === zukoBodyPivot || obj === headPivot || eyePartSet.has(obj) || obj === stolenBall) return;
      obj.visible = visible;
    });
    for (let i = 0; i < eyePivots.length; i++) eyePivots[i].visible = true;
  };
  setBodyShadowDarkening(1.0);

  const triggerStealSequence = (
    ballPos: THREE.Vector3,
    onGrabBall: () => void,
    onComplete: () => void
  ): void => {
    targetLocalX = ballPos.x - ZUKO_CAVE.x;
    targetLocalZ = Math.max(0.8, ballPos.z - ZUKO_CAVE.z);
    onGrabCb = onGrabBall;
    onCompleteCb = onComplete;
    stolenBall.visible = false;
    state = 'alert';
    stateTimer = 0.38;
    zukoRoot.position.set(0, 0, HIDE_Z);
    zukoRoot.rotation.set(0, Math.atan2(targetLocalX, targetLocalZ), 0);
    setBodyShadowDarkening(1.0);
  };

  const triggerPeekGreeting = (): void => {
    if (state === 'alert' || state === 'dash-out' || state === 'grab' || state === 'dash-back') return;
    stolenBall.visible = false;
    state = 'peek-out';
    stateTimer = 0.65;
    zukoRoot.position.set(0, 0, HIDE_Z);
    zukoRoot.rotation.set(0, 0, 0);
    setBodyShadowDarkening(0.0);
  };

  const cancelSteal = (): void => {
    state = 'hiding';
    stateTimer = 0;
    onGrabCb = null;
    onCompleteCb = null;
    stolenBall.visible = false;
    zukoRoot.position.set(0, 0, HIDE_Z);
    zukoRoot.rotation.set(0, 0, 0);
    zukoBodyPivot.position.y = 0;
    setBodyShadowDarkening(1.0);
  };

  const setHighlight = (active: boolean): void => {
    highlightTarget = active ? 1 : 0;
  };

  const update = (dt: number, elapsed: number, showHints = true): void => {
    const safeDt = Math.min(dt, 0.05);

    // Pulsing 3D glow outline around Zuko's cave sign (Free Look mode only!)
    highlightCurrent += (highlightTarget - highlightCurrent) * Math.min(1, safeDt * 10);
    updateGlowOutlineRig(glowRig, elapsed, 4.4, 2.9, showHints, highlightCurrent);

    // Periodic cute green-eye blink!
    blinkTimer -= safeDt;
    let blinkScaleY = 1.0;
    if (blinkTimer <= 0) {
      const bProgress = -blinkTimer / 0.16;
      if (bProgress >= 1.0) {
        blinkTimer = 2.4 + Math.random() * 2.8;
      } else {
        blinkScaleY = Math.max(0.08, 1.0 - Math.sin(bProgress * Math.PI) * 0.94);
      }
    }
    const alertZoom = state === 'alert' ? 1.38 : 1.0;
    for (let i = 0; i < eyePivots.length; i++) {
      eyePivots[i].scale.set(alertZoom, blinkScaleY * alertZoom, 1.0);
    }

    // State machine animations
    if (state === 'hiding') {
      zukoRoot.position.set(0, Math.sin(elapsed * 1.4) * 0.04, HIDE_Z);
      zukoRoot.rotation.y = Math.sin(elapsed * 0.55) * 0.18;
      headPivot.rotation.set(0, Math.sin(elapsed * 0.8) * 0.15, 0);
      setBodyShadowDarkening(1.0);
      return;
    }

    if (state === 'alert') {
      stateTimer -= safeDt;
      headPivot.rotation.x = -0.1;
      zukoRoot.position.y = Math.abs(Math.sin(elapsed * 22)) * 0.08;
      if (stateTimer <= 0) {
        state = 'dash-out';
        setBodyShadowDarkening(0.0);
      }
      return;
    }

    if (state === 'dash-out' || state === 'dash-back') {
      const goalX = state === 'dash-out' ? targetLocalX : 0;
      const goalZ = state === 'dash-out' ? targetLocalZ : HIDE_Z;
      const dx = goalX - zukoRoot.position.x;
      const dz = goalZ - zukoRoot.position.z;
      const dist = Math.hypot(dx, dz);
      const speed = state === 'dash-out' ? 12.0 : 13.5;

      if (dist <= speed * safeDt + 0.15) {
        zukoRoot.position.set(goalX, 0, goalZ);
        if (state === 'dash-out') {
          state = 'grab';
          stateTimer = 0.34;
          zukoBodyPivot.position.y = 0;
          if (onGrabCb) {
            onGrabCb();
            onGrabCb = null;
          }
          stolenBall.visible = true;
        } else {
          // Safely back inside the dark cave!
          stolenBall.visible = false;
          state = 'hiding';
          setBodyShadowDarkening(1.0);
          const done = onCompleteCb;
          onCompleteCb = null;
          if (done) done();
        }
        return;
      }

      const step = (speed * safeDt) / dist;
      zukoRoot.position.x += dx * step;
      zukoRoot.position.z += dz * step;
      zukoRoot.rotation.y = Math.atan2(dx, dz);

      // Keep grounded along clearing terrain
      const worldGround = getTerrainHeight(ZUKO_CAVE.x + zukoRoot.position.x, ZUKO_CAVE.z + zukoRoot.position.z);
      zukoRoot.position.y = worldGround - caveGroundY;

      // Joyful bouncy 4-leg cat gallop & wagging tabby tail!
      const gallop = Math.sin(elapsed * 26);
      zukoBodyPivot.position.y = Math.abs(gallop) * 0.28;
      legPivots[0].rotation.x = gallop * 0.72;
      legPivots[1].rotation.x = -gallop * 0.72;
      legPivots[2].rotation.x = -gallop * 0.72;
      legPivots[3].rotation.x = gallop * 0.72;
      tailPivot.rotation.z = Math.sin(elapsed * 18) * 0.45;
      tailPivot.rotation.x = 0.2;
      return;
    }

    if (state === 'grab') {
      stateTimer -= safeDt;
      const p = 1 - Math.max(0, stateTimer / 0.34);
      zukoBodyPivot.position.y = Math.sin(p * Math.PI) * 0.48;
      headPivot.rotation.x = Math.sin(p * Math.PI) * 0.35;
      if (stateTimer <= 0) {
        headPivot.rotation.x = 0;
        state = 'dash-back';
      }
      return;
    }

    if (state === 'peek-out') {
      stateTimer -= safeDt;
      const p = 1 - Math.max(0, stateTimer / 0.65);
      const ease = 1 - Math.pow(1 - p, 2);
      zukoRoot.position.set(0, 0, HIDE_Z + (PEEK_Z - HIDE_Z) * ease);
      zukoRoot.rotation.y = 0;
      const stride = Math.sin(elapsed * 18);
      zukoBodyPivot.position.y = Math.abs(stride) * 0.14;
      legPivots[0].rotation.x = stride * 0.45;
      legPivots[1].rotation.x = -stride * 0.45;
      legPivots[2].rotation.x = -stride * 0.45;
      legPivots[3].rotation.x = stride * 0.45;
      tailPivot.rotation.z = Math.sin(elapsed * 8) * 0.35;
      if (stateTimer <= 0) {
        state = 'peek-hold';
        stateTimer = 3.2;
        zukoBodyPivot.position.y = 0;
        for (let i = 0; i < 4; i++) legPivots[i].rotation.x = 0;
      }
      return;
    }

    if (state === 'peek-hold') {
      stateTimer -= safeDt;
      headPivot.rotation.y = Math.sin(elapsed * 1.8) * 0.28;
      tailPivot.rotation.z = Math.sin(elapsed * 5.2) * 0.42;
      if (stateTimer <= 0) {
        state = 'peek-back';
        stateTimer = 0.6;
        headPivot.rotation.y = 0;
      }
      return;
    }

    if (state === 'peek-back') {
      stateTimer -= safeDt;
      const p = 1 - Math.max(0, stateTimer / 0.6);
      zukoRoot.position.set(0, 0, PEEK_Z + (HIDE_Z - PEEK_Z) * p);
      zukoRoot.rotation.y = Math.PI;
      const stride = Math.sin(elapsed * 20);
      legPivots[0].rotation.x = stride * 0.5;
      legPivots[1].rotation.x = -stride * 0.5;
      legPivots[2].rotation.x = -stride * 0.5;
      legPivots[3].rotation.x = stride * 0.5;
      if (stateTimer <= 0) {
        zukoRoot.rotation.y = 0;
        state = 'hiding';
        setBodyShadowDarkening(1.0);
      }
    }
  };

  return {
    group,
    triggerStealSequence,
    triggerPeekGreeting,
    cancelSteal,
    setHighlight,
    update,
  };
}
