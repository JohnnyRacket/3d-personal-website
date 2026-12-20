import * as THREE from 'three';
import { PROFILE } from '../config/profile';
import type { LaptopTab, LaptopTerminalView, TerminalLineItem, TerminalLineKind } from '../types/game';
import { LAPTOP_POS, getTerrainHeight } from './terrainMath';
import { addFlatRoundedGlowHalo, addInkOutline, createGlowOutlineRig, createToonMaterial, updateGlowOutlineRig } from './toonMaterials';

export type ScreenAction =
  | { type: 'tab'; tab: LaptopTab }
  | { type: 'url'; url: string; label: string }
  | { type: 'close' }
  | { type: 'deploy' }
  | { type: 'terminal-focus' }
  | { type: 'terminal-cmd'; command: string };

interface ScreenHitRegion {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  action: ScreenAction;
}

export interface LaptopHandle {
  group: THREE.Group;
  screenMesh: THREE.Mesh;
  triggerClickAnimation: () => void;
  triggerFocusBounce: () => void;
  triggerGlitch: () => void;
  setScreenTab: (tab: LaptopTab) => void;
  setTerminalView: (view: LaptopTerminalView) => void;
  setWindLabel: (label: string) => void;
  setMobileLayout: (mobile: boolean) => void;
  setScreenHoverUV: (u: number, v: number) => ScreenAction | null;
  clearScreenHover: () => void;
  hitTestScreenUV: (u: number, v: number) => ScreenAction | null;
  getScreenCameraPose: (
    camera: THREE.PerspectiveCamera,
    outPos: THREE.Vector3,
    outTarget: THREE.Vector3
  ) => void;
  setHighlight: (active: boolean) => void;
  update: (dt: number, elapsed: number, isFocused?: boolean, pauseRedraw?: boolean, showHints?: boolean) => void;
}

const SCREEN_W = 1024;
const SCREEN_H = 640;
const CANVAS_SCALE = 1.5; // Crisp 1536x960 physical pixels mapped from 1024x640 logical space
const DEPLOY_DURATION = 2.2;
const GLITCH_DURATION = 1.65;
const TAB_ORDER: LaptopTab[] = ['about', 'projects', 'stack', 'terminal'];

const TAB_LABELS: Record<LaptopTab, string> = {
  about: 'about.md',
  projects: 'projects/',
  stack: 'stack.json',
  terminal: 'zsh',
};

function drawRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function createRoundedPlateShape(width: number, depth: number, radius: number): THREE.Shape {
  const shape = new THREE.Shape();
  const hw = width * 0.5;
  const hd = depth * 0.5;
  const r = Math.min(radius, hw * 0.4, hd * 0.4);
  shape.moveTo(-hw + r, -hd);
  shape.lineTo(hw - r, -hd);
  shape.quadraticCurveTo(hw, -hd, hw, -hd + r);
  shape.lineTo(hw, hd - r);
  shape.quadraticCurveTo(hw, hd, hw - r, hd);
  shape.lineTo(-hw + r, hd);
  shape.quadraticCurveTo(-hw, hd, -hw, hd - r);
  shape.lineTo(-hw, -hd + r);
  shape.quadraticCurveTo(-hw, -hd, -hw + r, -hd);
  return shape;
}

/**
 * Modern M-series MacBook Pro all-black anodized chiclet keyboard texture
 * with transparent rounded corners, legends, Touch ID ring & inverted-T arrows.
 */
