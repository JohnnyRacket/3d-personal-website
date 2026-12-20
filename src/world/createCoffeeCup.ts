import * as THREE from 'three';
import { COFFEE_CUP, getTerrainHeight } from './terrainMath';
import {
  addGlowOutline,
  addGlowOutlineToRig,
  addInkOutline,
  createGlowOutlineRig,
  createToonMaterial,
  updateGlowOutlineRig,
} from './toonMaterials';

export interface CoffeeCupHandle {
  group: THREE.Group;
  triggerClickAnimation: () => void;
  triggerBallSplash: () => void;
  setHighlight: (active: boolean) => void;
  update: (dt: number, elapsed: number, showHints?: boolean) => void;
  getCoffeeSurfaceY: () => number;
}

interface SteamWisp {
  mesh: THREE.Mesh;
  material: THREE.MeshToonMaterial;
  phase: number;
  speed: number;
  baseAngle: number;
  radius: number;
  maxHeight: number;
  baseScale: number;
}

interface RippleRing {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  active: boolean;
  age: number;
  duration: number;
  startScale: number;
  endScale: number;
}

const MAX_RIPPLES = 4;
const STEAM_COUNT = 8;

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * Generates a high-contrast ceramic exterior + dark espresso interior texture
 * aligned with exact LatheGeometry profile indices.
 */
function createMugTexture(outerEndV: number, rimEndV: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  const w = canvas.width;
  const h = canvas.height;
  // Remember CanvasTexture has flipY = true: v = 0 is bottom (y = h), v = 1 is top (y = 0)
  const vToY = (v: number): number => h * (1 - v);

  // Solid single-color burnt orange-brown terracotta stoneware glaze (exact Big Nerd Ranch mug!)
  ctx.fillStyle = '#B6572A';
  ctx.fillRect(0, 0, w, h);

  // Very subtle natural kiln shading near the very bottom
  const baseGrad = ctx.createLinearGradient(0, vToY(0), 0, vToY(outerEndV * 0.22));
  baseGrad.addColorStop(0, '#9E461F');
  baseGrad.addColorStop(1, '#B6572A');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, vToY(outerEndV * 0.22), w, h - vToY(outerEndV * 0.22));

  // Crisp unglazed cream-white ceramic foot ring at very bottom bevel edge (indices 0..3)
  const footTopY = vToY(3.15 / 16);
  ctx.fillStyle = '#EAE2D8';
  ctx.fillRect(0, footTopY, w, h - footTopY);

  // Matching solid burnt-orange top rim glaze
  const rimStartY = vToY(rimEndV);
  const rimBotY = vToY(outerEndV);
  ctx.fillStyle = '#B6572A';
  ctx.fillRect(0, rimStartY, w, rimBotY - rimStartY);

  // Soft toasted inner rim highlight
  ctx.fillStyle = '#8F3E1B';
  ctx.fillRect(0, rimStartY - 2, w, 5);

  // Dark espresso ceramic glaze inside the hollow cavity
  const innerGrad = ctx.createLinearGradient(0, 0, 0, rimStartY);
  innerGrad.addColorStop(0, '#2B180E');
  innerGrad.addColorStop(0.55, '#46291A');
  innerGrad.addColorStop(1, '#6E3219');
  ctx.fillStyle = innerGrad;
  ctx.fillRect(0, 0, w, rimStartY);

  // Draw the iconic Big Nerd Ranch looped cowboy hat + wordmark at u = 0 / 1.0 (facing tee!)
  // Straight wall spans indices 4..8 (2.80m over 128px => 0.0219 m/px Y vs 9.30m/1024px => 0.0091 m/px X).
  // Scaling Y by 0.42 restores an exact 1:1 visual aspect ratio on the cylindrical mug!
  const emblemY = vToY(6.45 / 16);
  const drawBnrLogo = (cx: number): void => {
    ctx.save();
    ctx.translate(cx, emblemY);
    ctx.scale(1.0, 0.42);
    ctx.strokeStyle = '#342822';
    ctx.fillStyle = '#342822';

    // Exact Big Nerd Ranch minimalist wide infinity-loop cowboy hat mark
    ctx.lineWidth = 11;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(-48, 8);
    ctx.bezierCurveTo(-60, -2, -52, -22, -32, -12);
    ctx.bezierCurveTo(-16, -4, 0, 6, 16, 12);
    ctx.bezierCurveTo(38, 20, 56, 10, 48, -8);
    ctx.bezierCurveTo(40, -24, 20, -16, 2, -6);
    ctx.bezierCurveTo(-16, 4, -32, 16, -48, 8);
    ctx.stroke();

    // Classic low pinched cowboy hat crown sitting snugly above the brim loop
    ctx.beginPath();
    ctx.moveTo(-28, -12);
    ctx.bezierCurveTo(-26, -42, -14, -50, -7, -42);
    ctx.quadraticCurveTo(0, -34, 7, -42);
    ctx.bezierCurveTo(14, -50, 26, -42, 28, -14);
    ctx.stroke();

    // Clean bold wordmark centered straight under the cowboy hat (matching mug photo!)
    ctx.font = '800 30px "Inter", "Nunito", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText('Big Nerd Ranch', 0, 28);

    ctx.restore();
  };
  drawBnrLogo(0);
  drawBnrLogo(w);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a rich 512x512 latte-art CanvasTexture with velvety crema and a rosetta heart.
 */
function createLatteArtTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const cx = 256;
  const cy = 256;

  // Deep espresso base radial gradient
  const bg = ctx.createRadialGradient(cx, cy, 40, cx, cy, 256);
  bg.addColorStop(0, '#7C4B2C');
  bg.addColorStop(0.62, '#623A24');
  bg.addColorStop(0.88, '#4E2D1B');
  bg.addColorStop(1, '#3A2012');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 512);

  // Velvety golden crema swirl rings
  ctx.save();
  ctx.translate(cx, cy);
  for (let i = 0; i < 6; i++) {
    const r = 180 + i * 11;
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(206, 154, 102, 0.25)' : 'rgba(135, 84, 48, 0.32)';
    ctx.lineWidth = 8 - i * 0.6;
    ctx.beginPath();
    ctx.arc(0, 0, r, i * 0.7, i * 0.7 + Math.PI * 1.45);
    ctx.stroke();
  }

  // Stylized latte-art tulip / heart-rosetta in creamy microfoam
  const foamColor = '#FAF0DC';
  const cremaShadow = '#D49E6E';

  // Soft crema halo behind foam
  ctx.fillStyle = cremaShadow;
  ctx.beginPath();
  ctx.arc(0, 12, 134, 0, Math.PI * 2);
  ctx.fill();

  // Warm inner espresso canvas for crisp tulip petals
  const midEspresso = ctx.createRadialGradient(0, 10, 20, 0, 10, 126);
  midEspresso.addColorStop(0, '#734427');
  midEspresso.addColorStop(1, '#5B341E');
  ctx.fillStyle = midEspresso;
  ctx.beginPath();
  ctx.arc(0, 12, 120, 0, Math.PI * 2);
  ctx.fill();

  // Draw layered rosetta heart petals
  const drawTulipArc = (offsetY: number, width: number, height: number, color: string): void => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, offsetY + height * 0.52);
    ctx.bezierCurveTo(
      -width * 1.15,
      offsetY + height * 0.12,
      -width * 0.95,
      offsetY - height * 0.85,
      0,
      offsetY - height * 0.3
    );
    ctx.bezierCurveTo(
      width * 0.95,
      offsetY - height * 0.85,
      width * 1.15,
      offsetY + height * 0.12,
      0,
      offsetY + height * 0.52
    );
    ctx.closePath();
    ctx.fill();
  };

  drawTulipArc(24, 106, 98, foamColor);
  drawTulipArc(10, 82, 76, '#6A3E24');
  drawTulipArc(-6, 76, 74, foamColor);
  drawTulipArc(-20, 56, 54, '#6E4126');
  drawTulipArc(-38, 48, 56, foamColor);

  // Cute top pull-through stem line
  ctx.strokeStyle = foamColor;
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, -68);
  ctx.lineTo(0, 74);
  ctx.stroke();

  // Subtle glossy microfoam highlight bubbles
  ctx.fillStyle = 'rgba(255, 253, 245, 0.55)';
  ctx.beginPath();
  ctx.ellipse(-66, -78, 16, 8, -0.55, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(-44, -96, 5, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(82, 68, 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(98, 46, 3.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a crisp cafe A-frame chalkboard CanvasTexture.
 */
function createChalkboardTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 384;
  const ctx = canvas.getContext('2d')!;

  // Matte slate chalkboard green-charcoal
  ctx.fillStyle = '#26332F';
  ctx.fillRect(0, 0, 512, 384);

  // Very subtle chalk dust smudge gradient
  const dust = ctx.createRadialGradient(256, 175, 20, 256, 192, 260);
  dust.addColorStop(0, 'rgba(255, 250, 235, 0.08)');
  dust.addColorStop(1, 'rgba(0, 0, 0, 0.14)');
  ctx.fillStyle = dust;
  ctx.fillRect(0, 0, 512, 384);

  // Dashed chalk border
  ctx.strokeStyle = 'rgba(252, 245, 224, 0.72)';
  ctx.lineWidth = 4;
  ctx.setLineDash([12, 10]);
  drawRoundedRect(ctx, 20, 20, 472, 344, 18);
  ctx.stroke();
  ctx.setLineDash([]);

  // Small steaming espresso cup icon drawn in warm chalk
  ctx.save();
  ctx.translate(256, 104);
  ctx.strokeStyle = '#F7E7C4';
  ctx.fillStyle = '#F7E7C4';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Cup body
  ctx.beginPath();
  ctx.moveTo(-36, -12);
  ctx.lineTo(36, -12);
  ctx.quadraticCurveTo(32, 32, 0, 32);
  ctx.quadraticCurveTo(-32, 32, -36, -12);
  ctx.closePath();
  ctx.fill();
  // Cup handle
  ctx.beginPath();
  ctx.arc(36, 6, 14, -Math.PI * 0.48, Math.PI * 0.48);
  ctx.stroke();
  // Saucer line
  ctx.beginPath();
  ctx.moveTo(-48, 39);
  ctx.lineTo(48, 39);
  ctx.stroke();
  // Steam curls
  ctx.strokeStyle = '#5FD1C6';
  ctx.lineWidth = 4.5;
  for (const sx of [-16, 0, 16]) {
    ctx.beginPath();
    ctx.moveTo(sx, -22);
    ctx.bezierCurveTo(sx - 8, -32, sx + 8, -42, sx, -52);
    ctx.stroke();
  }
  ctx.restore();

  // Headline copy
  ctx.textAlign = 'center';
  ctx.fillStyle = '#FCF4DF';
  ctx.font = '800 44px "Inter", "Segoe UI", system-ui, sans-serif';
  ctx.fillText('CHIP IN FOR', 256, 212);

  ctx.fillStyle = '#F6C054';
  ctx.font = '900 58px "Inter", "Segoe UI", system-ui, sans-serif';
  ctx.fillText('ESPRESSO', 256, 274);

  // Small Par 3 Cafe footer banner
  ctx.fillStyle = '#7CE0D6';
  ctx.font = '700 22px "Inter", "Segoe UI", system-ui, sans-serif';
  ctx.fillText('★  PAR 3 CAFE  ·  FRESH POUR  ★', 256, 330);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function tagCoffee(obj: THREE.Object3D): void {
  obj.userData.interactable = 'coffee';
  obj.traverse((child) => {
    child.userData.interactable = 'coffee';
  });
}

export function createCoffeeCup(): CoffeeCupHandle {
  const groundY = getTerrainHeight(COFFEE_CUP.x, COFFEE_CUP.z);
  const group = new THREE.Group();
  group.name = 'coffee_cup_landmark';
  group.position.set(COFFEE_CUP.x, groundY, COFFEE_CUP.z);

  const patioTopY = 0.08;
  const mugBaseY = patioTopY + 0.01;
  const mugHeight = COFFEE_CUP.height;
  const outerR = COFFEE_CUP.outerRadius;
  const innerR = COFFEE_CUP.innerRadius;
  const coffeeSurfaceLocalY = COFFEE_CUP.coffeeLevelOffset;

  // Angle front logo & chalkboard sign cleanly toward the initial hero camera view (~32°)
  const mugFacingAngle = 0.56;

  // ---------------------------------------------------------------------------
  // 1. Stone / Wood Cafe Coaster Patio Ring (flush with ground)
  // ---------------------------------------------------------------------------
  const patioGroup = new THREE.Group();
  patioGroup.name = 'coffee_patio';

  const stoneRimMat = createToonMaterial('#D9CEB8', { steps: 3 });
  const patioRimGeo = new THREE.CylinderGeometry(outerR + 1.02, outerR + 1.14, patioTopY + 0.04, 40);
  const patioRim = new THREE.Mesh(patioRimGeo, stoneRimMat);
  patioRim.position.y = (patioTopY - 0.04) * 0.5;
  patioRim.receiveShadow = true;
  patioRim.castShadow = false;
  patioGroup.add(patioRim);

  const coasterWoodMat = createToonMaterial('#B98456', { steps: 3 });
  const coasterGeo = new THREE.CylinderGeometry(outerR + 0.78, outerR + 0.84, 0.05, 36);
  const coaster = new THREE.Mesh(coasterGeo, coasterWoodMat);
  coaster.position.y = patioTopY - 0.005;
  coaster.receiveShadow = true;
  patioGroup.add(coaster);

  // Subtle decorative coaster plank ring lines
  const grooveMat = createToonMaterial('#91633B', { steps: 3 });
  const innerRingGeo = new THREE.RingGeometry(outerR + 0.56, outerR + 0.66, 36);
  innerRingGeo.rotateX(-Math.PI / 2);
  const innerRing = new THREE.Mesh(innerRingGeo, grooveMat);
  innerRing.position.y = patioTopY + 0.022;
  innerRing.receiveShadow = true;
  patioGroup.add(innerRing);

  group.add(patioGroup);

  // Shared 4-layer diffuse BackSide glow rig for pulsing 3D clickable outline (Free Look only)
  const glowRig = createGlowOutlineRig(0xffd24d);

  // ---------------------------------------------------------------------------
  // 2. GENUINELY HOLLOW Straight Cylindrical Mug (Big Nerd Ranch style!)
  // ---------------------------------------------------------------------------
  const mugPivot = new THREE.Group();
  mugPivot.name = 'coffee_mug_pivot';
  mugPivot.position.set(0, mugBaseY, 0);
  // Orient front cowboy-hat logo & wordmark toward the initial hero camera sightline
  mugPivot.rotation.y = mugFacingAngle;
  group.add(mugPivot);

  // Straight-sided classic office mug cylinder with crisp unglazed white foot ring & rounded lip
  const mugPts: THREE.Vector2[] = [
    new THREE.Vector2(0.0, 0.0),                                 // 0: bottom center
    new THREE.Vector2(outerR * 0.88, 0.0),                       // 1: foot ring inner
    new THREE.Vector2(outerR * 0.95, 0.02),                      // 2: foot ring outer
    new THREE.Vector2(outerR * 0.99, 0.09),                      // 3: crisp foot bevel
    new THREE.Vector2(outerR, 0.18),                             // 4: straight lower wall
    new THREE.Vector2(outerR, mugHeight * 0.36),                 // 5: straight mid-lower wall
    new THREE.Vector2(outerR, mugHeight * 0.58),                 // 6: straight mid-upper wall
    new THREE.Vector2(outerR, mugHeight * 0.80),                 // 7: straight upper wall
    new THREE.Vector2(outerR, mugHeight - 0.12),                 // 8: approach rim
    new THREE.Vector2(outerR - 0.025, mugHeight - 0.03),         // 9: outer rim lip
    new THREE.Vector2((outerR + innerR) * 0.5, mugHeight),       // 10: top rounded rim
    new THREE.Vector2(innerR + 0.03, mugHeight - 0.03),          // 11: inner rim lip
    new THREE.Vector2(innerR, mugHeight - 0.12),                 // 12: top inner cavity
    new THREE.Vector2(innerR, mugHeight * 0.50),                 // 13: mid inner cavity
    new THREE.Vector2(innerR, mugHeight * 0.16),                 // 14: lower inner wall
    new THREE.Vector2(innerR * 0.88, 0.18),                      // 15: inner base curve
    new THREE.Vector2(0.0, 0.16),                                // 16: inner floor center
  ];
  const outerEndV = 9 / (mugPts.length - 1);
  const rimEndV = 11 / (mugPts.length - 1);

  const mugGeo = new THREE.LatheGeometry(mugPts, 48);
  const mugTex = createMugTexture(outerEndV, rimEndV);
  const mugMat = createToonMaterial('#FFFFFF', {
    map: mugTex,
    steps: 4,
  });
  const mugMesh = new THREE.Mesh(mugGeo, mugMat);
  mugMesh.name = 'coffee_mug_body';
  mugMesh.castShadow = true;
  mugMesh.receiveShadow = true;
  addInkOutline(mugMesh, 1.022, 0x3b2c22);
  mugPivot.add(mugMesh);

  // Clean closed outer glow cylinder wrapping the mug (keeps hollow latte interior clean!)
  const mugGlowAnchor = new THREE.Group();
  mugGlowAnchor.name = 'coffee_mug_glow_anchor';
  mugGlowAnchor.position.y = mugHeight * 0.5;
  mugPivot.add(mugGlowAnchor);
  addGlowOutlineToRig(
    mugGlowAnchor,
    new THREE.CylinderGeometry(outerR, outerR, mugHeight, 36),
    glowRig,
    [0.42, 0.32, 0.42],
    'coffee'
  );

  // Classic solid burnt-orange D-handle mounted on the RIGHT side (+X local, matching photo!)
  const handleCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(outerR - 0.10, mugHeight * 0.77, 0),
    new THREE.Vector3(outerR + 0.56, mugHeight * 0.76, 0),
    new THREE.Vector3(outerR + 0.78, mugHeight * 0.50, 0),
    new THREE.Vector3(outerR + 0.56, mugHeight * 0.25, 0),
    new THREE.Vector3(outerR - 0.10, mugHeight * 0.24, 0),
  ]);
  const handleGeo = new THREE.TubeGeometry(handleCurve, 26, 0.21, 14, false);
  handleGeo.scale(1, 1, 0.86);
  const handleMat = createToonMaterial('#B6572A', { steps: 4 });
  const handleMesh = new THREE.Mesh(handleGeo, handleMat);
  handleMesh.name = 'coffee_mug_handle';
  handleMesh.castShadow = true;
  handleMesh.receiveShadow = true;
  addInkOutline(handleMesh, 1.06, 0x3b2c22);
  addGlowOutline(handleMesh, glowRig, 0.34);
  mugPivot.add(handleMesh);

  // ---------------------------------------------------------------------------
  // 5. Latte-Art Coffee Surface + Animated Foam Ripples
  // ---------------------------------------------------------------------------
  const coffeeLocalY = coffeeSurfaceLocalY - mugBaseY;
  const coffeeTex = createLatteArtTexture();
  const coffeeGeo = new THREE.CircleGeometry(innerR + 0.03, 44);
  coffeeGeo.rotateX(-Math.PI / 2);
  const coffeeMat = createToonMaterial('#FFFFFF', {
    map: coffeeTex,
    steps: 4,
    emissive: new THREE.Color('#3C1E0B'),
    emissiveIntensity: 0.18,
  });
  const coffeeSurface = new THREE.Mesh(coffeeGeo, coffeeMat);
  coffeeSurface.name = 'coffee_latte_surface';
  coffeeSurface.position.y = coffeeLocalY;
  coffeeSurface.receiveShadow = true;
  // Slightly turn latte art toward tee sightline so the heart faces upright
  coffeeSurface.rotation.y = 0.0;
  mugPivot.add(coffeeSurface);

  // Latte-art pulse glow disc (flashes gently on click / splash)
  const glowGeo = new THREE.CircleGeometry(innerR * 0.96, 36);
  glowGeo.rotateX(-Math.PI / 2);
  const glowMat = new THREE.MeshBasicMaterial({
    color: 0xffdf9e,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const latteGlow = new THREE.Mesh(glowGeo, glowMat);
  latteGlow.position.y = coffeeLocalY + 0.018;
  mugPivot.add(latteGlow);

  // Pooled concentric translucent foam ripple rings
  const rippleGeo = new THREE.RingGeometry(0.18, 0.28, 36);
  rippleGeo.rotateX(-Math.PI / 2);
  const ripples: RippleRing[] = [];
  for (let i = 0; i < MAX_RIPPLES; i++) {
    const rMat = new THREE.MeshBasicMaterial({
      color: 0xfbf0db,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const rMesh = new THREE.Mesh(rippleGeo, rMat);
    rMesh.name = `coffee_ripple_${i}`;
    rMesh.position.y = coffeeLocalY + 0.026 + i * 0.002;
    rMesh.visible = false;
    mugPivot.add(rMesh);
    ripples.push({
      mesh: rMesh,
      material: rMat,
      active: false,
      age: 0,
      duration: 1.4,
      startScale: 0.35,
      endScale: 4.0,
    });
  }

  // ---------------------------------------------------------------------------
  // 5b. Low Bubbling Rim Froth Pillows (Stage 2 erupts via dynamic particle fountain!)
  // ---------------------------------------------------------------------------
  const volcanoGroup = new THREE.Group();
  volcanoGroup.name = 'coffee_volcano_froth';
  volcanoGroup.position.set(0, coffeeLocalY + 0.08, 0);
  volcanoGroup.visible = false;

  const frothCreamMat = createToonMaterial('#FFF9EC', { steps: 3 });
  const frothLatteMat = createToonMaterial('#F4E2C1', { steps: 3 });
  const frothCremaMat = createToonMaterial('#DCAD74', { steps: 3 });

  const foamBlobGeo = new THREE.SphereGeometry(0.38, 11, 9);
  const foamBlobs: THREE.Mesh[] = [];
  const frothSpecs: [number, number, number, number, THREE.MeshToonMaterial][] = [
    [0.0, 0.14, 0.0, 1.12, frothCreamMat],
    [-0.56, 0.10, 0.28, 0.88, frothLatteMat],
    [0.58, 0.11, 0.22, 0.92, frothCreamMat],
    [-0.38, 0.09, -0.54, 0.84, frothCremaMat],
    [0.44, 0.09, -0.50, 0.82, frothLatteMat],
    [-0.80, 0.05, -0.12, 0.72, frothCreamMat],
    [0.78, 0.06, -0.10, 0.75, frothCremaMat],
  ];
  for (let i = 0; i < frothSpecs.length; i++) {
    const [fx, fy, fz, fs, fmat] = frothSpecs[i];
    const blob = new THREE.Mesh(foamBlobGeo, fmat);
    blob.position.set(fx, fy, fz);
    blob.scale.set(fs, fs * 0.62, fs);
    addInkOutline(blob, 1.045, 0x4a2c20);
    volcanoGroup.add(blob);
    foamBlobs.push(blob);
  }
  mugPivot.add(volcanoGroup);

  // ---------------------------------------------------------------------------
  // 6. Rising Cel-Shaded Steam Wisps
  // ---------------------------------------------------------------------------
  const steamGeo = new THREE.SphereGeometry(0.17, 12, 10);
  const steamGroup = new THREE.Group();
  steamGroup.name = 'coffee_steam';
  steamGroup.position.y = coffeeSurfaceLocalY + 0.25;
  group.add(steamGroup);

  const steamWisps: SteamWisp[] = [];
  for (let i = 0; i < STEAM_COUNT; i++) {
    const sMat = createToonMaterial('#FFFDF7', {
      steps: 3,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
      emissive: new THREE.Color('#FFF6E3'),
      emissiveIntensity: 0.4,
    });
    const sMesh = new THREE.Mesh(steamGeo, sMat);
    sMesh.castShadow = false;
    sMesh.receiveShadow = false;
    steamGroup.add(sMesh);
    steamWisps.push({
      mesh: sMesh,
      material: sMat,
      phase: i / STEAM_COUNT,
      speed: 0.24 + (i % 3) * 0.045,
      baseAngle: (i / STEAM_COUNT) * Math.PI * 2,
      radius: 0.28 + (i % 3) * 0.26,
      maxHeight: 2.3 + (i % 2) * 0.6,
      baseScale: 0.8 + (i % 3) * 0.24,
    });
  }

  // ---------------------------------------------------------------------------
  // 7. Cute Cafe Chalkboard A-Frame Sign (outside ball drop zone)
  // ---------------------------------------------------------------------------
  const signGroup = new THREE.Group();
  signGroup.name = 'coffee_chalkboard_sign';
  const signLocalX = 1.65;
  const signLocalZ = 2.45;
  const signWorldY = getTerrainHeight(COFFEE_CUP.x + signLocalX, COFFEE_CUP.z + signLocalZ);
  signGroup.position.set(signLocalX, signWorldY - groundY, signLocalZ);
  signGroup.scale.setScalar(0.78);
  signGroup.rotation.y = mugFacingAngle;

  const frameWoodMat = createToonMaterial('#9C6639', { steps: 3 });
  const legGeo = new THREE.BoxGeometry(0.11, 2.05, 0.11);
  const boardGeo = new THREE.BoxGeometry(1.78, 1.32, 0.10);
  const chalkTex = createChalkboardTexture();
  const chalkFaceMat = new THREE.MeshBasicMaterial({ map: chalkTex });
  const chalkGeo = new THREE.PlaneGeometry(1.62, 1.18);

  // Front A-frame panel tilted gently back for readability
  const frontPanel = new THREE.Group();
  frontPanel.position.set(0, 0.0, 0.34);
  frontPanel.rotation.x = -0.18;
  const frontLegL = new THREE.Mesh(legGeo, frameWoodMat);
  frontLegL.position.set(-0.84, 1.0, 0);
  frontLegL.castShadow = true;
  frontPanel.add(frontLegL);
  const frontLegR = new THREE.Mesh(legGeo, frameWoodMat);
  frontLegR.position.set(0.84, 1.0, 0);
  frontLegR.castShadow = true;
  frontPanel.add(frontLegR);
  const board = new THREE.Mesh(boardGeo, frameWoodMat);
  board.position.set(0, 1.24, 0);
  board.castShadow = true;
  board.receiveShadow = true;
  addInkOutline(board, 1.03, 0x3b2c22);
  frontPanel.add(board);
  const chalkFace = new THREE.Mesh(chalkGeo, chalkFaceMat);
  chalkFace.position.set(0, 1.24, 0.056);
  frontPanel.add(chalkFace);
  signGroup.add(frontPanel);

  // Rear A-frame support legs
  const rearPanel = new THREE.Group();
  rearPanel.position.set(0, 0.0, -0.34);
  rearPanel.rotation.x = 0.18;
  const rearLegL = new THREE.Mesh(legGeo, frameWoodMat);
  rearLegL.position.set(-0.84, 1.0, 0);
  rearLegL.castShadow = true;
  rearPanel.add(rearLegL);
  const rearLegR = new THREE.Mesh(legGeo, frameWoodMat);
  rearLegR.position.set(0.84, 1.0, 0);
  rearLegR.castShadow = true;
  rearPanel.add(rearLegR);
  const crossBar = new THREE.Mesh(new THREE.BoxGeometry(1.74, 0.10, 0.08), frameWoodMat);
  crossBar.position.set(0, 0.72, 0);
  rearPanel.add(crossBar);
  signGroup.add(rearPanel);

  group.add(signGroup);

  // ---------------------------------------------------------------------------
  // 8. Invisible generous hitbox for effortless click picking
  // ---------------------------------------------------------------------------
  const hitboxGeo = new THREE.CylinderGeometry(outerR + 0.85, outerR + 0.95, mugHeight + 0.65, 16);
  const hitboxMat = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const hitbox = new THREE.Mesh(hitboxGeo, hitboxMat);
  hitbox.name = 'coffee_hitbox';
  hitbox.position.y = (mugHeight + 0.5) * 0.5 + 0.05;
  group.add(hitbox);

  // Tag all mug/saucer/sign/hitbox meshes as interactable
  tagCoffee(group);
  // Keep patio rim untagged so ground clicks near edge feel natural, keep saucer/mug/sign/hitbox tagged
  patioGroup.traverse((child) => {
    delete child.userData.interactable;
  });

  // ---------------------------------------------------------------------------
  // Animation state (zero per-frame heap allocations)
  // ---------------------------------------------------------------------------
  let highlightTarget = 0;
  let highlightCurrent = 0;
  let clickTimer = 0;
  let splashTimer = 0;
  let volcanoTimer = 0;
  const VOLCANO_DURATION = 2.65;
  const SHAKE_PHASE_END = 0.72;
  let steamBoost = 0;
  let latteGlowLevel = 0;
  let rippleSpawnCooldown = 0;
  let nextRippleIdx = 0;
  let ambientRippleTimer = 2.4;

  const spawnRipple = (duration: number, startScale: number, endScale: number): void => {
    const r = ripples[nextRippleIdx];
    nextRippleIdx = (nextRippleIdx + 1) % MAX_RIPPLES;
    r.active = true;
    r.age = 0;
    r.duration = duration;
    r.startScale = startScale;
    r.endScale = endScale;
    r.mesh.visible = true;
    r.mesh.scale.setScalar(startScale);
    r.material.opacity = 0.78;
  };

  const triggerClickAnimation = (): void => {
    clickTimer = 0.95;
    steamBoost = Math.max(steamBoost, 1.35);
    latteGlowLevel = 1.0;
    spawnRipple(1.35, 0.45, 4.0);
    rippleSpawnCooldown = 0.24;
  };

  const triggerBallSplash = (): void => {
    splashTimer = 1.1;
    volcanoTimer = VOLCANO_DURATION;
    steamBoost = Math.max(steamBoost, 2.8);
    latteGlowLevel = 1.0;
    spawnRipple(1.0, 0.38, 4.2);
    rippleSpawnCooldown = 0.11;
  };

  const setHighlight = (active: boolean): void => {
    highlightTarget = active ? 1 : 0;
  };

  const getCoffeeSurfaceY = (): number => groundY + COFFEE_CUP.coffeeLevelOffset;

  const update = (dt: number, elapsed: number, showHints = true): void => {
    const clampedDt = Math.min(dt, 0.05);

    // Pulsing 3D glow outline around mug body & handle (Free Look mode only!)
    highlightCurrent += (highlightTarget - highlightCurrent) * Math.min(1, clampedDt * 10);
    updateGlowOutlineRig(glowRig, elapsed, 2.1, 3.0, showHints, highlightCurrent);

    // Decay secondary animation drivers
    if (steamBoost > 0) steamBoost = Math.max(0, steamBoost - clampedDt * 0.9);
    if (latteGlowLevel > 0) latteGlowLevel = Math.max(0, latteGlowLevel - clampedDt * 1.4);

    // Compute mug hop / pressurized shake -> coffee volcano eruption!
    let shakeX = 0;
    let shakeZ = 0;
    let hopY = 0;
    let scaleX = 1;
    let scaleY = 1;
    let scaleZ = 1;
    let tiltX = 0;
    let tiltZ = 0;
    let coffeeSwellY = 0;

    if (volcanoTimer > 0) {
      volcanoTimer = Math.max(0, volcanoTimer - clampedDt);
      const elapsedVolcano = VOLCANO_DURATION - volcanoTimer;

      if (elapsedVolcano < SHAKE_PHASE_END) {
        // Stage 1: Escalating pressurized rattle shake & swelling coffee!
        const p = elapsedVolcano / SHAKE_PHASE_END; // 0 -> 1
        const amp = 0.12 + p * 0.28;
        shakeX = Math.sin(elapsedVolcano * 68) * amp;
        shakeZ = Math.cos(elapsedVolcano * 79) * amp;
        tiltX = Math.sin(elapsedVolcano * 54) * (0.04 + p * 0.085);
        tiltZ = Math.cos(elapsedVolcano * 61) * (0.04 + p * 0.095);
        // Bulge outward slightly as espresso pressure builds
        scaleX = 1 + p * 0.075;
        scaleZ = 1 + p * 0.075;
        scaleY = 1 - p * 0.065;
        coffeeSwellY = p * 0.36;
        volcanoGroup.visible = false;
      } else {
        // Stage 2: COFFEE VOLCANO ERUPTION!
        const er = (elapsedVolcano - SHAKE_PHASE_END) / (VOLCANO_DURATION - SHAKE_PHASE_END); // 0 -> 1
        steamBoost = Math.max(steamBoost, (1 - er) * 3.0);

        // Recoil bounce on mug
        if (er < 0.25) {
          const rT = er / 0.25;
          hopY = Math.sin(rT * Math.PI) * 0.72;
          scaleY = 1 + Math.sin(rT * Math.PI) * 0.14;
          scaleX = 1 - Math.sin(rT * Math.PI) * 0.06;
          scaleZ = 1 - Math.sin(rT * Math.PI) * 0.06;
        } else {
          const d = Math.exp(-(er - 0.25) * 4.5);
          tiltZ = Math.sin(er * 24) * 0.05 * d;
        }

        // Bubbling frothy oat-milk pillows surge right at the mug lip (no rigid spike!)
        volcanoGroup.visible = true;
        const burstUp = er < 0.14 ? 1 - Math.pow(1 - er / 0.14, 3) : 1.0;
        const fadeDown = er > 0.58 ? 1 - (er - 0.58) / 0.42 : 1.0;
        volcanoGroup.scale.set(1, 1, 1);
        volcanoGroup.rotation.y = elapsedVolcano * 0.9;
        coffeeSwellY = 0.44 * Math.max(0, fadeDown);

        for (let i = 0; i < foamBlobs.length; i++) {
          const [fx, fy, fz, baseS] = frothSpecs[i];
          const bubble = 1.0 + 0.18 * Math.sin(elapsedVolcano * (16 + i * 2.1) + i);
          const lifeScale = Math.max(0.02, burstUp * fadeDown * baseS * bubble);
          const spread = 1.0 + er * 0.24;
          foamBlobs[i].position.set(
            fx * spread,
            fy + 0.28 * Math.sin(er * Math.PI) + 0.08 * Math.sin(elapsedVolcano * 18 + i),
            fz * spread
          );
          foamBlobs[i].scale.set(lifeScale, lifeScale * 0.62, lifeScale);
        }
      }
    } else {
      volcanoGroup.visible = false;
    }

    if (clickTimer > 0) {
      clickTimer = Math.max(0, clickTimer - clampedDt);
      const t = 1 - clickTimer / 0.95; // 0 -> 1
      if (t < 0.16) {
        // Anticipation squash
        const s = t / 0.16;
        scaleY = 1 - 0.12 * s;
        scaleX = 1 + 0.08 * s;
        scaleZ = 1 + 0.08 * s;
      } else if (t < 0.62) {
        // Joyful hop & stretch
        const h = (t - 0.16) / 0.46;
        const arc = Math.sin(h * Math.PI);
        hopY = arc * 0.95;
        const stretch = Math.sin(h * Math.PI) * 0.12;
        scaleY = 1 + stretch;
        scaleX = 1 - stretch * 0.45;
        scaleZ = 1 - stretch * 0.45;
        tiltZ = Math.sin(h * Math.PI * 2) * 0.07;
      } else {
        // Settling elastic bounce
        const b = (t - 0.62) / 0.38;
        const damp = Math.exp(-b * 4.5);
        const osc = Math.sin(b * Math.PI * 2.5);
        scaleY = 1 - 0.08 * damp * osc;
        scaleX = 1 + 0.05 * damp * osc;
        scaleZ = 1 + 0.05 * damp * osc;
      }
    }

    if (splashTimer > 0) {
      splashTimer = Math.max(0, splashTimer - clampedDt);
      const t = 1 - splashTimer / 1.25;
      const damp = Math.exp(-t * 3.8);
      tiltX += Math.sin(t * 22) * 0.085 * damp;
      tiltZ += Math.cos(t * 18) * 0.095 * damp;
      const wobbleScale = Math.sin(t * 16) * 0.055 * damp;
      scaleY -= wobbleScale;
      scaleX += wobbleScale * 0.5;
      scaleZ += wobbleScale * 0.5;
    }

    mugPivot.position.set(shakeX, mugBaseY + hopY, shakeZ);
    mugPivot.scale.set(scaleX, scaleY, scaleZ);
    mugPivot.rotation.set(tiltX, mugFacingAngle, tiltZ);
    coffeeSurface.position.y = coffeeLocalY + coffeeSwellY;

    // Latte-art glow pulse
    glowMat.opacity = latteGlowLevel * 0.36;
    coffeeMat.emissiveIntensity = 0.18 + latteGlowLevel * 0.32;

    // Secondary ripple spawns during splash or click
    if (rippleSpawnCooldown > 0) {
      rippleSpawnCooldown -= clampedDt;
      if (rippleSpawnCooldown <= 0 && (splashTimer > 0.45 || clickTimer > 0.45)) {
        spawnRipple(1.3, 0.35, 4.1);
        rippleSpawnCooldown = splashTimer > 0 ? 0.24 : 0.34;
      }
    }

    // Subtle ambient shimmer ripple every few seconds
    ambientRippleTimer -= clampedDt;
    if (ambientRippleTimer <= 0 && splashTimer <= 0 && clickTimer <= 0) {
      spawnRipple(2.1, 0.45, 3.4);
      ambientRippleTimer = 3.2;
    }

    // Animate pooled ripple rings
    for (let i = 0; i < MAX_RIPPLES; i++) {
      const r = ripples[i];
      if (!r.active) continue;
      r.age += clampedDt;
      if (r.age >= r.duration) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const p = r.age / r.duration;
      const easeOut = 1 - Math.pow(1 - p, 2);
      const s = r.startScale + (r.endScale - r.startScale) * easeOut;
      r.mesh.scale.setScalar(s);
      r.material.opacity = (1 - p) * (1 - p) * 0.68;
    }

    // Animate rising cel-shaded steam wisps
    const speedMult = 1 + steamBoost * 1.1;
    const scaleMult = 1 + steamBoost * 0.48;
    for (let i = 0; i < STEAM_COUNT; i++) {
      const wisp = steamWisps[i];
      wisp.phase += clampedDt * wisp.speed * speedMult;
      if (wisp.phase >= 1) wisp.phase -= 1;

      const t = wisp.phase;
      const swirlAngle = wisp.baseAngle + elapsed * (0.65 + steamBoost * 1.2) + t * 2.4;
      const driftR = wisp.radius * (0.55 + t * 0.85) * (1 + steamBoost * 0.3);
      wisp.mesh.position.set(
        Math.cos(swirlAngle) * driftR,
        t * wisp.maxHeight,
        Math.sin(swirlAngle) * driftR
      );

      // Soft puff in, expand upward, dissolve cleanly
      const envelope = Math.sin(t * Math.PI);
      const puffScale = wisp.baseScale * (0.5 + t * 0.8) * scaleMult * (0.65 + 0.35 * envelope);
      wisp.mesh.scale.set(puffScale * 0.92, puffScale * 1.12, puffScale * 0.92);
      wisp.material.opacity = envelope * Math.min(0.58, 0.33 + steamBoost * 0.14);
    }
  };

  // Run one initial step so steam & ripples are neatly positioned on frame 0
  update(0.016, 0);

  return {
    group,
    triggerClickAnimation,
    triggerBallSplash,
    setHighlight,
    update,
    getCoffeeSurfaceY,
  };
}