function createKeyboardTexture(): THREE.CanvasTexture {
  const W = 1024;
  const H = 448;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, W, H);

  // Subtle machined outer bevel shadow around recessed black well
  ctx.fillStyle = '#090C0F';
  drawRoundRect(ctx, 2, 2, W - 4, H - 4, 22);
  ctx.fill();

  // Deep anodized all-black keyboard well
  ctx.fillStyle = '#11161A';
  drawRoundRect(ctx, 5, 5, W - 10, H - 10, 20);
  ctx.fill();

  const padX = 22;
  const padY = 18;
  const gap = 9;
  const rows: { keys: number[]; height: number; labels?: string[] }[] = [
    {
      keys: [1.45, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1.05],
      height: 44,
      labels: ['esc', 'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12', ''],
    },
    {
      keys: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1.55],
      height: 58,
      labels: ['~', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-', '=', 'delete'],
    },
    {
      keys: [1.55, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1.0],
      height: 58,
      labels: ['tab', 'Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P', '[', ']', '\\'],
    },
    {
      keys: [1.8, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1.8],
      height: 58,
      labels: ['caps', 'A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L', ';', "'", 'return'],
    },
    {
      keys: [2.3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2.3],
      height: 58,
      labels: ['shift', 'Z', 'X', 'C', 'V', 'B', 'N', 'M', ',', '.', '/', 'shift'],
    },
    {
      keys: [1.05, 1.05, 1.05, 1.32, 5.15, 1.32, 1.0, 1.0, 1.0],
      height: 58,
      labels: ['fn', '⌃', '⌥', '⌘', '', '⌘', '◀', '▲▼', '▶'],
    },
  ];

  let curY = padY;
  const innerW = W - padX * 2;

  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    const totalUnits = row.keys.reduce((sum, u) => sum + u, 0);
    const availW = innerW - gap * (row.keys.length - 1);
    const unitW = availW / totalUnits;
    let curX = padX;

    for (let k = 0; k < row.keys.length; k++) {
      const kw = row.keys[k] * unitW;
      const kh = row.height;
      const label = row.labels?.[k] ?? '';
      const isTouchId = r === 0 && k === row.keys.length - 1;
      const isArrowSplit = r === 5 && k === row.keys.length - 2;
      const isArrowHalf = r === 5 && (k === row.keys.length - 3 || k === row.keys.length - 1);

      if (isArrowSplit) {
        // Authentic MacBook Pro stacked half-height Up / Down arrows
        const halfH = (kh - 4) * 0.5;
        for (let half = 0; half < 2; half++) {
          const hy = curY + half * (halfH + 4);
          ctx.fillStyle = '#0B0E11';
          drawRoundRect(ctx, curX, hy + 2, kw, halfH, 6);
          ctx.fill();
          ctx.fillStyle = '#20272C';
          drawRoundRect(ctx, curX, hy, kw, halfH - 1, 6);
          ctx.fill();
          ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
          drawRoundRect(ctx, curX + 4, hy + 2, kw - 8, 3, 2);
          ctx.fill();
          ctx.fillStyle = 'rgba(232, 240, 244, 0.72)';
          ctx.font = '600 10px "Inter", system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(half === 0 ? '▲' : '▼', curX + kw * 0.5, hy + halfH * 0.68);
        }
        ctx.textAlign = 'left';
        curX += kw + gap;
        continue;
      }

      if (isArrowHalf) {
        const halfH = (kh - 4) * 0.5;
        const hy = curY + halfH + 4;
        ctx.fillStyle = '#0B0E11';
        drawRoundRect(ctx, curX, hy + 2, kw, halfH, 6);
        ctx.fill();
        ctx.fillStyle = '#20272C';
        drawRoundRect(ctx, curX, hy, kw, halfH - 1, 6);
        ctx.fill();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
        drawRoundRect(ctx, curX + 4, hy + 2, kw - 8, 3, 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(232, 240, 244, 0.72)';
        ctx.font = '600 10px "Inter", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(label, curX + kw * 0.5, hy + halfH * 0.68);
        ctx.textAlign = 'left';
        curX += kw + gap;
        continue;
      }

      // Soft backlit halo peeking around keycap base
      ctx.fillStyle = 'rgba(195, 232, 238, 0.08)';
      drawRoundRect(ctx, curX - 1, curY - 1, kw + 2, kh + 2, 9);
      ctx.fill();

      // Keycap bevel shadow
      ctx.fillStyle = '#090C0F';
      drawRoundRect(ctx, curX, curY + 3, kw, kh - 1, 8);
      ctx.fill();

      // Matte anodized black keycap face
      ctx.fillStyle = '#20272C';
      drawRoundRect(ctx, curX, curY, kw, kh - 2, 8);
      ctx.fill();

      // Subtle upper edge sheen
      ctx.fillStyle = 'rgba(255, 255, 255, 0.09)';
      drawRoundRect(ctx, curX + 4, curY + 2, kw - 8, 4, 2);
      ctx.fill();

      if (isTouchId) {
        // Signature circular Touch ID sapphire ring
        ctx.fillStyle = '#14191D';
        ctx.beginPath();
        ctx.arc(curX + kw * 0.5, curY + kh * 0.48, 13, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(165, 184, 198, 0.55)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(curX + kw * 0.5, curY + kh * 0.48, 13, 0, Math.PI * 2);
        ctx.stroke();
      } else if (label) {
        const isSmallWord = label.length > 2;
        ctx.fillStyle = 'rgba(232, 240, 244, 0.72)';
        ctx.font = isSmallWord
          ? '600 11px "Inter", system-ui, sans-serif'
          : r === 0
            ? '600 11px "Inter", system-ui, sans-serif'
            : '600 15px "Inter", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(label, curX + kw * 0.5, curY + kh * (r === 0 ? 0.60 : 0.58));
        ctx.textAlign = 'left';
      }

      curX += kw + gap;
    }
    curY += row.height + gap;
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Sleek frosted-glass Apple Force Touch trackpad texture with chamfer rim & sheen.
 */
function createTrackpadTexture(): THREE.CanvasTexture {
  const W = 512;
  const H = 320;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, W, H);

  // Subtle recessed dark hairline outer border
  ctx.fillStyle = '#8A97A2';
  drawRoundRect(ctx, 2, 2, W - 4, H - 4, 24);
  ctx.fill();

  // Frosted Space-Silver glass gradient
  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, '#CBD4DC');
  grad.addColorStop(0.55, '#C1CBD4');
  grad.addColorStop(1, '#B6C1CB');
  ctx.fillStyle = grad;
  drawRoundRect(ctx, 6, 6, W - 12, H - 12, 20);
  ctx.fill();

  // Soft diagonal specular glass sheen across upper-left corner
  ctx.save();
  drawRoundRect(ctx, 6, 6, W - 12, H - 12, 20);
  ctx.clip();
  const sheen = ctx.createLinearGradient(0, 0, W * 0.72, H * 0.85);
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.34)');
  sheen.addColorStop(0.32, 'rgba(255, 255, 255, 0.08)');
  sheen.addColorStop(0.34, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  // Subtle lower inner catch-light line
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
  ctx.lineWidth = 2;
  drawRoundRect(ctx, 8, 8, W - 16, H - 16, 18);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Flanking MacBook Pro micro-perforated speaker grille texture.
 */
function createSpeakerGrilleTexture(): THREE.CanvasTexture {
  const W = 128;
  const H = 512;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, W, H);

  const cols = 7;
  const rows = 34;
  const padX = 20;
  const padY = 24;
  const stepX = (W - padX * 2) / (cols - 1);
  const stepY = (H - padY * 2) / (rows - 1);

  for (let r = 0; r < rows; r++) {
    const v = r / (rows - 1);
    const edgeFadeY = Math.sin(v * Math.PI);
    for (let c = 0; c < cols; c++) {
      const u = c / (cols - 1);
      const edgeFadeX = Math.sin(u * Math.PI);
      const alpha = 0.16 + 0.58 * Math.min(1, edgeFadeY * 2.2) * (0.45 + 0.55 * edgeFadeX);
      const cx = padX + c * stepX + (r % 2 === 0 ? 0 : stepX * 0.16 - 1.2);
      const cy = padY + r * stepY;
      ctx.fillStyle = `rgba(38, 46, 54, ${alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(cx, cy, 2.7, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function drawMiniWaveChart(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  elapsed: number,
  label: string
): void {
  ctx.fillStyle = '#142024';
  drawRoundRect(ctx, x, y, w, h, 14);
  ctx.fill();
  ctx.strokeStyle = 'rgba(104, 219, 208, 0.22)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Subtle horizontal guide lines
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.lineWidth = 1.5;
  for (let i = 1; i <= 3; i++) {
    const gy = y + (h * i) / 4;
    ctx.beginPath();
    ctx.moveTo(x + 14, gy);
    ctx.lineTo(x + w - 14, gy);
    ctx.stroke();
  }

  // Animated commit/tide sine wave
  const innerX = x + 16;
  const innerW = w - 32;
  const midY = y + h * 0.56;
  const amp = h * 0.22;

  ctx.beginPath();
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    const px = innerX + t * innerW;
    const wave =
      Math.sin(t * 7.2 + elapsed * 2.1) * amp * 0.72 +
      Math.cos(t * 13.0 - elapsed * 1.4) * amp * 0.28;
    const py = midY + wave;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.strokeStyle = '#47D8CA';
  ctx.lineWidth = 4;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Filled glow under curve
  ctx.lineTo(innerX + innerW, y + h - 10);
  ctx.lineTo(innerX, y + h - 10);
  ctx.closePath();
  ctx.fillStyle = 'rgba(71, 216, 202, 0.14)';
  ctx.fill();

  ctx.fillStyle = '#9FECE4';
  ctx.font = '700 15px "JetBrains Mono", "Fira Code", monospace';
  ctx.fillText(label, x + 16, y + 24);
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let line = '';
  for (let i = 0; i < words.length; i++) {
    const test = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = words[i];
      if (lines.length >= maxLines - 1) break;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function tagLaptop(obj: THREE.Object3D): void {
  obj.userData.interactable = 'laptop';
  obj.traverse((child) => {
    child.userData.interactable = 'laptop';
  });
}

export function createLaptop(): LaptopHandle {
  const groundY = getTerrainHeight(LAPTOP_POS.x, LAPTOP_POS.z);
  const group = new THREE.Group();
  group.name = 'laptop_landmark';
  group.position.set(LAPTOP_POS.x, groundY, LAPTOP_POS.z);
  group.rotation.y = LAPTOP_POS.rotationY;

  const laptopW = LAPTOP_POS.width;
  const laptopD = LAPTOP_POS.depth;
  const deskTopY = 1.65;
  const baseHeight = 0.22;

  // Shared 4-layer concentric feathered BackSide glow rig for pulsing 3D clickable outline (Free Look only)
  const glowRig = createGlowOutlineRig(0x3cf5e4);

  // ---------------------------------------------------------------------------
  // 1. Natural Wood-Slab Overlook Desk / Stump Pedestal (stepped non-coplanar!)
  // ---------------------------------------------------------------------------
  const deskGroup = new THREE.Group();
  deskGroup.name = 'laptop_wood_desk';

  const barkMat = createToonMaterial('#6B442A', { steps: 3 });
  const cedarTopMat = createToonMaterial('#C68B53', { steps: 4 });
  const stumpDarkMat = createToonMaterial('#7D5133', { steps: 3 });

  // Beveled cedar tabletop slab (spans cleanly from deskTopY - 0.36 to deskTopY)
  const slabShape = createRoundedPlateShape(12.4, 8.2, 1.1);
  const slabGeo = new THREE.ExtrudeGeometry(slabShape, {
    depth: 0.24,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.08,
    bevelSegments: 2,
  });
  slabGeo.rotateX(-Math.PI / 2);
  const slabMesh = new THREE.Mesh(slabGeo, cedarTopMat);
  slabMesh.position.y = deskTopY - 0.30;
  slabMesh.castShadow = true;
  slabMesh.receiveShadow = true;
  addInkOutline(slabMesh, 1.018, 0x2d241c);
  deskGroup.add(slabMesh);

  // Stepped underside dark-bark apron strictly below the wider cedar top (zero Z-fighting!)
  const rimShape = createRoundedPlateShape(12.0, 7.8, 1.0);
  const rimGeo = new THREE.ExtrudeGeometry(rimShape, {
    depth: 0.22,
    bevelEnabled: false,
  });
  rimGeo.rotateX(-Math.PI / 2);
  const rimMesh = new THREE.Mesh(rimGeo, barkMat);
  rimMesh.position.y = deskTopY - 0.56;
  rimMesh.receiveShadow = true;
  deskGroup.add(rimMesh);

  // Sturdy thick stump legs sunk into the deck (-0.25m bottom so zero hover on any slope)
  const legHeight = deskTopY - 0.54 + 0.25;
  const legGeo = new THREE.CylinderGeometry(0.62, 0.76, legHeight, 12);
  const legPositions: [number, number][] = [
    [-4.6, -2.2],
    [4.6, -2.2],
    [-4.6, 2.2],
    [4.6, 2.2],
  ];
  for (let i = 0; i < legPositions.length; i++) {
    const [lx, lz] = legPositions[i];
    const leg = new THREE.Mesh(legGeo, stumpDarkMat);
    leg.position.set(lx, legHeight * 0.5 - 0.25, lz);
    leg.castShadow = true;
    leg.receiveShadow = true;
    addInkOutline(leg, 1.035, 0x2d241c);
    deskGroup.add(leg);
  }

  // Horizontal stretcher beam tying the stump legs together cleanly
  const crossBeam = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.36, 0.48), barkMat);
  crossBeam.position.set(0, 0.58, -0.35);
  crossBeam.castShadow = true;
  deskGroup.add(crossBeam);

  group.add(deskGroup);

  // ---------------------------------------------------------------------------
  // 3. MacBook Pro Space-Silver Unibody Base
  // ---------------------------------------------------------------------------
  const laptopRoot = new THREE.Group();
  laptopRoot.name = 'laptop_body_root';
  laptopRoot.position.set(0, deskTopY + 0.035, -0.02);
  group.add(laptopRoot);

  const aluminumMat = createToonMaterial('#DCE2E8', { steps: 4 });
  const bezelMat = createToonMaterial('#11161A', { steps: 3 });

  const baseShape = createRoundedPlateShape(laptopW, laptopD, 0.42);
  const baseGeo = new THREE.ExtrudeGeometry(baseShape, {
    depth: baseHeight - 0.04,
    bevelEnabled: true,
    bevelThickness: 0.025,
    bevelSize: 0.025,
    bevelSegments: 2,
  });
  baseGeo.rotateX(-Math.PI / 2);
  const baseMesh = new THREE.Mesh(baseGeo, aluminumMat);
  baseMesh.name = 'laptop_base';
  baseMesh.position.y = 0.02;
  baseMesh.castShadow = true;
  baseMesh.receiveShadow = true;
  addInkOutline(baseMesh, 1.015, 0x243036);
  laptopRoot.add(baseMesh);
  addFlatRoundedGlowHalo(
    laptopRoot,
    laptopW,
    laptopD,
    0.42,
    0.84,
    -0.02,
    glowRig,
    'laptop'
  );

  // Four low-profile circular rubber feet grounding the unibody on the cedar desk
  const footGeo = new THREE.CylinderGeometry(0.32, 0.30, 0.045, 16);
  const footMat = createToonMaterial('#1B2024', { steps: 3 });
  for (const fx of [-4.75, 4.75]) {
    for (const fz of [-2.95, 2.95]) {
      const foot = new THREE.Mesh(footGeo, footMat);
      foot.position.set(fx, 0.015, fz);
      laptopRoot.add(foot);
    }
  }

  // All-black anodized Magic Keyboard well (z ∈ [-2.78 .. +0.66], zero overlap with trackpad!)
  const kbTex = createKeyboardTexture();
  const kbGeo = new THREE.PlaneGeometry(8.64, 3.44);
  const kbMat = createToonMaterial(0xffffff, {
    steps: 4,
    map: kbTex,
    transparent: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const kbMesh = new THREE.Mesh(kbGeo, kbMat);
  kbMesh.name = 'laptop_keyboard';
  kbMesh.rotation.x = -Math.PI / 2;
  kbMesh.position.set(0, 0.232, -1.06);
  kbMesh.receiveShadow = true;
  laptopRoot.add(kbMesh);

  // Flanking micro-perforated MacBook Pro speaker grilles
  const speakerTex = createSpeakerGrilleTexture();
  const speakerGeo = new THREE.PlaneGeometry(0.74, 3.36);
  const speakerMat = createToonMaterial(0xffffff, {
    steps: 4,
    map: speakerTex,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  for (const side of [-1, 1]) {
    const grille = new THREE.Mesh(speakerGeo, speakerMat);
    grille.position.set(side * 4.92, 0.231, -1.06);
    grille.rotation.x = -Math.PI / 2;
    grille.receiveShadow = true;
    laptopRoot.add(grille);
  }

  // Wide frosted-glass Force Touch trackpad (z ∈ [+0.90 .. +3.42], 0.24 gap below keyboard)
  const tpTex = createTrackpadTexture();
  const tpGeo = new THREE.PlaneGeometry(4.64, 2.52);
  const tpMat = createToonMaterial(0xffffff, {
    steps: 4,
    map: tpTex,
    transparent: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const tpMesh = new THREE.Mesh(tpGeo, tpMat);
  tpMesh.name = 'laptop_trackpad';
  tpMesh.rotation.x = -Math.PI / 2;
  tpMesh.position.set(0, 0.232, 2.16);
  tpMesh.receiveShadow = true;
  laptopRoot.add(tpMesh);

  // Sleek rounded front thumb-scoop notch centered on front lip
  const scoopShape = createRoundedPlateShape(1.65, 0.08, 0.035);
  const scoopGeo = new THREE.ExtrudeGeometry(scoopShape, {
    depth: 0.045,
    bevelEnabled: false,
  });
  scoopGeo.rotateX(Math.PI / 2);
  const scoopMesh = new THREE.Mesh(scoopGeo, bezelMat);
  scoopMesh.position.set(0, 0.215, laptopD * 0.5 + 0.008);
  laptopRoot.add(scoopMesh);

  // Authentic MacBook Pro side I/O ports
  const portSlotGeo = new THREE.BoxGeometry(0.045, 0.042, 0.19);
  // Left side: MagSafe 3 + 2x USB-C Thunderbolt + 3.5mm headphone jack
  const magsafe = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.048, 0.30), bezelMat);
  magsafe.position.set(-laptopW * 0.5 - 0.012, 0.125, -2.35);
  laptopRoot.add(magsafe);
  for (const pz of [-1.70, -1.15]) {
    const usbc = new THREE.Mesh(portSlotGeo, bezelMat);
    usbc.position.set(-laptopW * 0.5 - 0.012, 0.125, pz);
    laptopRoot.add(usbc);
  }
  const jack = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.045, 12), bezelMat);
  jack.rotation.z = Math.PI / 2;
  jack.position.set(-laptopW * 0.5 - 0.012, 0.125, -0.62);
  laptopRoot.add(jack);

  // Right side: HDMI + USB-C Thunderbolt + SDXC card reader
  const hdmi = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.056, 0.34), bezelMat);
  hdmi.position.set(laptopW * 0.5 + 0.012, 0.125, -2.25);
  laptopRoot.add(hdmi);
  const rightUsbc = new THREE.Mesh(portSlotGeo, bezelMat);
  rightUsbc.position.set(laptopW * 0.5 + 0.012, 0.125, -1.58);
  laptopRoot.add(rightUsbc);
  const sdxc = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.032, 0.44), bezelMat);
  sdxc.position.set(laptopW * 0.5 + 0.012, 0.125, -0.92);
  laptopRoot.add(sdxc);

  // ---------------------------------------------------------------------------
  // 4. Hinged Slim Display Lid (angled back ~106° for ultra-clear sightline!)
  // ---------------------------------------------------------------------------
  const lidHeight = laptopD * 0.96;
  const lidThickness = 0.095;
  const baseTiltX = -0.28; // negative X tilts top backward (-Z) so screen faces +Z & slightly up!

  const hingeGroup = new THREE.Group();
  hingeGroup.name = 'laptop_lid_hinge';
  hingeGroup.position.set(0, baseHeight + 0.02, -laptopD * 0.5 + 0.09);
  hingeGroup.rotation.x = baseTiltX;
  laptopRoot.add(hingeGroup);

  // Matte black clutch hinge barrel & rear vent strip
  const hingeBarrel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09, 0.09, laptopW * 0.74, 16),
    bezelMat
  );
  hingeBarrel.rotation.z = Math.PI / 2;
  hingeGroup.add(hingeBarrel);

  const rearVent = new THREE.Mesh(
    new THREE.BoxGeometry(laptopW * 0.68, 0.08, 0.16),
    createToonMaterial('#0C1013', { steps: 3 })
  );
  rearVent.position.set(0, -0.02, -0.10);
  hingeGroup.add(rearVent);

  // Outer aluminum lid shell
  const lidShape = createRoundedPlateShape(laptopW, lidHeight, 0.42);
  const lidGeo = new THREE.ExtrudeGeometry(lidShape, {
    depth: lidThickness - 0.02,
    bevelEnabled: true,
    bevelThickness: 0.018,
    bevelSize: 0.018,
    bevelSegments: 2,
  });
  const lidMesh = new THREE.Mesh(lidGeo, aluminumMat);
  lidMesh.name = 'laptop_lid';
  lidMesh.position.set(0, lidHeight * 0.5 + 0.02, -lidThickness + 0.04);
  lidMesh.castShadow = true;
  lidMesh.receiveShadow = true;
  addInkOutline(lidMesh, 1.015, 0x243036);
  hingeGroup.add(lidMesh);
  const lidHalo = addFlatRoundedGlowHalo(
    hingeGroup,
    laptopW,
    lidHeight,
    0.42,
    1.05,
    0,
    glowRig,
    'laptop'
  );
  lidHalo.rotation.x = Math.PI / 2;
  lidHalo.position.set(0, lidHeight * 0.5 + 0.02, -0.02);

  // Piano-black display bezel on front face (+Z)
  const bezelShape = createRoundedPlateShape(laptopW - 0.14, lidHeight - 0.12, 0.32);
  const bezelGeo = new THREE.ShapeGeometry(bezelShape);
  const bezelFaceMat = createToonMaterial('#11161A', {
    steps: 3,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  const bezelFace = new THREE.Mesh(bezelGeo, bezelFaceMat);
  bezelFace.position.set(0, lidHeight * 0.5 + 0.02, 0.056);
  hingeGroup.add(bezelFace);

  // Slim MacBook Pro camera notch centered at top bezel (clears window tab bar cleanly)
  const notchTab = new THREE.Mesh(
    new THREE.ShapeGeometry(createRoundedPlateShape(1.28, 0.19, 0.05)),
    bezelMat
  );
  notchTab.position.set(0, lidHeight - 0.155, 0.086);
  hingeGroup.add(notchTab);

  const camLens = new THREE.Mesh(
    new THREE.CircleGeometry(0.036, 12),
    new THREE.MeshBasicMaterial({
      color: 0x090d10,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    })
  );
  camLens.position.set(-0.08, lidHeight - 0.16, 0.088);
  hingeGroup.add(camLens);

  const camDot = new THREE.Mesh(
    new THREE.CircleGeometry(0.02, 12),
    new THREE.MeshBasicMaterial({
      color: 0x3ef0a0,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    })
  );
  camDot.position.set(0.11, lidHeight - 0.16, 0.088);
  hingeGroup.add(camDot);

  // Matte black emblem logo on back of aluminum lid (-Z)
  const logoTex = new THREE.TextureLoader().load('/lid-logo.png');
  logoTex.colorSpace = THREE.SRGBColorSpace;
  logoTex.anisotropy = 4;
  const logoH = 2.15;
  const logoW = logoH * (480 / 316);
  const emblemMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(logoW, logoH),
    new THREE.MeshBasicMaterial({
      map: logoTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  emblemMesh.name = 'laptop_lid_logo';
  emblemMesh.rotation.y = Math.PI;
  emblemMesh.position.set(0, lidHeight * 0.54, -lidThickness - 0.014);
  hingeGroup.add(emblemMesh);

  // ---------------------------------------------------------------------------
  // 5. Live Dynamic CanvasTexture Screen (768x480 logical 1024x640, no mipmap stalls)
  // ---------------------------------------------------------------------------
  const screenCanvas = document.createElement('canvas');
  screenCanvas.width = Math.round(SCREEN_W * CANVAS_SCALE);
  screenCanvas.height = Math.round(SCREEN_H * CANVAS_SCALE);
  const ctx = screenCanvas.getContext('2d')!;
  ctx.scale(CANVAS_SCALE, CANVAS_SCALE);

  const screenTex = new THREE.CanvasTexture(screenCanvas);
  screenTex.colorSpace = THREE.SRGBColorSpace;
  screenTex.generateMipmaps = false;
  screenTex.minFilter = THREE.LinearFilter;
  screenTex.magFilter = THREE.LinearFilter;
  screenTex.anisotropy = 4;

  const screenMat = new THREE.MeshBasicMaterial({
    map: screenTex,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const screenMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(laptopW - 0.34, lidHeight - 0.38),
    screenMat
  );
  screenMesh.name = 'laptop_screen';
  screenMesh.position.set(0, lidHeight * 0.5 - 0.015, 0.082);
  hingeGroup.add(screenMesh);

  // Subtle screen glow halo rim behind glass so screen pops vibrantly in sunlit scene
  const glowRimMat = new THREE.MeshBasicMaterial({
    color: 0x2ec9bc,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const glowRim = new THREE.Mesh(
    new THREE.PlaneGeometry(laptopW - 0.28, lidHeight - 0.32),
    glowRimMat
  );
  glowRim.position.set(0, lidHeight * 0.5 - 0.015, 0.068);
  hingeGroup.add(glowRim);

  // ---------------------------------------------------------------------------
  // 6. Invisible generous hitbox for smooth desktop & mobile clicking
  // ---------------------------------------------------------------------------
  const hitboxGeo = new THREE.BoxGeometry(13.6, 12.6, 9.6);
  const hitboxMat = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0,
    depthWrite: false,
    colorWrite: false,
  });
  const hitbox = new THREE.Mesh(hitboxGeo, hitboxMat);
  hitbox.name = 'laptop_hitbox';
  hitbox.position.set(0, deskTopY + 3.2, -0.1);
  group.add(hitbox);

  tagLaptop(group);

  // ---------------------------------------------------------------------------
  // Dynamic Screen Renderer
  // ---------------------------------------------------------------------------
  let currentTab: LaptopTab = 'about';
  let deployTimer = 0;
  let glitchTimer = 0; // > 0 means glitch animation is active
  let lastDrawTime = -10;
  let dirty = true;
  let windLabel = 'CALM';
  let mobileLayout = false;

  const defaultTerminalLines: TerminalLineItem[] = PROFILE.terminalGreeting.map((text) => ({
    kind: (text.startsWith('$') ? 'cmd' : text.startsWith('✓') ? 'ok' : 'out') as TerminalLineKind,
    text,
  }));
  defaultTerminalLines.push({
    kind: 'muted',
    text: 'Type "help" or "ls" — try "cd projects", "cat about.md", or "neofetch".',
  });
  let terminalView: LaptopTerminalView = {
    lines: defaultTerminalLines,
    input: '',
    focused: false,
    cwd: '~',
    scrollOffset: 0,
  };

  // Lid spring-physics state
  let lidSpringAngle = 0;
  let lidSpringVel = 0;

  // Highlight & interactive screen UV hit-testing state
  let highlightTarget = 0;
  let highlightCurrent = 0;
  const hitRegions: ScreenHitRegion[] = [];
  let hoveredRegionId: string | null = null;

  const isHovered = (id: string): boolean => hoveredRegionId === id;

  const registerRegion = (
    id: string,
    x: number,
    y: number,
    w: number,
    h: number,
    action: ScreenAction
  ): void => {
    hitRegions.push({ id, x, y, w, h, action });
  };

  const findRegionAtUV = (u: number, v: number): ScreenHitRegion | null => {
    const px = u * SCREEN_W;
    const py = (1 - v) * SCREEN_H;
    for (let i = hitRegions.length - 1; i >= 0; i--) {
      const r = hitRegions[i];
      if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h) {
        return r;
      }
    }
    return null;
  };

  const drawWindowChrome = (tab: LaptopTab, elapsed: number): void => {
    // Rich coastal-slate desktop backdrop
    const bgGrad = ctx.createLinearGradient(0, 0, SCREEN_W, SCREEN_H);
    bgGrad.addColorStop(0, '#102428');
    bgGrad.addColorStop(0.55, '#163137');
    bgGrad.addColorStop(1, '#1A2B36');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);

    // Subtle sunlit coastal horizon glow accents
    ctx.fillStyle = 'rgba(72, 219, 206, 0.09)';
    ctx.beginPath();
    ctx.arc(880, 110, 260, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(246, 192, 84, 0.08)';
    ctx.beginPath();
    ctx.arc(160, 560, 220, 0, Math.PI * 2);
    ctx.fill();

    // Inner macOS-inspired window frame
    ctx.fillStyle = '#0F1B1E';
    if (mobileLayout) {
      drawRoundRect(ctx, 10, 10, SCREEN_W - 20, SCREEN_H - 20, 16);
      ctx.fill();
      ctx.strokeStyle = 'rgba(130, 230, 220, 0.28)';
      ctx.lineWidth = 2.5;
      ctx.stroke();

      // Mobile Top bar (64px tall, skips URL address bar for +44px content height)
      ctx.fillStyle = '#1B2D32';
      drawRoundRect(ctx, 10, 10, SCREEN_W - 20, 64, 16);
      ctx.fill();
      ctx.fillRect(10, 56, SCREEN_W - 20, 18);

      // Compact traffic dots (red dot is clickable Close!)
      const dotColors = ['#FF6E62', '#F8C146', '#46D98B'];
      const closeHover = isHovered('win-close');
      for (let i = 0; i < 3; i++) {
        ctx.fillStyle = i === 0 && closeHover ? '#FF4B3D' : dotColors[i];
        ctx.beginPath();
        ctx.arc(34 + i * 20, 42, i === 0 && closeHover ? 8.5 : 7, 0, Math.PI * 2);
        ctx.fill();
      }
      if (closeHover) {
        ctx.strokeStyle = '#4A0F0A';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(30.5, 38.5);
        ctx.lineTo(37.5, 45.5);
        ctx.moveTo(37.5, 38.5);
        ctx.lineTo(30.5, 45.5);
        ctx.stroke();
      }
      registerRegion('win-close', 14, 16, 40, 52, { type: 'close' });

      // Larger mobile tab pills
      let tx = 96;
      for (let i = 0; i < TAB_ORDER.length; i++) {
        const t = TAB_ORDER[i];
        const active = t === tab;
        const tabId = `tab-${t}`;
        const hov = isHovered(tabId);
        ctx.font = '700 22px "JetBrains Mono", "Fira Code", monospace';
        const label = TAB_LABELS[t];
        const tw = ctx.measureText(label).width + 26;
        if (active) {
          ctx.fillStyle = hov ? '#34B0A8' : '#2B9C95';
          drawRoundRect(ctx, tx, 20, tw, 44, 12);
          ctx.fill();
          ctx.fillStyle = '#F7FFFE';
        } else {
          ctx.fillStyle = hov ? 'rgba(95, 224, 211, 0.22)' : 'rgba(255, 255, 255, 0.08)';
          drawRoundRect(ctx, tx, 20, tw, 44, 12);
          ctx.fill();
          if (hov) {
            ctx.strokeStyle = 'rgba(95, 224, 211, 0.55)';
            ctx.lineWidth = 1.5;
            ctx.stroke();
          }
          ctx.fillStyle = hov ? '#EFFFFD' : 'rgba(218, 238, 236, 0.78)';
        }
        ctx.fillText(label, tx + 13, 50);
        registerRegion(tabId, tx, 18, tw, 48, { type: 'tab', tab: t });
        tx += tw + 8;
      }

      // Clickable Deploy button on non-terminal tabs (right next to Close)
      if (tab !== 'terminal') {
        const depX = 724;
        const depY = 20;
        const depW = 138;
        const depH = 44;
        const depHover = isHovered('btn-deploy');
        ctx.fillStyle = depHover ? 'rgba(246, 192, 84, 0.34)' : 'rgba(246, 192, 84, 0.20)';
        drawRoundRect(ctx, depX, depY, depW, depH, 12);
        ctx.fill();
        ctx.strokeStyle = depHover ? '#FFE08A' : 'rgba(246, 192, 84, 0.58)';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = '#FFE8A3';
        ctx.textAlign = 'center';
        ctx.font = '700 19px "JetBrains Mono", monospace';
        ctx.fillText('↻ Deploy', depX + depW * 0.5, depY + 29);
        ctx.textAlign = 'left';
        registerRegion('btn-deploy', depX, depY, depW, depH, { type: 'deploy' });
      }

      // Larger mobile Close button
      const cbX = 872;
      const cbY = 20;
      const cbW = 126;
      const cbH = 44;
      const cbHov = isHovered('win-close-btn');
      ctx.fillStyle = cbHov ? 'rgba(255, 110, 98, 0.30)' : 'rgba(255, 255, 255, 0.10)';
      drawRoundRect(ctx, cbX, cbY, cbW, cbH, 12);
      ctx.fill();
      ctx.strokeStyle = cbHov ? '#FF6E62' : 'rgba(218, 238, 236, 0.30)';
      ctx.lineWidth = cbHov ? 2.2 : 1.8;
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.fillStyle = cbHov ? '#FFE5E2' : 'rgba(238, 248, 246, 0.92)';
      ctx.font = '800 20px "Inter", "Segoe UI", system-ui, sans-serif';
      ctx.fillText('✕ Close', cbX + cbW * 0.5, cbY + 29);
      ctx.textAlign = 'left';
      registerRegion('win-close-btn', cbX, cbY, cbW, cbH, { type: 'close' });
      return;
    }

    drawRoundRect(ctx, 22, 18, SCREEN_W - 44, SCREEN_H - 36, 18);
    ctx.fill();
    ctx.strokeStyle = 'rgba(130, 230, 220, 0.25)';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Top bar
    ctx.fillStyle = '#1B2D32';
    drawRoundRect(ctx, 22, 18, SCREEN_W - 44, 54, 18);
    ctx.fill();
    ctx.fillRect(22, 54, SCREEN_W - 44, 18);

    // Window traffic dots (red dot is clickable Close!)
    const dotColors = ['#FF6E62', '#F8C146', '#46D98B'];
    const closeHover = isHovered('win-close');
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i === 0 && closeHover ? '#FF4B3D' : dotColors[i];
      ctx.beginPath();
      ctx.arc(54 + i * 24, 45, i === 0 && closeHover ? 9 : 7.5, 0, Math.PI * 2);
      ctx.fill();
    }
    if (closeHover) {
      ctx.strokeStyle = '#4A0F0A';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(50.5, 41.5);
      ctx.lineTo(57.5, 48.5);
      ctx.moveTo(57.5, 41.5);
      ctx.lineTo(50.5, 48.5);
      ctx.stroke();
    }
    registerRegion('win-close', 34, 26, 36, 36, { type: 'close' });

    // Clickable tab pills inside window header
    let tx = 148;
    for (let i = 0; i < TAB_ORDER.length; i++) {
      const t = TAB_ORDER[i];
      const active = t === tab;
      const tabId = `tab-${t}`;
      const hov = isHovered(tabId);
      ctx.font = '700 17px "JetBrains Mono", "Fira Code", monospace';
      const label = TAB_LABELS[t];
      const tw = ctx.measureText(label).width + 32;
      if (active) {
        ctx.fillStyle = hov ? '#34B0A8' : '#2B9C95';
        drawRoundRect(ctx, tx, 28, tw, 34, 10);
        ctx.fill();
        ctx.fillStyle = '#F7FFFE';
      } else {
        ctx.fillStyle = hov ? 'rgba(95, 224, 211, 0.22)' : 'rgba(255, 255, 255, 0.06)';
        drawRoundRect(ctx, tx, 28, tw, 34, 10);
        ctx.fill();
        if (hov) {
          ctx.strokeStyle = 'rgba(95, 224, 211, 0.55)';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
        ctx.fillStyle = hov ? '#EFFFFD' : 'rgba(218, 238, 236, 0.66)';
      }
      ctx.fillText(label, tx + 16, 51);
      registerRegion(tabId, tx, 26, tw, 38, { type: 'tab', tab: t });
      tx += tw + 10;
    }

    // Live right-side status badge (shifted left to sit next to clickable Close button)
    ctx.textAlign = 'right';
    ctx.fillStyle = '#8FECE2';
    ctx.font = '600 15px "JetBrains Mono", "Fira Code", monospace';
    const pulseDot = Math.sin(elapsed * 4) > 0 ? '●' : '○';
    ctx.fillText(`${pulseDot} coastal-os`, SCREEN_W - 144, 50);
    ctx.textAlign = 'left';

    // Crisp clickable Close button in top-right of 3D window chrome
    const cbX = 896;
    const cbY = 29;
    const cbW = 82;
    const cbH = 32;
    const cbHov = isHovered('win-close-btn');
    ctx.fillStyle = cbHov ? 'rgba(255, 110, 98, 0.30)' : 'rgba(255, 255, 255, 0.08)';
    drawRoundRect(ctx, cbX, cbY, cbW, cbH, 10);
    ctx.fill();
    ctx.strokeStyle = cbHov ? '#FF6E62' : 'rgba(218, 238, 236, 0.24)';
    ctx.lineWidth = cbHov ? 2 : 1.5;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = cbHov ? '#FFE5E2' : 'rgba(232, 244, 242, 0.85)';
    ctx.font = '700 14px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.fillText('✕ Close', cbX + cbW * 0.5, cbY + 21);
    ctx.textAlign = 'left';
    registerRegion('win-close-btn', cbX, cbY, cbW, cbH, { type: 'close' });

    // Safari/Arc-style URL address bar on browser tabs
    if (tab !== 'terminal') {
      ctx.fillStyle = '#132226';
      ctx.fillRect(24, 72, SCREEN_W - 48, 44);
      ctx.strokeStyle = 'rgba(130, 230, 220, 0.12)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(24, 116);
      ctx.lineTo(SCREEN_W - 24, 116);
      ctx.stroke();

      // URL pill
      const urlX = 48;
      const urlY = 79;
      const urlW = SCREEN_W - 240;
      const urlH = 30;
      ctx.fillStyle = '#0C1719';
      drawRoundRect(ctx, urlX, urlY, urlW, urlH, 15);
      ctx.fill();
      ctx.strokeStyle = 'rgba(95, 224, 211, 0.22)';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Crisp mini padlock icon
      ctx.strokeStyle = '#5CF0A6';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(urlX + 20, urlY + 13, 3.8, Math.PI, 0);
      ctx.stroke();
      ctx.fillStyle = '#5CF0A6';
      drawRoundRect(ctx, urlX + 15, urlY + 13, 10, 8, 2);
      ctx.fill();

      ctx.font = '600 14px "JetBrains Mono", monospace';
      ctx.fillStyle = 'rgba(200, 224, 222, 0.55)';
      ctx.fillText('https://', urlX + 34, urlY + 20);
      ctx.fillStyle = '#EAF6EE';
      ctx.fillText('johnnyracket.dev', urlX + 102, urlY + 20);
      ctx.fillStyle = '#5FE0D3';
      ctx.fillText(`/${tab}`, urlX + 240, urlY + 20);

      // Clickable Deploy button on right of address bar
      const depX = SCREEN_W - 178;
      const depY = 79;
      const depW = 130;
      const depH = 30;
      const depHover = isHovered('btn-deploy');
      ctx.fillStyle = depHover ? 'rgba(246, 192, 84, 0.34)' : 'rgba(246, 192, 84, 0.18)';
      drawRoundRect(ctx, depX, depY, depW, depH, 15);
      ctx.fill();
      ctx.strokeStyle = depHover ? '#FFE08A' : 'rgba(246, 192, 84, 0.55)';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.fillStyle = '#FFE8A3';
      ctx.textAlign = 'center';
      ctx.font = '700 14px "JetBrains Mono", monospace';
      ctx.fillText('↻ Deploy', depX + depW * 0.5, depY + 20);
      ctx.textAlign = 'left';
      registerRegion('btn-deploy', depX, depY, depW, depH, { type: 'deploy' });
    }
  };

  const drawAboutTab = (_elapsed: number): void => {
    if (mobileLayout) {
      // Hero identity card (x=22..610, y=86..312)
      ctx.fillStyle = '#17292D';
      drawRoundRect(ctx, 22, 86, 588, 226, 16);
      ctx.fill();
      ctx.strokeStyle = 'rgba(71, 216, 202, 0.28)';
      ctx.lineWidth = 2.2;
      ctx.stroke();

      ctx.fillStyle = '#F6C054';
      drawRoundRect(ctx, 42, 108, 9, 86, 4.5);
      ctx.fill();

      ctx.fillStyle = '#FCF6E8';
      ctx.font = '900 50px "Inter", "Segoe UI", system-ui, sans-serif';
      ctx.fillText(PROFILE.name, 68, 152);

      ctx.fillStyle = '#5FE0D3';
      ctx.font = '700 23px "Inter", "Segoe UI", system-ui, sans-serif';
      ctx.fillText(`${PROFILE.role}  ·  ${PROFILE.location}`, 68, 190);

      ctx.fillStyle = '#D8E8E6';
      ctx.font = '600 22px "Inter", "Segoe UI", system-ui, sans-serif';
      const taglineLines = wrapTextLines(ctx, PROFILE.tagline, 540, 3);
      taglineLines.forEach((ln, idx) => {
        ctx.fillText(ln, 44, 232 + idx * 29);
      });

      // Quick-facts card (x=626..1002, y=86..312)
      ctx.fillStyle = '#17292D';
      drawRoundRect(ctx, 626, 86, 376, 226, 16);
      ctx.fill();
      ctx.strokeStyle = 'rgba(246, 192, 84, 0.34)';
      ctx.lineWidth = 2.2;
      ctx.stroke();

      const stats: { id?: string; k: string; v: string; c: string; action?: ScreenAction }[] = [
        {
          id: 'about-bag',
          k: 'BAG',
          v: `${PROFILE.golfBag} →`,
          c: '#5FE0D3',
          action: { type: 'tab', tab: 'terminal' },
        },
        { k: 'FUEL', v: PROFILE.coffeeOrder, c: '#F8E3BE' },
        { k: 'HANDICAP', v: PROFILE.handicap, c: '#8EEBA5' },
        { k: 'CO-PILOT', v: 'Zuko (Brown Tabby)', c: '#F6C054' },
      ];
      let statY = 112;
      stats.forEach((stat) => {
        ctx.font = '700 18px "Inter", "Segoe UI", system-ui, sans-serif';
        const valLines = wrapTextLines(ctx, stat.v, 336, 2);
        const blockH = 19 + valLines.length * 20;

        if (stat.id && stat.action) {
          const hov = isHovered(stat.id);
          if (hov) {
            ctx.fillStyle = 'rgba(95, 224, 211, 0.14)';
            drawRoundRect(ctx, 636, statY - 16, 356, blockH + 6, 10);
            ctx.fill();
            ctx.strokeStyle = 'rgba(95, 224, 211, 0.55)';
            ctx.lineWidth = 1.5;
            ctx.stroke();
          }
          registerRegion(stat.id, 636, statY - 16, 356, blockH + 6, stat.action);
        }

        ctx.fillStyle = 'rgba(200, 224, 222, 0.62)';
        ctx.font = '700 14px "JetBrains Mono", monospace';
        ctx.fillText(stat.k, 646, statY);

        ctx.fillStyle = stat.c;
        ctx.font = valLines.length > 1
          ? '700 18px "Inter", "Segoe UI", system-ui, sans-serif'
          : '700 19px "Inter", "Segoe UI", system-ui, sans-serif';
        valLines.forEach((ln, li) => {
          ctx.fillText(ln, 646, statY + 21 + li * 20);
        });

        statY += blockH + 10;
      });

      // Bio panel (x=22..1002, y=326..522)
      ctx.fillStyle = '#17292D';
      drawRoundRect(ctx, 22, 326, 980, 196, 16);
      ctx.fill();
      ctx.strokeStyle = 'rgba(130, 230, 220, 0.20)';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = '#8FECE2';
      ctx.font = '700 17px "JetBrains Mono", monospace';
      ctx.fillText('// ABOUT ME', 44, 358);

      ctx.fillStyle = '#E5F4F2';
      ctx.font = '600 22px "Inter", "Segoe UI", system-ui, sans-serif';
      const bio1 = wrapTextLines(ctx, PROFILE.bio[0], 932, 2);
      const bio2 = wrapTextLines(ctx, PROFILE.bio[1], 932, 2);
      let by = 392;
      bio1.forEach((ln) => {
        ctx.fillText(ln, 44, by);
        by += 29;
      });
      by += 8;
      bio2.forEach((ln) => {
        ctx.fillText(ln, 44, by);
        by += 29;
      });

      // Bottom interactive action bar (y=538..612)
      const btnY = 538;
      const btnH = 74;
      const gap = 14;
      const btnW = (980 - gap * 2) / 3;
      const github = PROFILE.socials[0];
      const linkedin = PROFILE.socials[1];
      const actionBtns: {
        id: string;
        label: string;
        sub: string;
        bg: string;
        hovBg: string;
        stroke: string;
        fg: string;
        action: ScreenAction;
      }[] = [
        {
          id: 'about-github',
          label: `${github.label} ↗`,
          sub: github.handle,
          bg: 'rgba(43, 156, 149, 0.26)',
          hovBg: 'rgba(43, 184, 174, 0.42)',
          stroke: '#5FE0D3',
          fg: '#EFFFFD',
          action: { type: 'url', url: github.url, label: github.label },
        },
        {
          id: 'about-linkedin',
          label: `${linkedin.label} ↗`,
          sub: linkedin.handle,
          bg: 'rgba(62, 138, 214, 0.26)',
          hovBg: 'rgba(62, 162, 238, 0.42)',
          stroke: '#7CC4FF',
          fg: '#EDF7FF',
          action: { type: 'url', url: linkedin.url, label: linkedin.label },
        },
        {
          id: 'about-projects',
          label: 'Projects →',
          sub: `${PROFILE.projects.length} open-source builds`,
          bg: 'rgba(246, 192, 84, 0.24)',
          hovBg: 'rgba(246, 192, 84, 0.40)',
          stroke: '#F6C054',
          fg: '#FFF6DB',
          action: { type: 'tab', tab: 'projects' },
        },
      ];

      actionBtns.forEach((btn, idx) => {
        const bx = 22 + idx * (btnW + gap);
        const hov = isHovered(btn.id);
        ctx.fillStyle = hov ? btn.hovBg : btn.bg;
        drawRoundRect(ctx, bx, btnY, btnW, btnH, 16);
        ctx.fill();
        ctx.strokeStyle = btn.stroke;
        ctx.lineWidth = hov ? 3.2 : 2.2;
        ctx.stroke();

        ctx.fillStyle = btn.fg;
        ctx.font = '800 23px "Inter", "Segoe UI", system-ui, sans-serif';
        ctx.fillText(btn.label, bx + 18, btnY + 34);
        ctx.fillStyle = 'rgba(235, 246, 245, 0.78)';
        ctx.font = '600 16.5px "JetBrains Mono", monospace';
        ctx.fillText(btn.sub, bx + 18, btnY + 59);
        registerRegion(btn.id, bx, btnY, btnW, btnH, btn.action);
      });
      return;
    }

    // Hero identity card
    ctx.fillStyle = '#17292D';
    drawRoundRect(ctx, 48, 130, 595, 222, 16);
    ctx.fill();
    ctx.strokeStyle = 'rgba(71, 216, 202, 0.25)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Gold accent stripe on left of card
    ctx.fillStyle = '#F6C054';
    drawRoundRect(ctx, 68, 152, 8, 86, 4);
    ctx.fill();

    ctx.fillStyle = '#FCF6E8';
    ctx.font = '900 44px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.fillText(PROFILE.name, 94, 192);

    ctx.fillStyle = '#5FE0D3';
    ctx.font = '700 21px "Inter", "Segoe UI", system-ui, sans-serif';
    ctx.fillText(`${PROFILE.role}  ·  ${PROFILE.location}`, 94, 228);

    ctx.fillStyle = '#D5E5E3';
    ctx.font = '500 18.5px "Inter", "Segoe UI", system-ui, sans-serif';
    const taglineLines = wrapTextLines(ctx, PROFILE.tagline, 535, 3);
    taglineLines.forEach((ln, idx) => {
      ctx.fillText(ln, 72, 272 + idx * 26);
    });

    // Right column quick-facts card
    ctx.fillStyle = '#17292D';
    drawRoundRect(ctx, 666, 130, 310, 222, 16);
    ctx.fill();
    ctx.strokeStyle = 'rgba(246, 192, 84, 0.30)';
    ctx.lineWidth = 2;
    ctx.stroke();

    const stats: { id?: string; k: string; v: string; c: string; action?: ScreenAction }[] = [
      {
        id: 'about-bag',
        k: 'BAG',
        v: `${PROFILE.golfBag} →`,
        c: '#5FE0D3',
        action: { type: 'tab', tab: 'terminal' },
      },
      { k: 'FUEL', v: PROFILE.coffeeOrder, c: '#F8E3BE' },
      { k: 'HANDICAP', v: PROFILE.handicap, c: '#8EEBA5' },
      { k: 'CO-PILOT', v: 'Zuko (Brown Tabby)', c: '#F6C054' },
    ];
    let statY = 156;
    stats.forEach((stat) => {
      ctx.font = '700 15.5px "Inter", "Segoe UI", system-ui, sans-serif';
      const valLines = wrapTextLines(ctx, stat.v, 268, 2);
      const blockH = 21 + valLines.length * 19;

      if (stat.id && stat.action) {
        const hov = isHovered(stat.id);
        if (hov) {
          ctx.fillStyle = 'rgba(95, 224, 211, 0.14)';
          drawRoundRect(ctx, 678, statY - 15, 286, blockH + 6, 10);
          ctx.fill();
          ctx.strokeStyle = 'rgba(95, 224, 211, 0.55)';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
        registerRegion(stat.id, 678, statY - 15, 286, blockH + 6, stat.action);
      }

      ctx.fillStyle = 'rgba(200, 224, 222, 0.55)';
      ctx.font = '700 12px "JetBrains Mono", monospace';
      ctx.fillText(stat.k, 688, statY);

      ctx.fillStyle = stat.c;
      ctx.font = valLines.length > 1
        ? '700 15.5px "Inter", "Segoe UI", system-ui, sans-serif'
        : '700 16.5px "Inter", "Segoe UI", system-ui, sans-serif';
      valLines.forEach((ln, li) => {
        ctx.fillText(ln, 688, statY + 20 + li * 19);
      });

      statY += blockH + 7;
    });

    // Bio panel
    ctx.fillStyle = '#17292D';
    drawRoundRect(ctx, 48, 368, SCREEN_W - 96, 152, 16);
    ctx.fill();
    ctx.strokeStyle = 'rgba(130, 230, 220, 0.16)';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.fillStyle = '#8FECE2';
    ctx.font = '700 14px "JetBrains Mono", monospace';
    ctx.fillText('// ABOUT ME', 72, 396);

    ctx.fillStyle = '#E1F0EE';
    ctx.font = '500 17px "Inter", "Segoe UI", system-ui, sans-serif';
    const bio1 = wrapTextLines(ctx, PROFILE.bio[0], SCREEN_W - 148, 2);
    const bio2 = wrapTextLines(ctx, PROFILE.bio[1], SCREEN_W - 148, 2);
    let by = 424;
    bio1.forEach((ln) => {
      ctx.fillText(ln, 72, by);
      by += 23;
    });
    by += 6;
    bio2.forEach((ln) => {
      ctx.fillText(ln, 72, by);
      by += 23;
    });

    // Bottom interactive browser action bar (3 real clickable buttons!)
    const btnY = 538;
    const btnH = 54;
    const gap = 16;
    const btnW = (SCREEN_W - 96 - gap * 2) / 3;

    const github = PROFILE.socials[0];
    const linkedin = PROFILE.socials[1];
    const actionBtns: {
      id: string;
      label: string;
      sub: string;
      bg: string;
      hovBg: string;
      stroke: string;
      fg: string;
      action: ScreenAction;
    }[] = [
      {
        id: 'about-github',
        label: `${github.label} ↗`,
        sub: github.handle,
        bg: 'rgba(43, 156, 149, 0.24)',
        hovBg: 'rgba(43, 184, 174, 0.42)',
        stroke: '#5FE0D3',
        fg: '#EFFFFD',
        action: { type: 'url', url: github.url, label: github.label },
      },
      {
        id: 'about-linkedin',
        label: `${linkedin.label} ↗`,
        sub: linkedin.handle,
        bg: 'rgba(62, 138, 214, 0.24)',
        hovBg: 'rgba(62, 162, 238, 0.42)',
        stroke: '#7CC4FF',
        fg: '#EDF7FF',
        action: { type: 'url', url: linkedin.url, label: linkedin.label },
      },
      {
        id: 'about-projects',
        label: 'Browse Projects →',
        sub: `${PROFILE.projects.length} open-source builds`,
        bg: 'rgba(246, 192, 84, 0.22)',
        hovBg: 'rgba(246, 192, 84, 0.40)',
        stroke: '#F6C054',
        fg: '#FFF6DB',
        action: { type: 'tab', tab: 'projects' },
      },
    ];

    actionBtns.forEach((btn, idx) => {
      const bx = 48 + idx * (btnW + gap);
      const hov = isHovered(btn.id);
      ctx.fillStyle = hov ? btn.hovBg : btn.bg;
      drawRoundRect(ctx, bx, btnY, btnW, btnH, 14);
      ctx.fill();
      ctx.strokeStyle = btn.stroke;
      ctx.lineWidth = hov ? 3 : 2;
      ctx.stroke();

      ctx.fillStyle = btn.fg;
      ctx.font = '800 18px "Inter", "Segoe UI", system-ui, sans-serif';
      ctx.fillText(btn.label, bx + 18, btnY + 25);
      ctx.fillStyle = 'rgba(235, 246, 245, 0.72)';
      ctx.font = '600 13px "JetBrains Mono", monospace';
      ctx.fillText(btn.sub, bx + 18, btnY + 44);
      registerRegion(btn.id, bx, btnY, btnW, btnH, btn.action);
    });
  };

  const drawProjectsTab = (_elapsed: number): void => {
    if (mobileLayout) {
      const startX = 22;
      const startY = 86;
      const cardW = 482;
      const cardH = 240;
      const gapX = 16;
      const gapY = 16;
      const accents = ['#2B9C95', '#C67B42', '#4C79B8', '#52A366'];

      PROFILE.projects.slice(0, 4).forEach((proj, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const cx = startX + col * (cardW + gapX);
        const cy = startY + row * (cardH + gapY);
        const cardId = `proj-${proj.id}`;
        const hov = isHovered(cardId);

        ctx.fillStyle = hov ? '#1E383E' : '#17292D';
        drawRoundRect(ctx, cx, cy, cardW, cardH, 16);
        ctx.fill();
        ctx.strokeStyle = hov ? '#5FE0D3' : 'rgba(130, 230, 220, 0.25)';
        ctx.lineWidth = hov ? 3 : 2.2;
        ctx.stroke();

        ctx.fillStyle = accents[idx % accents.length];
        drawRoundRect(ctx, cx + 18, cy + 16, 52, 34, 9);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.font = '800 19px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`0${idx + 1}`, cx + 44, cy + 40);
        ctx.textAlign = 'left';

        ctx.fillStyle = hov ? '#5FE0D3' : 'rgba(95, 224, 211, 0.20)';
        drawRoundRect(ctx, cx + cardW - 122, cy + 16, 104, 34, 17);
        ctx.fill();
        ctx.fillStyle = hov ? '#0F1B1E' : '#BDF9F2';
        ctx.font = '800 18px "Inter", "Segoe UI", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('Visit ↗', cx + cardW - 70, cy + 40);
        ctx.textAlign = 'left';

        ctx.fillStyle = '#FCF6E8';
        ctx.font = '800 29px "Inter", "Segoe UI", system-ui, sans-serif';
        ctx.fillText(proj.name, cx + 18, cy + 84);

        ctx.fillStyle = '#F6C054';
        ctx.font = '700 17px "JetBrains Mono", monospace';
        ctx.fillText(`${proj.year} · ${proj.highlight}`, cx + 18, cy + 111);

        ctx.fillStyle = '#D2E6E4';
        ctx.font = '500 19.5px "Inter", "Segoe UI", system-ui, sans-serif';
        const sumLines = wrapTextLines(ctx, proj.summary, cardW - 36, 2);
        sumLines.forEach((ln, li) => {
          ctx.fillText(ln, cx + 18, cy + 142 + li * 25);
        });

        let px = cx + 18;
        const py = cy + cardH - 50;
        for (const tech of proj.stack.slice(0, 4)) {
          ctx.font = '700 17px "Inter", "Segoe UI", system-ui, sans-serif';
          const pw = ctx.measureText(tech).width + 22;
          if (px + pw > cx + cardW - 14) break;
          ctx.fillStyle = 'rgba(43, 156, 149, 0.28)';
          drawRoundRect(ctx, px, py, pw, 34, 17);
          ctx.fill();
          ctx.fillStyle = '#BDF9F2';
          ctx.fillText(tech, px + 11, py + 23);
          px += pw + 8;
        }

        registerRegion(cardId, cx, cy, cardW, cardH, {
          type: 'url',
          url: proj.link,
          label: proj.name,
        });
      });

      ctx.fillStyle = 'rgba(186, 228, 224, 0.72)';
      ctx.font = '600 18px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('Tap any project card to open it ↗', SCREEN_W * 0.5, 608);
      ctx.textAlign = 'left';
      return;
    }

    const startX = 48;
    const startY = 132;
    const cardW = 454;
    const cardH = 216;
    const gapX = 20;
    const gapY = 18;
    const accents = ['#2B9C95', '#C67B42', '#4C79B8', '#52A366'];

    PROFILE.projects.slice(0, 4).forEach((proj, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const cx = startX + col * (cardW + gapX);
      const cy = startY + row * (cardH + gapY);
      const cardId = `proj-${proj.id}`;
      const hov = isHovered(cardId);

      ctx.fillStyle = hov ? '#1E383E' : '#17292D';
      drawRoundRect(ctx, cx, cy, cardW, cardH, 16);
      ctx.fill();
      ctx.strokeStyle = hov ? '#5FE0D3' : 'rgba(130, 230, 220, 0.22)';
      ctx.lineWidth = hov ? 3 : 2;
      ctx.stroke();

      // Index / accent pill
      ctx.fillStyle = accents[idx % accents.length];
      drawRoundRect(ctx, cx + 18, cy + 18, 44, 28, 8);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 15px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`0${idx + 1}`, cx + 40, cy + 37);
      ctx.textAlign = 'left';

      // Clickable Visit badge (entire card opens link!)
      ctx.fillStyle = hov ? '#5FE0D3' : 'rgba(95, 224, 211, 0.16)';
      drawRoundRect(ctx, cx + cardW - 102, cy + 18, 84, 28, 14);
      ctx.fill();
      ctx.fillStyle = hov ? '#0F1B1E' : '#A9F5ED';
      ctx.font = '800 13.5px "Inter", "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Visit ↗', cx + cardW - 60, cy + 37);
      ctx.textAlign = 'left';

      // Title + role/year
      ctx.fillStyle = '#FCF6E8';
      ctx.font = '800 24px "Inter", "Segoe UI", system-ui, sans-serif';
      ctx.fillText(proj.name, cx + 18, cy + 78);

      ctx.fillStyle = '#F6C054';
      ctx.font = '700 13px "JetBrains Mono", monospace';
      ctx.fillText(`${proj.year}  ·  ${proj.highlight}`, cx + 18, cy + 100);

      // Summary (2 lines)
      ctx.fillStyle = '#CBE0DE';
      ctx.font = '500 15px "Inter", "Segoe UI", system-ui, sans-serif';
      const sumLines = wrapTextLines(ctx, proj.summary, cardW - 36, 2);
      sumLines.forEach((ln, li) => {
        ctx.fillText(ln, cx + 18, cy + 126 + li * 20);
      });

      // Tech pills along bottom
      let px = cx + 18;
      const py = cy + cardH - 44;
      for (const tech of proj.stack.slice(0, 4)) {
        ctx.font = '700 13.5px "Inter", "Segoe UI", system-ui, sans-serif';
        const pw = ctx.measureText(tech).width + 20;
        if (px + pw > cx + cardW - 14) break;
        ctx.fillStyle = 'rgba(43, 156, 149, 0.26)';
        drawRoundRect(ctx, px, py, pw, 26, 13);
        ctx.fill();
        ctx.fillStyle = '#BDF9F2';
        ctx.fillText(tech, px + 10, py + 18);
        px += pw + 7;
      }

      registerRegion(cardId, cx, cy, cardW, cardH, {
        type: 'url',
        url: proj.link,
        label: proj.name,
      });
    });

    // Subtle footer hint
    ctx.fillStyle = 'rgba(180, 224, 220, 0.65)';
    ctx.font = '600 14px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('Click any project card directly on the screen to open it ↗', SCREEN_W * 0.5, 598);
    ctx.textAlign = 'left';
  };

  const drawStackTab = (elapsed: number): void => {
    if (mobileLayout) {
      const groups = PROFILE.stack.slice(0, 4);
      const startX = 22;
      const startY = 86;
      const cardW = 482;
      const cardH = 252;
      const gapX = 16;
      const gapY = 16;
      const groupColors = ['#FF9E7D', '#5FE0D3', '#F6C054', '#8EEBA5'];

      const truncateMono = (label: string, maxW: number): string => {
        if (ctx.measureText(label).width <= maxW) return label;
        let trimmed = label;
        while (trimmed.length > 0 && ctx.measureText(`${trimmed}…`).width > maxW) {
          trimmed = trimmed.slice(0, -1);
        }
        return `${trimmed}…`;
      };

      groups.forEach((grp, idx) => {
        const col = idx % 2;
        const row = Math.floor(idx / 2);
        const gx = startX + col * (cardW + gapX);
        const gy = startY + row * (cardH + gapY);

        ctx.fillStyle = '#17292D';
        drawRoundRect(ctx, gx, gy, cardW, cardH, 16);
        ctx.fill();
        ctx.strokeStyle = 'rgba(71, 216, 202, 0.26)';
        ctx.lineWidth = 2.2;
        ctx.stroke();

        ctx.fillStyle = groupColors[idx % groupColors.length];
        ctx.font = '800 25px "Inter", "Segoe UI", system-ui, sans-serif';
        ctx.fillText(grp.group, gx + 18, gy + 38);

        const pillW = 218;
        const pillH = 40;
        const pillGapX = 10;
        const pillGapY = 9;
        ctx.font = '700 18px "JetBrains Mono", monospace';
        grp.items.slice(0, 8).forEach((item, j) => {
          const pc = j % 2;
          const pr = Math.floor(j / 2);
          const px = gx + 18 + pc * (pillW + pillGapX);
          const py = gy + 56 + pr * (pillH + pillGapY);
          ctx.fillStyle = 'rgba(255, 255, 255, 0.09)';
          drawRoundRect(ctx, px, py, pillW, pillH, 10);
          ctx.fill();
          ctx.fillStyle = '#EDF7F5';
          const text = truncateMono(item, pillW - 20);
          ctx.fillText(text, px + 11, py + 26);
        });
      });
      return;
    }

    const groups = PROFILE.stack.slice(0, 4);
    const colCount = Math.max(1, groups.length);
    const gap = 16;
    const colW = (SCREEN_W - 96 - gap * (colCount - 1)) / colCount;
    const groupColors = ['#FF9E7D', '#5FE0D3', '#F6C054', '#8EEBA5'];

    groups.forEach((grp, idx) => {
      const gx = 48 + idx * (colW + gap);
      ctx.fillStyle = '#17292D';
      drawRoundRect(ctx, gx, 134, colW, 314, 16);
      ctx.fill();
      ctx.strokeStyle = 'rgba(71, 216, 202, 0.24)';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = groupColors[idx % groupColors.length];
      ctx.font = '800 18.5px "Inter", "Segoe UI", system-ui, sans-serif';
      ctx.fillText(grp.group, gx + 16, 170);

      grp.items.slice(0, 7).forEach((item, j) => {
        const iy = 204 + j * 34;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
        drawRoundRect(ctx, gx + 14, iy - 19, colW - 28, 27, 8);
        ctx.fill();
        ctx.fillStyle = '#EDF7F5';
        ctx.font = '600 14.5px "JetBrains Mono", monospace';
        ctx.fillText(`▸ ${item}`, gx + 22, iy);
      });
    });

    drawMiniWaveChart(ctx, 48, 466, SCREEN_W - 96, 128, elapsed, 'COMMITS · SWELL PULSE  (STABLE 60 FPS)');
  };

  const wrapMonospaceLine = (text: string, maxWidth: number): string[] => {
    if (!text) return [''];
    if (ctx.measureText(text).width <= maxWidth) return [text];

    const rows: string[] = [];
    const tokens = text.split(/(\s+)/);
    let current = '';

    const pushHardBroken = (chunk: string) => {
      let piece = '';
      for (let i = 0; i < chunk.length; i++) {
        const ch = chunk[i];
        if (piece.length > 0 && ctx.measureText(piece + ch).width > maxWidth) {
          rows.push(piece);
          piece = ch;
        } else {
          piece += ch;
        }
      }
      current = piece;
    };

    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      if (!token) continue;
      if (current.length === 0 && /^\s+$/.test(token)) continue;

      const candidate = current + token;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current.trimEnd().length > 0) {
          rows.push(current.trimEnd());
          current = '';
        }
        const trimmed = token.trimStart();
        if (!trimmed) continue;
        if (ctx.measureText(trimmed).width <= maxWidth) {
          current = trimmed;
        } else {
          pushHardBroken(trimmed);
        }
      }
    }

    if (current.trimEnd().length > 0 || rows.length === 0) {
      rows.push(current.trimEnd());
    }
    return rows;
  };

  const drawTerminalTab = (elapsed: number): void => {
    if (mobileLayout) {
      // Mobile terminal fills the window tightly with larger readable monospace text
      ctx.fillStyle = '#091214';
      drawRoundRect(ctx, 20, 84, SCREEN_W - 40, 536, 14);
      ctx.fill();
      ctx.strokeStyle = terminalView.focused ? 'rgba(92, 240, 166, 0.65)' : 'rgba(71, 216, 202, 0.36)';
      ctx.lineWidth = terminalView.focused ? 3 : 2.2;
      ctx.stroke();

      registerRegion('term-body', 20, 84, SCREEN_W - 40, 536, { type: 'terminal-focus' });

      const cwdLabel = terminalView.cwd || '~';
      ctx.fillStyle = '#5FE0D3';
      ctx.font = '700 22px "JetBrains Mono", monospace';
      ctx.fillText(`${PROFILE.shortName.toLowerCase()}@par3:${cwdLabel}`, 40, 118);

      ctx.textAlign = 'right';
      ctx.fillStyle =
        windLabel === 'CALM'
          ? 'rgba(200, 224, 222, 0.68)'
          : windLabel.startsWith('STRONG')
            ? '#FF9E7D'
            : '#6FE8F5';
      ctx.font = '700 20px "JetBrains Mono", monospace';
      ctx.fillText(`WIND · ${windLabel}`, SCREEN_W - 40, 118);
      ctx.textAlign = 'left';

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.13)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(40, 134);
      ctx.lineTo(SCREEN_W - 40, 134);
      ctx.stroke();

      ctx.font = '600 26px "JetBrains Mono", monospace';
      const maxLineW = 924;
      const displayRows: TerminalLineItem[] = [];
      for (let i = 0; i < terminalView.lines.length; i++) {
        const entry = terminalView.lines[i];
        const wrapped = wrapMonospaceLine(entry.text, maxLineW);
        for (let j = 0; j < wrapped.length; j++) {
          displayRows.push({ kind: entry.kind, text: wrapped[j] });
        }
      }

      const maxVisibleRows = 9;
      const maxScroll = Math.max(0, displayRows.length - maxVisibleRows);
      const effectiveOffset = Math.min(Math.max(0, terminalView.scrollOffset || 0), maxScroll);
      const endIdx = displayRows.length - effectiveOffset;
      const startIdx = Math.max(0, endIdx - maxVisibleRows);
      let ly = 168;
      const lineHeight = 35;

      for (let i = startIdx; i < endIdx; i++) {
        const row = displayRows[i];
        switch (row.kind) {
          case 'cmd':
          case 'accent':
            ctx.fillStyle = '#F6C054';
            break;
          case 'ok':
            ctx.fillStyle = '#5CF0A6';
            break;
          case 'dir':
            ctx.fillStyle = '#67E8F9';
            break;
          case 'err':
            ctx.fillStyle = '#FF8E7F';
            break;
          case 'muted':
            ctx.fillStyle = 'rgba(216, 238, 236, 0.62)';
            break;
          default:
            ctx.fillStyle = '#E4F4F4';
            break;
        }
        ctx.fillText(row.text, 40, ly);
        ly += lineHeight;
      }

      if (maxScroll > 0) {
        const trackX = 986;
        const trackY = 146;
        const trackH = 320;
        const trackW = 7;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
        drawRoundRect(ctx, trackX, trackY, trackW, trackH, 3.5);
        ctx.fill();

        const thumbRatio = maxVisibleRows / displayRows.length;
        const thumbH = Math.max(30, trackH * thumbRatio);
        const scrollRatio = 1 - effectiveOffset / maxScroll;
        const thumbY = trackY + (trackH - thumbH) * scrollRatio;
        ctx.fillStyle = effectiveOffset > 0 ? '#67E8F9' : 'rgba(92, 240, 166, 0.62)';
        drawRoundRect(ctx, trackX, thumbY, trackW, thumbH, 3.5);
        ctx.fill();
      }

      ctx.save();
      ctx.setLineDash([8, 6]);
      ctx.strokeStyle = 'rgba(95, 224, 211, 0.32)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(40, 474);
      ctx.lineTo(SCREEN_W - 40, 474);
      ctx.stroke();
      ctx.restore();

      if (effectiveOffset > 0) {
        ctx.fillStyle = '#0F252A';
        drawRoundRect(ctx, SCREEN_W - 236, 460, 196, 28, 14);
        ctx.fill();
        ctx.strokeStyle = 'rgba(103, 232, 249, 0.7)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = '#67E8F9';
        ctx.font = '700 15.5px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText('↑ scrolled (PgDn)', SCREEN_W - 138, 480);
        ctx.textAlign = 'left';
      }

      const promptPrefix = `${cwdLabel}$ `;
      ctx.font = '700 27px "JetBrains Mono", monospace';
      ctx.fillStyle = '#5CF0A6';
      const promptX = 40;
      const promptY = 518;
      ctx.fillText(promptPrefix, promptX, promptY);

      const prefixW = ctx.measureText(promptPrefix).width;
      const cursorW = 15;
      const cursorH = 29;
      const availInputW = Math.max(80, SCREEN_W - 40 - (promptX + prefixW) - cursorW - 10);

      let visibleInput = terminalView.input;
      if (ctx.measureText(visibleInput).width > availInputW) {
        let clipped = visibleInput;
        while (clipped.length > 0 && ctx.measureText(`…${clipped}`).width > availInputW) {
          clipped = clipped.slice(1);
        }
        visibleInput = `…${clipped}`;
      }

      const blinkOn = Math.floor(elapsed * 2.4) % 2 === 0;
      if (visibleInput.length > 0) {
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(visibleInput, promptX + prefixW, promptY);
        const inputW = ctx.measureText(visibleInput).width;
        const cursorX = promptX + prefixW + inputW + 4;
        if (terminalView.focused) {
          if (blinkOn) {
            ctx.fillStyle = '#5CF0A6';
            ctx.fillRect(cursorX, promptY - 23, cursorW, cursorH);
          } else {
            ctx.strokeStyle = 'rgba(92, 240, 166, 0.45)';
            ctx.lineWidth = 2;
            ctx.strokeRect(cursorX, promptY - 23, cursorW, cursorH);
          }
        } else {
          ctx.strokeStyle = blinkOn ? 'rgba(92, 240, 166, 0.78)' : 'rgba(92, 240, 166, 0.36)';
          ctx.lineWidth = 2.4;
          ctx.strokeRect(cursorX, promptY - 23, cursorW, cursorH);
        }
      } else {
        const cursorX = promptX + prefixW + 2;
        if (terminalView.focused) {
          if (blinkOn) {
            ctx.fillStyle = '#5CF0A6';
            ctx.fillRect(cursorX, promptY - 23, cursorW, cursorH);
          } else {
            ctx.strokeStyle = 'rgba(92, 240, 166, 0.45)';
            ctx.lineWidth = 2;
            ctx.strokeRect(cursorX, promptY - 23, cursorW, cursorH);
          }
        } else {
          ctx.strokeStyle = blinkOn ? 'rgba(92, 240, 166, 0.78)' : 'rgba(92, 240, 166, 0.36)';
          ctx.lineWidth = 2.4;
          ctx.strokeRect(cursorX, promptY - 23, cursorW, cursorH);
        }
        ctx.fillStyle = 'rgba(208, 232, 230, 0.48)';
        ctx.font = '600 21px "JetBrains Mono", monospace';
        ctx.fillText('tap below or here to type...', cursorX + cursorW + 14, promptY - 2);
      }

      const chips = ['help', 'ls', 'cd projects', 'neofetch', '/golf', 'clear'];
      let chipX = 40;
      const chipY = 550;
      const chipH = 48;
      ctx.font = '700 21px "JetBrains Mono", monospace';
      for (let i = 0; i < chips.length; i++) {
        const chip = chips[i];
        const chipId = `term-chip-${chip}`;
        const hov = isHovered(chipId);
        const cw = ctx.measureText(chip).width + 32;
        if (chipX + cw > 988) break;
        ctx.fillStyle = hov ? 'rgba(92, 240, 166, 0.30)' : 'rgba(92, 240, 166, 0.14)';
        drawRoundRect(ctx, chipX, chipY, cw, chipH, 24);
        ctx.fill();
        ctx.strokeStyle = hov ? '#7CFFC0' : 'rgba(92, 240, 166, 0.44)';
        ctx.lineWidth = hov ? 2.4 : 1.8;
        ctx.stroke();
        ctx.fillStyle = hov ? '#EFFFF6' : '#85EB98';
        ctx.fillText(chip, chipX + 16, chipY + 31);
        registerRegion(chipId, chipX, chipY, cw, chipH, { type: 'terminal-cmd', command: chip });
        chipX += cw + 10;
      }
      return;
    }

    // Dark crisp terminal surface filling the inner window (click anywhere to focus & type!)
    ctx.fillStyle = '#091214';
    drawRoundRect(ctx, 48, 96, SCREEN_W - 96, 496, 16);
    ctx.fill();
    ctx.strokeStyle = terminalView.focused ? 'rgba(92, 240, 166, 0.55)' : 'rgba(71, 216, 202, 0.32)';
    ctx.lineWidth = terminalView.focused ? 2.6 : 2.0;
    ctx.stroke();

    // Register terminal body FIRST so clickable quick-chips drawn after win topmost hit-testing
    registerRegion('term-body', 48, 96, SCREEN_W - 96, 496, { type: 'terminal-focus' });

    // Terminal header strip
    const cwdLabel = terminalView.cwd || '~';
    const headerLabel = `${PROFILE.shortName.toLowerCase()}@par3-island:${cwdLabel}  (zsh)`;
    ctx.fillStyle = '#5FE0D3';
    ctx.font = '700 16px "JetBrains Mono", monospace';
    ctx.fillText(headerLabel, 72, 128);

    ctx.textAlign = 'right';
    ctx.fillStyle =
      windLabel === 'CALM'
        ? 'rgba(200, 224, 222, 0.62)'
        : windLabel.startsWith('STRONG')
          ? '#FF9E7D'
          : '#6FE8F5';
    ctx.font = '700 15px "JetBrains Mono", monospace';
    ctx.fillText(`WIND · ${windLabel}`, SCREEN_W - 72, 128);
    ctx.textAlign = 'left';

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.11)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(68, 144);
    ctx.lineTo(SCREEN_W - 68, 144);
    ctx.stroke();

    // Word-wrap all live lines and keep a scrollable 13-row viewport
    const termFont = '600 17.5px "JetBrains Mono", monospace';
    ctx.font = termFont;
    const maxLineW = 868;
    const displayRows: TerminalLineItem[] = [];

    for (let i = 0; i < terminalView.lines.length; i++) {
      const entry = terminalView.lines[i];
      const wrapped = wrapMonospaceLine(entry.text, maxLineW);
      for (let j = 0; j < wrapped.length; j++) {
        displayRows.push({ kind: entry.kind, text: wrapped[j] });
      }
    }

    const maxVisibleRows = 13;
    const maxScroll = Math.max(0, displayRows.length - maxVisibleRows);
    const effectiveOffset = Math.min(Math.max(0, terminalView.scrollOffset || 0), maxScroll);
    const endIdx = displayRows.length - effectiveOffset;
    const startIdx = Math.max(0, endIdx - maxVisibleRows);
    let ly = 170;
    const lineHeight = 24;

    for (let i = startIdx; i < endIdx; i++) {
      const row = displayRows[i];
      switch (row.kind) {
        case 'cmd':
        case 'accent':
          ctx.fillStyle = '#F6C054';
          break;
        case 'ok':
          ctx.fillStyle = '#5CF0A6';
          break;
        case 'dir':
          ctx.fillStyle = '#67E8F9';
          break;
        case 'err':
          ctx.fillStyle = '#FF8E7F';
          break;
        case 'muted':
          ctx.fillStyle = 'rgba(216, 238, 236, 0.58)';
          break;
        default:
          ctx.fillStyle = '#DCEFEF';
          break;
      }
      ctx.fillText(row.text, 72, ly);
      ly += lineHeight;
    }

    // Thin vertical scrollbar when output exceeds viewport
    if (maxScroll > 0) {
      const trackX = SCREEN_W - 60;
      const trackY = 156;
      const trackH = 322;
      const trackW = 5;
      ctx.fillStyle = 'rgba(255, 255, 255, 0.10)';
      drawRoundRect(ctx, trackX, trackY, trackW, trackH, 3);
      ctx.fill();

      const thumbRatio = maxVisibleRows / displayRows.length;
      const thumbH = Math.max(26, trackH * thumbRatio);
      const scrollRatio = 1 - effectiveOffset / maxScroll; // 0 = top, 1 = bottom
      const thumbY = trackY + (trackH - thumbH) * scrollRatio;
      ctx.fillStyle = effectiveOffset > 0 ? '#67E8F9' : 'rgba(92, 240, 166, 0.55)';
      drawRoundRect(ctx, trackX, thumbY, trackW, thumbH, 3);
      ctx.fill();
    }

    // Dashed divider above live active prompt
    ctx.save();
    ctx.setLineDash([7, 6]);
    ctx.strokeStyle = 'rgba(95, 224, 211, 0.28)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(68, 492);
    ctx.lineTo(SCREEN_W - 68, 492);
    ctx.stroke();
    ctx.restore();

    if (effectiveOffset > 0) {
      ctx.fillStyle = '#0F252A';
      drawRoundRect(ctx, SCREEN_W - 222, 480, 148, 22, 11);
      ctx.fill();
      ctx.strokeStyle = 'rgba(103, 232, 249, 0.65)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = '#67E8F9';
      ctx.font = '700 12px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('↑ scrolled (PgDn)', SCREEN_W - 148, 495);
      ctx.textAlign = 'left';
    }

    // Live active input prompt line (always keeps cursor in view!)
    const promptPrefix = `${PROFILE.shortName.toLowerCase()}@par3-island:${cwdLabel}$ `;
    ctx.font = '700 18.5px "JetBrains Mono", monospace';
    ctx.fillStyle = '#5CF0A6';
    const promptX = 72;
    const promptY = 524;
    ctx.fillText(promptPrefix, promptX, promptY);

    const prefixW = ctx.measureText(promptPrefix).width;
    const cursorW = 11;
    const availInputW = Math.max(80, SCREEN_W - 72 - (promptX + prefixW) - cursorW - 8);

    let visibleInput = terminalView.input;
    if (ctx.measureText(visibleInput).width > availInputW) {
      let clipped = visibleInput;
      while (clipped.length > 0 && ctx.measureText(`…${clipped}`).width > availInputW) {
        clipped = clipped.slice(1);
      }
      visibleInput = `…${clipped}`;
    }

    const blinkOn = Math.floor(elapsed * 2.4) % 2 === 0;
    if (visibleInput.length > 0) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillText(visibleInput, promptX + prefixW, promptY);
      const inputW = ctx.measureText(visibleInput).width;
      const cursorX = promptX + prefixW + inputW + 3;
      if (terminalView.focused) {
        if (blinkOn) {
          ctx.fillStyle = '#5CF0A6';
          ctx.fillRect(cursorX, promptY - 16, cursorW, 21);
        } else {
          ctx.strokeStyle = 'rgba(92, 240, 166, 0.45)';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(cursorX, promptY - 16, cursorW, 21);
        }
      } else {
        ctx.strokeStyle = blinkOn ? 'rgba(92, 240, 166, 0.7)' : 'rgba(92, 240, 166, 0.32)';
        ctx.lineWidth = 2;
        ctx.strokeRect(cursorX, promptY - 16, cursorW, 21);
      }
    } else {
      const cursorX = promptX + prefixW + 1;
      if (terminalView.focused) {
        if (blinkOn) {
          ctx.fillStyle = '#5CF0A6';
          ctx.fillRect(cursorX, promptY - 16, cursorW, 21);
        } else {
          ctx.strokeStyle = 'rgba(92, 240, 166, 0.45)';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(cursorX, promptY - 16, cursorW, 21);
        }
      } else {
        ctx.strokeStyle = blinkOn ? 'rgba(92, 240, 166, 0.7)' : 'rgba(92, 240, 166, 0.32)';
        ctx.lineWidth = 2;
        ctx.strokeRect(cursorX, promptY - 16, cursorW, 21);
      }
      ctx.fillStyle = 'rgba(200, 224, 222, 0.40)';
      ctx.font = '500 15.5px "JetBrains Mono", monospace';
      ctx.fillText('try "ls", "cd projects", "cat about.md"...', cursorX + cursorW + 12, promptY);
    }

    // Clickable quick-command chips painted directly on the 3D terminal screen!
    const chips = ['help', 'ls', 'cd projects', 'cat about.md', 'tree', 'neofetch', '/golf', '/wind', 'clear'];
    let chipX = 72;
    const chipY = 548;
    const chipH = 30;
    ctx.font = '700 13.5px "JetBrains Mono", monospace';
    for (let i = 0; i < chips.length; i++) {
      const chip = chips[i];
      const chipId = `term-chip-${chip}`;
      const hov = isHovered(chipId);
      const cw = ctx.measureText(chip).width + 20;
      if (chipX + cw > SCREEN_W - 64) break;
      ctx.fillStyle = hov ? 'rgba(92, 240, 166, 0.28)' : 'rgba(92, 240, 166, 0.12)';
      drawRoundRect(ctx, chipX, chipY, cw, chipH, 15);
      ctx.fill();
      ctx.strokeStyle = hov ? '#7CFFC0' : 'rgba(92, 240, 166, 0.38)';
      ctx.lineWidth = hov ? 2 : 1.5;
      ctx.stroke();
      ctx.fillStyle = hov ? '#EFFFF6' : '#7AE08C';
      ctx.fillText(chip, chipX + 10, chipY + 20);
      registerRegion(chipId, chipX, chipY, cw, chipH, { type: 'terminal-cmd', command: chip });
      chipX += cw + 7;
    }
  };

  const drawDeployOverlay = (progress: number, elapsed: number): void => {
    // 0 -> 1 over DEPLOY_DURATION
    ctx.fillStyle = '#091417';
    drawRoundRect(ctx, 48, 96, SCREEN_W - 96, 496, 16);
    ctx.fill();
    ctx.strokeStyle = progress > 0.72 ? '#4EF2A3' : '#47D8CA';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Command headline with typing effect
    const cmd = '> npm run life --golf --coffee';
    const typedCount = Math.min(cmd.length, Math.floor((progress / 0.25) * cmd.length));
    const cursor = Math.floor(elapsed * 6) % 2 === 0 ? '█' : '';
    ctx.fillStyle = '#F6C054';
    ctx.font = '800 30px "JetBrains Mono", monospace';
    ctx.fillText(cmd.slice(0, typedCount) + (progress < 0.75 ? cursor : ''), 82, 162);

    // Typing build steps
    const steps: { at: number; text: string; color: string }[] = [
      { at: 0.16, text: '[1/4] Type-checking TypeScript island...', color: '#C8F5F0' },
      { at: 0.30, text: '[2/4] Brewing 18g oat cortado @ 93°C...', color: '#FDE4BA' },
      { at: 0.44, text: '[3/4] Dialing 60° lob wedge trajectory...', color: '#9CEEE4' },
      { at: 0.58, text: '[4/4] Uploading shaders & sea foam...', color: '#A6F2B8' },
    ];
    steps.forEach((step, idx) => {
      if (progress >= step.at) {
        ctx.fillStyle = step.color;
        ctx.font = '600 23px "JetBrains Mono", monospace';
        const done = progress >= step.at + 0.14 ? '  ✓' : '  …';
        ctx.fillText(step.text + done, 86, 224 + idx * 44);
      }
    });

    // Glowing progress bar filling 0 -> 100%
    const barFill = Math.min(1, progress / 0.72);
    const barX = 82;
    const barY = 414;
    const barW = SCREEN_W - 164;
    const barH = 38;
    ctx.fillStyle = '#193036';
    drawRoundRect(ctx, barX, barY, barW, barH, 19);
    ctx.fill();

    const grad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
    grad.addColorStop(0, '#2AC9BE');
    grad.addColorStop(1, '#58F5A6');
    ctx.fillStyle = grad;
    if (barFill > 0.01) {
      drawRoundRect(ctx, barX, barY, Math.max(38, barW * barFill), barH, 19);
      ctx.fill();
    }

    ctx.textAlign = 'right';
    ctx.fillStyle = '#FCF6E8';
    ctx.font = '800 22px "JetBrains Mono", monospace';
    ctx.fillText(`${Math.round(barFill * 100)}%`, barX + barW, barY - 12);
    ctx.textAlign = 'left';

    // Emerald deployed celebration badge!
    if (progress >= 0.72) {
      const pop = Math.min(1, (progress - 0.72) / 0.12);
      const badgeW = 620;
      const badgeH = 74;
      const bx = (SCREEN_W - badgeW) * 0.5;
      const by = 480 + (1 - pop) * 18;
      ctx.save();
      ctx.globalAlpha = pop;
      ctx.fillStyle = '#1B8F5F';
      drawRoundRect(ctx, bx, by, badgeW, badgeH, 37);
      ctx.fill();
      ctx.strokeStyle = '#7CFFC0';
      ctx.lineWidth = 3.5;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.fillStyle = '#F2FFF8';
      ctx.font = '900 30px "Inter", "Segoe UI", system-ui, sans-serif';
      ctx.fillText('✓ Deployed to Par 3 Island!', SCREEN_W * 0.5, by + 48);
      ctx.textAlign = 'left';
      ctx.restore();
    }
  };

  const drawGlitchOverlay = (progress: number, elapsed: number): void => {
    // High-energy RGB-tear CRT static glitch when hit by a golf ball!
    const seed = Math.floor(elapsed * 26);
    const pseudo = (n: number): number => {
      const s = Math.sin(seed * 12.9898 + n * 78.233) * 43758.5453;
      return s - Math.floor(s);
    };

    // Dark corrupted buffer base
    ctx.fillStyle = progress < 0.78 ? '#0B0E14' : '#0F1F21';
    ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);

    // Chromatic horizontal tear strips
    const sliceColors = ['#FF3B6B', '#2EF2E2', '#FFE066', '#FFFFFF', '#A855F7'];
    const sliceCount = progress < 0.8 ? 18 : 8;
    for (let i = 0; i < sliceCount; i++) {
      const sy = Math.floor(pseudo(i * 3.1) * SCREEN_H);
      const sh = 6 + Math.floor(pseudo(i * 5.7) * 28);
      const sx = Math.floor((pseudo(i * 7.3) - 0.5) * 140);
      const sw = 180 + Math.floor(pseudo(i * 11.9) * SCREEN_W);
      ctx.globalAlpha = 0.25 + pseudo(i * 2.3) * 0.45;
      ctx.fillStyle = sliceColors[i % sliceColors.length];
      ctx.fillRect(sx, sy, sw, sh);
    }

    // Fine CRT scanlines
    ctx.globalAlpha = 0.26;
    ctx.fillStyle = '#000000';
    for (let y = 0; y < SCREEN_H; y += 8) {
      ctx.fillRect(0, y, SCREEN_W, 3);
    }

    // Corrupted hex blocks flashing randomly
    ctx.globalAlpha = 0.75;
    ctx.font = '700 20px "JetBrains Mono", monospace';
    ctx.fillStyle = '#5EF5E4';
    for (let j = 0; j < 7; j++) {
      const hx = 40 + pseudo(j * 17.1) * (SCREEN_W - 260);
      const hy = 60 + pseudo(j * 19.3) * (SCREEN_H - 100);
      ctx.fillText(`0x${Math.floor(pseudo(j * 23.5) * 0xffffff).toString(16).toUpperCase().padStart(6, '0')} ERR`, hx, hy);
    }

    ctx.globalAlpha = 1.0;

    // Chromatic-aberration main panic banner
    const jitterX = (pseudo(91.2) - 0.5) * (progress < 0.75 ? 24 : 8);
    const jitterY = (pseudo(47.8) - 0.5) * (progress < 0.75 ? 12 : 4);
    ctx.save();
    ctx.translate(SCREEN_W * 0.5 + jitterX, SCREEN_H * 0.5 + jitterY);
    ctx.textAlign = 'center';

    const title = progress < 0.78 ? 'KERNEL_CHIP_PANIC' : 'REBOOTING DISPLAY...';
    const sub = progress < 0.78 ? 'SEGFAULT AT 60° WEDGE  •  IMPACT DETECTED' : 'recovery complete — back to par 3';

    // Dark warning backing strip
    ctx.fillStyle = 'rgba(12, 16, 22, 0.88)';
    drawRoundRect(ctx, -370, -108, 740, 214, 18);
    ctx.fill();
    ctx.strokeStyle = progress < 0.78 ? '#FF4D6D' : '#58F5A6';
    ctx.lineWidth = 4;
    ctx.stroke();

    // RGB offset headline
    ctx.font = '900 54px "JetBrains Mono", monospace';
    ctx.fillStyle = '#FF3B6B';
    ctx.fillText(title, -6, -12);
    ctx.fillStyle = '#2EF2E2';
    ctx.fillText(title, 6, -10);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(title, 0, -11);

    ctx.font = '700 22px "JetBrains Mono", monospace';
    ctx.fillStyle = progress < 0.78 ? '#FFE066' : '#8EEBA5';
    ctx.fillText(sub, 0, 42);

    ctx.font = '600 18px "JetBrains Mono", monospace';
    ctx.fillStyle = '#A8E5DC';
    ctx.fillText('WHOOPS! NICE SHOT — CODE REVIEW PASSED', 0, 82);

    ctx.restore();
    ctx.textAlign = 'left';
  };

  const renderScreen = (elapsed: number): void => {
    hitRegions.length = 0;
    if (glitchTimer > 0) {
      const progress = 1 - glitchTimer / GLITCH_DURATION;
      drawGlitchOverlay(progress, elapsed);
      screenTex.needsUpdate = true;
      lastDrawTime = elapsed;
      dirty = false;
      return;
    }

    drawWindowChrome(currentTab, elapsed);
    if (deployTimer > 0) {
      const progress = 1 - deployTimer / DEPLOY_DURATION;
      drawDeployOverlay(progress, elapsed);
    } else if (currentTab === 'about') {
      drawAboutTab(elapsed);
    } else if (currentTab === 'projects') {
      drawProjectsTab(elapsed);
    } else if (currentTab === 'stack') {
      drawStackTab(elapsed);
    } else {
      drawTerminalTab(elapsed);
    }
    screenTex.needsUpdate = true;
    lastDrawTime = elapsed;
    dirty = false;
  };

  // Paint initial frame immediately so screen is crisp & alive on frame 0
  renderScreen(0);

  const triggerClickAnimation = (): void => {
    // Springy welcome bounce on the lid + full Deploy animation
    lidSpringVel += 2.6;
    deployTimer = DEPLOY_DURATION;
    glitchTimer = 0;
    dirty = true;
  };

  const triggerFocusBounce = (): void => {
    // Quick friendly lid bounce without covering the browser with the deploy overlay
    lidSpringVel += 2.0;
    deployTimer = 0;
    dirty = true;
  };

  const triggerGlitch = (): void => {
    // Impact jolt backwards + RGB CRT glitch sequence
    lidSpringVel -= 3.4;
    glitchTimer = GLITCH_DURATION;
    dirty = true;
  };

  const setScreenTab = (tab: LaptopTab): void => {
    if (tab === 'terminal') {
      deployTimer = 0;
    }
    if (currentTab === tab && deployTimer <= 0) return;
    currentTab = tab;
    dirty = true;
  };

  const setTerminalView = (view: LaptopTerminalView): void => {
    terminalView = view;
    dirty = true;
  };

  const setWindLabel = (label: string): void => {
    if (windLabel === label) return;
    windLabel = label;
    if (currentTab === 'terminal') {
      dirty = true;
    }
  };

  const setMobileLayout = (mobile: boolean): void => {
    if (mobileLayout === mobile) return;
    mobileLayout = mobile;
    dirty = true;
  };

  const setScreenHoverUV = (u: number, v: number): ScreenAction | null => {
    const region = findRegionAtUV(u, v);
    const nextId = region?.id ?? null;
    if (nextId !== hoveredRegionId) {
      hoveredRegionId = nextId;
      dirty = true;
    }
    return region?.action ?? null;
  };

  const clearScreenHover = (): void => {
    if (hoveredRegionId !== null) {
      hoveredRegionId = null;
      dirty = true;
    }
  };

  const hitTestScreenUV = (u: number, v: number): ScreenAction | null => {
    return findRegionAtUV(u, v)?.action ?? null;
  };

  const getScreenCameraPose = (
    camera: THREE.PerspectiveCamera,
    outPos: THREE.Vector3,
    outTarget: THREE.Vector3
  ): void => {
    // Exact resting world-space screen center & outward normal (no spring/breath jitter)
    const hingeY = deskTopY + 0.035 + baseHeight + 0.02;
    const hingeZ = -0.02 - laptopD * 0.5 + 0.09;
    const screenOffsetY = lidHeight * 0.5 - 0.015;
    const screenOffsetZ = 0.082;

    const tiltCos = Math.cos(baseTiltX);
    const tiltSin = Math.sin(baseTiltX);
    const localY = hingeY + screenOffsetY * tiltCos - screenOffsetZ * tiltSin;
    const localZ = hingeZ + screenOffsetY * tiltSin + screenOffsetZ * tiltCos;

    const localNy = -tiltSin;
    const localNz = tiltCos;

    const rotCos = Math.cos(LAPTOP_POS.rotationY);
    const rotSin = Math.sin(LAPTOP_POS.rotationY);

    const cx = LAPTOP_POS.x + localZ * rotSin;
    const cy = groundY + localY;
    const cz = LAPTOP_POS.z + localZ * rotCos;

    const nx = localNz * rotSin;
    const ny = localNy;
    const nz = localNz * rotCos;

    const localUy = tiltCos;
    const localUz = tiltSin;
    const ux = localUz * rotSin;
    const uy = localUy;
    const uz = localUz * rotCos;

    const screenW = laptopW - 0.34;
    const screenH = lidHeight - 0.38;
    const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
    const tanH = tanV * Math.max(0.4, camera.aspect);

    const isMobileView = mobileLayout || camera.aspect < 0.85;
    if (!isMobileView) {
      const fillV = 0.74;
      const fillH = 0.92;
      const distH = (screenH * 0.5) / (tanV * fillV);
      const distW = (screenW * 0.5) / (tanH * fillH);
      const dist = Math.max(distH, distW);

      outTarget.set(cx, cy - 0.08, cz);
      outPos.set(cx + nx * dist, cy + ny * dist, cz + nz * dist);
      return;
    }

    const fillV = 0.72;
    const fillH = 0.99;
    const distH = (screenH * 0.5) / (tanV * fillV);
    const distW = (screenW * 0.5) / (tanH * fillH);
    const dist = Math.max(distH, distW);

    const halfFrustumH = dist * tanV;
    const screenVpH = screenH / (2 * halfFrustumH);
    const desiredTop = 0.115;
    const maxTop = Math.max(0.05, 0.46 - screenVpH * 0.5);
    const topFrac = Math.min(desiredTop, maxTop);
    const targetCenterVpY = topFrac + screenVpH * 0.5;
    const ndcY = 1 - 2 * targetCenterVpY;
    const shiftDown = ndcY * halfFrustumH;

    outTarget.set(cx - ux * shiftDown, cy - uy * shiftDown, cz - uz * shiftDown);
    outPos.set(
      cx + nx * dist - ux * shiftDown,
      cy + ny * dist - uy * shiftDown,
      cz + nz * dist - uz * shiftDown
    );
  };

  const setHighlight = (active: boolean): void => {
    highlightTarget = active ? 1 : 0;
  };

  const update = (
    dt: number,
    elapsed: number,
    isFocused = false,
    pauseRedraw = false,
    showHints = true
  ): void => {
    const clampedDt = Math.min(dt, 0.05);

    // Pulsing 3D glow outline around MacBook base & lid (Free Look mode only!)
    highlightCurrent += (highlightTarget - highlightCurrent) * Math.min(1, clampedDt * 10);
    const pulse = updateGlowOutlineRig(glowRig, elapsed, 0.9, 3.0, showHints && !isFocused, highlightCurrent);
    glowRimMat.opacity =
      showHints && !isFocused
        ? Math.max(0.18 + 0.52 * pulse, highlightCurrent * 0.72)
        : 0.20;

    // Damped spring animation for lid welcome bounce
    const stiffness = 120;
    const damping = 12;
    const springAcc = -stiffness * lidSpringAngle - damping * lidSpringVel;
    lidSpringVel += springAcc * clampedDt;
    lidSpringAngle += lidSpringVel * clampedDt;
    // Gentle idle breathing only at sub-degree scale so it feels alive
    const idleBreath = Math.sin(elapsed * 1.4) * 0.008;
    hingeGroup.rotation.x = baseTiltX + lidSpringAngle + idleBreath;

    // Advance deploy or impact glitch animation
    if (glitchTimer > 0) {
      glitchTimer = Math.max(0, glitchTimer - clampedDt);
      if (glitchTimer === 0) dirty = true;
    }
    if (deployTimer > 0) {
      deployTimer = Math.max(0, deployTimer - clampedDt);
      if (deployTimer === 0) dirty = true;
    }

    // Glitch always animates live even during golf-flight; otherwise smart redraw throttle
    if (glitchTimer > 0) {
      if (dirty || elapsed - lastDrawTime >= 1 / 20) {
        renderScreen(elapsed);
      }
    } else if (!pauseRedraw) {
      if (isFocused) {
        const minInterval = deployTimer > 0 ? 1 / 15 : currentTab === 'terminal' ? 0.22 : 1 / 6;
        if (dirty || elapsed - lastDrawTime >= minInterval) {
          renderScreen(elapsed);
        }
      } else {
        const minInterval = deployTimer > 0 ? 1 / 15 : 0.85;
        if (dirty || elapsed - lastDrawTime >= minInterval) {
          renderScreen(elapsed);
        }
      }
    }
  };

  return {
    group,
    screenMesh,
    triggerClickAnimation,
    triggerFocusBounce,
    triggerGlitch,
    setScreenTab,
    setTerminalView,
    setWindLabel,
    setMobileLayout,
    setScreenHoverUV,
    clearScreenHover,
    hitTestScreenUV,
    getScreenCameraPose,
    setHighlight,
    update,
  };
}
