import * as THREE from 'three';
import type { SurfaceType } from '../types/game';
import { getTerrainHeight, getTerrainNormal } from '../world/terrainMath';
import { createToonMaterial } from '../world/toonMaterials';

const MAX_SPHERES = 320;
const MAX_CONFETTI = 96;
const MAX_RINGS = 8;
const MAX_HEARTS = 18;
const MAX_AIM_DOTS = 34;
const MAX_TRAIL_BEADS = 40;

interface SphereParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  startScale: number;
  endScale: number;
  gravity: number;
  drag: number;
}

interface ConfettiParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  age: number;
  life: number;
  scale: number;
}

interface RingParticle {
  active: boolean;
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  age: number;
  life: number;
  startScale: number;
  endScale: number;
  startOpacity: number;
}

interface HeartParticle {
  active: boolean;
  sprite: THREE.Sprite;
  material: THREE.SpriteMaterial;
  baseX: number;
  y: number;
  baseZ: number;
  vy: number;
  swayFreq: number;
  swayAmp: number;
  swayPhase: number;
  age: number;
  life: number;
  maxScale: number;
}

interface TrailBead {
  active: boolean;
  x: number;
  y: number;
  z: number;
  age: number;
  life: number;
}

function createHeartTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.translate(size / 2, size / 2 + 8);

    const drawHeartPath = () => {
      ctx.beginPath();
      ctx.moveTo(0, 32);
      ctx.bezierCurveTo(-50, 2, -52, -40, -24, -44);
      ctx.bezierCurveTo(-8, -46, 0, -32, 0, -24);
      ctx.bezierCurveTo(0, -32, 8, -46, 24, -44);
      ctx.bezierCurveTo(52, -40, 50, 2, 0, 32);
      ctx.closePath();
    };

    // Cel outline
    drawHeartPath();
    ctx.fillStyle = '#ff6b8b';
    ctx.fill();
    ctx.lineWidth = 7;
    ctx.strokeStyle = '#4a232b';
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Cute cel highlight
    ctx.beginPath();
    ctx.ellipse(-20, -22, 9, 6, -0.5, 0, Math.PI * 2);
    ctx.fillStyle = '#ffe6ee';
    ctx.fill();

    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function createShadowTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
    grad.addColorStop(0.0, 'rgba(28, 38, 32, 0.58)');
    grad.addColorStop(0.65, 'rgba(28, 38, 32, 0.32)');
    grad.addColorStop(1.0, 'rgba(28, 38, 32, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export class EffectsManager {
  private readonly root = new THREE.Group();

  // Instanced sphere particles (divots, sand, splashes, foam, sparkles, code sparks)
  private readonly sphereGeo: THREE.SphereGeometry;
  private readonly sphereMat: THREE.MeshToonMaterial;
  private readonly sphereMesh: THREE.InstancedMesh;
  private readonly spheres: SphereParticle[] = [];
  private sphereCursor = 0;

  // Instanced confetti quads
  private readonly confettiGeo: THREE.PlaneGeometry;
  private readonly confettiMat: THREE.MeshBasicMaterial;
  private readonly confettiMesh: THREE.InstancedMesh;
  private readonly confetti: ConfettiParticle[] = [];
  private confettiCursor = 0;

  // Expanding rings (water/coffee ripples, green chime pulse)
  private readonly ringGeo: THREE.RingGeometry;
  private readonly rings: RingParticle[] = [];
  private ringCursor = 0;

  // Rising billboard hearts (coffee splash delight!)
  private readonly heartTex: THREE.CanvasTexture;
  private readonly hearts: HeartParticle[] = [];
  private heartCursor = 0;

  // BotW dotted parabolic aim arc + pulsing target ring
  private readonly aimDotGeo: THREE.SphereGeometry;
  private readonly aimDotMat: THREE.MeshBasicMaterial;
  private readonly aimDotsMesh: THREE.InstancedMesh;
  private readonly aimTargetGroup = new THREE.Group();
  private readonly aimRingGeo: THREE.RingGeometry;
  private readonly aimRingMat: THREE.MeshBasicMaterial;
  private readonly aimRingMesh: THREE.Mesh;
  private readonly aimCenterGeo: THREE.CircleGeometry;
  private readonly aimCenterMat: THREE.MeshBasicMaterial;
  private readonly aimCenterMesh: THREE.Mesh;
  private aimVisible = false;
  private aimDotCount = 0;
  private readonly aimDotPositions: THREE.Vector3[] = [];

  // Flight trail beads
  private readonly trailGeo: THREE.SphereGeometry;
  private readonly trailMat: THREE.MeshBasicMaterial;
  private readonly trailMesh: THREE.InstancedMesh;
  private readonly trailBeads: TrailBead[] = [];
  private trailCursor = 0;

  // Grounded blob shadow
  private readonly shadowTex: THREE.CanvasTexture;
  private readonly shadowGeo: THREE.PlaneGeometry;
  private readonly shadowMat: THREE.MeshBasicMaterial;
  private readonly shadowMesh: THREE.Mesh;

  // Sustained multi-wave Coffee Volcano emitter
  private volcanoEmitterTimer = 0;
  private volcanoEmitAccum = 0;
  private readonly volcanoOrigin = new THREE.Vector3();

  // Shared reusable scratch math objects (zero allocations in hot loops)
  private readonly _dummyPos = new THREE.Vector3();
  private readonly _dummyQuat = new THREE.Quaternion();
  private readonly _dummyEuler = new THREE.Euler();
  private readonly _dummyScale = new THREE.Vector3();
  private readonly _dummyMat4 = new THREE.Matrix4();
  private readonly _dummyColor = new THREE.Color();
  private readonly _upVec = new THREE.Vector3(0, 1, 0);
  private readonly _normalVec = new THREE.Vector3(0, 1, 0);
  private readonly _normalRaw = { x: 0, y: 1, z: 0 };

  // Joyful cel-shaded palette constants
  private static readonly TURF_COLORS = [0x4c9a3e, 0x62b548, 0x3b7d31, 0x7bc950];
  private static readonly SAND_COLORS = [0xf2d492, 0xe8c071, 0xf7e4b2];
  private static readonly WATER_COLORS = [0x3dd5e8, 0x8ef0fa, 0xffffff, 0x26b4cf];
  private static readonly COFFEE_COLORS = [0x5c3621, 0x7a4829, 0xf2dfc4, 0xd4b086];
  private static readonly ESPRESSO_COLORS = [0x3d1e0d, 0x582c14, 0x733d1e, 0x9b5d32];
  private static readonly FROTH_COLORS = [0xfffbf0, 0xf7e8cb, 0xecd3ab, 0xd9a870];
  private static readonly CONFETTI_COLORS = [0xff6f61, 0xffd166, 0x2ec4b6, 0x52b788, 0xfff5e4, 0xff8fab];
  private static readonly SPARKLE_COLORS = [0xffe066, 0xfff8d6, 0x72efdd, 0xb8f2a2];
  private static readonly CODE_COLORS = [0x2ec4b6, 0xffd166, 0x7bf1a8, 0xffffff];

  constructor(scene: THREE.Scene) {
    this.root.name = 'golf_effects';
    scene.add(this.root);

    // 1. Pooled spheres
    this.sphereGeo = new THREE.SphereGeometry(1, 7, 6);
    this.sphereMat = createToonMaterial(0xffffff, { steps: 3 });
    this.sphereMesh = new THREE.InstancedMesh(this.sphereGeo, this.sphereMat, MAX_SPHERES);
    this.sphereMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.sphereMesh.frustumCulled = false;
    this.root.add(this.sphereMesh);

    this._dummyMat4.makeScale(0, 0, 0);
    for (let i = 0; i < MAX_SPHERES; i++) {
      this.spheres.push({
        active: false,
        x: 0,
        y: -100,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        life: 1,
        startScale: 0.1,
        endScale: 0,
        gravity: 12,
        drag: 1.5,
      });
      this.sphereMesh.setMatrixAt(i, this._dummyMat4);
      this.sphereMesh.setColorAt(i, this._dummyColor.setHex(0xffffff));
    }
    this.sphereMesh.instanceMatrix.needsUpdate = true;
    if (this.sphereMesh.instanceColor) this.sphereMesh.instanceColor.needsUpdate = true;

    // 2. Pooled confetti quads
    this.confettiGeo = new THREE.PlaneGeometry(0.18, 0.11);
    this.confettiMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      side: THREE.DoubleSide,
    });
    this.confettiMesh = new THREE.InstancedMesh(this.confettiGeo, this.confettiMat, MAX_CONFETTI);
    this.confettiMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.confettiMesh.frustumCulled = false;
    this.root.add(this.confettiMesh);

    for (let i = 0; i < MAX_CONFETTI; i++) {
      this.confetti.push({
        active: false,
        x: 0,
        y: -100,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        rx: 0,
        ry: 0,
        rz: 0,
        vrx: 0,
        vry: 0,
        vrz: 0,
        age: 0,
        life: 2,
        scale: 1,
      });
      this.confettiMesh.setMatrixAt(i, this._dummyMat4);
      this.confettiMesh.setColorAt(
        i,
        this._dummyColor.setHex(EffectsManager.CONFETTI_COLORS[i % EffectsManager.CONFETTI_COLORS.length])
      );
    }
    this.confettiMesh.instanceMatrix.needsUpdate = true;
    if (this.confettiMesh.instanceColor) this.confettiMesh.instanceColor.needsUpdate = true;

    // 3. Expanding rings
    this.ringGeo = new THREE.RingGeometry(0.72, 1.0, 28);
    this.ringGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < MAX_RINGS; i++) {
      const material = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.ringGeo, material);
      mesh.visible = false;
      this.root.add(mesh);
      this.rings.push({
        active: false,
        mesh,
        material,
        age: 0,
        life: 0.7,
        startScale: 0.2,
        endScale: 2.0,
        startOpacity: 0.85,
      });
    }

    // 4. Rising billboard heart sprites
    this.heartTex = createHeartTexture();
    for (let i = 0; i < MAX_HEARTS; i++) {
      const material = new THREE.SpriteMaterial({
        map: this.heartTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(material);
      sprite.visible = false;
      this.root.add(sprite);
      this.hearts.push({
        active: false,
        sprite,
        material,
        baseX: 0,
        y: 0,
        baseZ: 0,
        vy: 1.5,
        swayFreq: 3.0,
        swayAmp: 0.25,
        swayPhase: 0,
        age: 0,
        life: 1.8,
        maxScale: 0.7,
      });
    }

    // 5. BotW dotted parabolic aim arc
    this.aimDotGeo = new THREE.SphereGeometry(0.14, 10, 8);
    this.aimDotMat = new THREE.MeshBasicMaterial({
      color: 0xfff6d1,
      transparent: true,
      opacity: 0.94,
    });
    this.aimDotsMesh = new THREE.InstancedMesh(this.aimDotGeo, this.aimDotMat, MAX_AIM_DOTS);
    this.aimDotsMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.aimDotsMesh.frustumCulled = false;
    this.aimDotsMesh.visible = false;
    this.root.add(this.aimDotsMesh);

    for (let i = 0; i < MAX_AIM_DOTS; i++) {
      this.aimDotPositions.push(new THREE.Vector3());
      this.aimDotsMesh.setMatrixAt(i, this._dummyMat4);
      this.aimDotsMesh.setColorAt(i, this._dummyColor.setHex(0xfff6d1));
    }
    this.aimDotsMesh.instanceMatrix.needsUpdate = true;
    if (this.aimDotsMesh.instanceColor) this.aimDotsMesh.instanceColor.needsUpdate = true;

    this.aimRingGeo = new THREE.RingGeometry(0.55, 0.78, 32);
    this.aimRingGeo.rotateX(-Math.PI / 2);
    this.aimRingMat = new THREE.MeshBasicMaterial({
      color: 0xffe066,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.aimRingMesh = new THREE.Mesh(this.aimRingGeo, this.aimRingMat);

    this.aimCenterGeo = new THREE.CircleGeometry(0.16, 16);
    this.aimCenterGeo.rotateX(-Math.PI / 2);
    this.aimCenterMat = new THREE.MeshBasicMaterial({
      color: 0xfff8e1,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.aimCenterMesh = new THREE.Mesh(this.aimCenterGeo, this.aimCenterMat);
    this.aimCenterMesh.position.y = 0.01;

    this.aimTargetGroup.add(this.aimRingMesh);
    this.aimTargetGroup.add(this.aimCenterMesh);
    this.aimTargetGroup.visible = false;
    this.root.add(this.aimTargetGroup);

    // 6. Ball flight trail beads
    this.trailGeo = new THREE.SphereGeometry(0.085, 7, 5);
    this.trailMat = new THREE.MeshBasicMaterial({
      color: 0xfffbe8,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    this.trailMesh = new THREE.InstancedMesh(this.trailGeo, this.trailMat, MAX_TRAIL_BEADS);
    this.trailMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.trailMesh.frustumCulled = false;
    this.root.add(this.trailMesh);

    for (let i = 0; i < MAX_TRAIL_BEADS; i++) {
      this.trailBeads.push({
        active: false,
        x: 0,
        y: -100,
        z: 0,
        age: 0,
        life: 0.65,
      });
      this.trailMesh.setMatrixAt(i, this._dummyMat4);
    }
    this.trailMesh.instanceMatrix.needsUpdate = true;

    // 7. Grounded blob shadow
    this.shadowTex = createShadowTexture();
    this.shadowGeo = new THREE.PlaneGeometry(0.75, 0.75);
    this.shadowGeo.rotateX(-Math.PI / 2);
    this.shadowMat = new THREE.MeshBasicMaterial({
      map: this.shadowTex,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
    });
    this.shadowMesh = new THREE.Mesh(this.shadowGeo, this.shadowMat);
    this.shadowMesh.visible = false;
    this.root.add(this.shadowMesh);
  }

  private spawnSphere(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    colorHex: number,
    startScale: number,
    endScale: number,
    life: number,
    gravity: number,
    drag: number
  ): void {
    const idx = this.sphereCursor;
    this.sphereCursor = (this.sphereCursor + 1) % MAX_SPHERES;
    const p = this.spheres[idx];
    p.active = true;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.age = 0;
    p.life = life;
    p.startScale = startScale;
    p.endScale = endScale;
    p.gravity = gravity;
    p.drag = drag;
    this._dummyColor.setHex(colorHex);
    this.sphereMesh.setColorAt(idx, this._dummyColor);
    if (this.sphereMesh.instanceColor) {
      this.sphereMesh.instanceColor.needsUpdate = true;
    }
  }

  private spawnRing(
    x: number,
    y: number,
    z: number,
    colorHex: number,
    startScale: number,
    endScale: number,
    life: number,
    startOpacity = 0.85
  ): void {
    const idx = this.ringCursor;
    this.ringCursor = (this.ringCursor + 1) % MAX_RINGS;
    const r = this.rings[idx];
    r.active = true;
    r.age = 0;
    r.life = life;
    r.startScale = startScale;
    r.endScale = endScale;
    r.startOpacity = startOpacity;
    r.material.color.setHex(colorHex);
    r.material.opacity = startOpacity;
    r.mesh.position.set(x, y, z);
    r.mesh.scale.setScalar(startScale);
    r.mesh.visible = true;
  }

  private spawnHeart(x: number, y: number, z: number, scaleMult = 1): void {
    const idx = this.heartCursor;
    this.heartCursor = (this.heartCursor + 1) % MAX_HEARTS;
    const h = this.hearts[idx];
    h.active = true;
    h.baseX = x;
    h.y = y;
    h.baseZ = z;
    h.vy = 1.45 + Math.random() * 0.85;
    h.swayFreq = 2.6 + Math.random() * 1.6;
    h.swayAmp = 0.22 + Math.random() * 0.2;
    h.swayPhase = Math.random() * Math.PI * 2;
    h.age = 0;
    h.life = 1.65 + Math.random() * 0.65;
    h.maxScale = (0.55 + Math.random() * 0.3) * scaleMult;
    h.material.opacity = 1;
    h.sprite.position.set(x, y, z);
    h.sprite.scale.setScalar(0.01);
    h.sprite.visible = true;
  }

  public spawnDivot(pos: THREE.Vector3): void {
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 1.4 + Math.random() * 2.8;
      const col = EffectsManager.TURF_COLORS[i % EffectsManager.TURF_COLORS.length];
      this.spawnSphere(
        pos.x + (Math.random() - 0.5) * 0.2,
        pos.y + 0.08,
        pos.z + (Math.random() - 0.5) * 0.2,
        Math.cos(a) * spd,
        2.6 + Math.random() * 3.0,
        Math.sin(a) * spd,
        col,
        0.09 + Math.random() * 0.05,
        0.01,
        0.48 + Math.random() * 0.25,
        14.0,
        1.2
      );
    }
  }

  public spawnSandPuff(pos: THREE.Vector3): void {
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 0.8 + Math.random() * 2.6;
      const col = EffectsManager.SAND_COLORS[i % EffectsManager.SAND_COLORS.length];
      this.spawnSphere(
        pos.x + (Math.random() - 0.5) * 0.32,
        pos.y + 0.1,
        pos.z + (Math.random() - 0.5) * 0.32,
        Math.cos(a) * spd,
        1.4 + Math.random() * 2.5,
        Math.sin(a) * spd,
        col,
        0.16 + Math.random() * 0.12,
        0.38 + Math.random() * 0.18,
        0.55 + Math.random() * 0.35,
        5.5,
        2.8
      );
    }
  }

  public spawnWaterSplash(pos: THREE.Vector3): void {
    this.spawnRing(pos.x, pos.y + 0.06, pos.z, 0xffffff, 0.35, 3.4, 0.85, 0.9);
    this.spawnRing(pos.x, pos.y + 0.08, pos.z, 0x8ef0fa, 0.2, 2.2, 0.65, 0.85);

    for (let i = 0; i < 24; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 1.2 + Math.random() * 3.8;
      const col = EffectsManager.WATER_COLORS[i % EffectsManager.WATER_COLORS.length];
      this.spawnSphere(
        pos.x + (Math.random() - 0.5) * 0.28,
        pos.y + 0.12,
        pos.z + (Math.random() - 0.5) * 0.28,
        Math.cos(a) * spd,
        3.6 + Math.random() * 4.4,
        Math.sin(a) * spd,
        col,
        0.12 + Math.random() * 0.12,
        0.02,
        0.65 + Math.random() * 0.4,
        13.5,
        0.8
      );
    }
  }

  public spawnCoffeeSplash(pos: THREE.Vector3): void {
    this.spawnRing(pos.x, pos.y + 0.06, pos.z, 0xf2dfc4, 0.22, 1.35, 0.8, 0.92);
    this.spawnRing(pos.x, pos.y + 0.08, pos.z, 0x7a4829, 0.16, 0.95, 0.6, 0.8);

    // Rich espresso & creamy latte foam burst sized for the cylindrical mug
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 0.5 + Math.random() * 2.0;
      const col = EffectsManager.COFFEE_COLORS[i % EffectsManager.COFFEE_COLORS.length];
      this.spawnSphere(
        pos.x + (Math.random() - 0.5) * 0.24,
        pos.y + 0.08,
        pos.z + (Math.random() - 0.5) * 0.24,
        Math.cos(a) * spd,
        2.2 + Math.random() * 2.8,
        Math.sin(a) * spd,
        col,
        0.065 + Math.random() * 0.065,
        0.015,
        0.65 + Math.random() * 0.35,
        12.0,
        1.1
      );
    }

    // 6 rising floating cel hearts!
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.random() * 0.4;
      const r = 0.25 + Math.random() * 0.45;
      this.spawnHeart(
        pos.x + Math.cos(a) * r,
        pos.y + 0.38 + Math.random() * 0.4,
        pos.z + Math.sin(a) * r,
        0.68
      );
    }
  }

  public startCoffeeVolcano(pos: THREE.Vector3): void {
    this.volcanoOrigin.copy(pos);
    this.volcanoEmitterTimer = 1.45;
    this.volcanoEmitAccum = 0;

    // 3 concentric foam/crema shockwave rings scaled for the mug
    this.spawnRing(pos.x, pos.y + 0.18, pos.z, 0xfffbf0, 0.35, 2.6, 1.0, 0.96);
    this.spawnRing(pos.x, pos.y + 0.14, pos.z, 0x733d1e, 0.26, 2.1, 0.85, 0.9);
    this.spawnRing(pos.x, pos.y + 0.24, pos.z, 0xd9a870, 0.22, 1.75, 0.72, 0.85);

    // Immediate explosive initial blowout (~56 varied coffee & frothy milk particles!)
    for (let i = 0; i < 24; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 0.9 + Math.random() * 2.6;
      const col = EffectsManager.ESPRESSO_COLORS[i % EffectsManager.ESPRESSO_COLORS.length];
      this.spawnSphere(
        pos.x + Math.cos(a) * (0.12 + Math.random() * 0.42),
        pos.y + 0.18 + Math.random() * 0.30,
        pos.z + Math.sin(a) * (0.12 + Math.random() * 0.42),
        Math.cos(a) * spd,
        4.8 + Math.random() * 4.2,
        Math.sin(a) * spd,
        col,
        0.085 + Math.random() * 0.09,
        0.02,
        1.15 + Math.random() * 0.45,
        14.5,
        0.55
      );
    }

    for (let i = 0; i < 22; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 0.7 + Math.random() * 2.1;
      const col = EffectsManager.FROTH_COLORS[i % EffectsManager.FROTH_COLORS.length];
      this.spawnSphere(
        pos.x + Math.cos(a) * (0.10 + Math.random() * 0.55),
        pos.y + 0.20 + Math.random() * 0.35,
        pos.z + Math.sin(a) * (0.10 + Math.random() * 0.55),
        Math.cos(a) * spd,
        3.2 + Math.random() * 3.8,
        Math.sin(a) * spd,
        col,
        0.15 + Math.random() * 0.13,
        0.03,
        1.25 + Math.random() * 0.55,
        6.5 + Math.random() * 2.0,
        1.4
      );
    }

    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 0.6 + Math.random() * 2.8;
      const col = EffectsManager.FROTH_COLORS[(i + 2) % EffectsManager.FROTH_COLORS.length];
      this.spawnSphere(
        pos.x + (Math.random() - 0.5) * 0.5,
        pos.y + 0.28,
        pos.z + (Math.random() - 0.5) * 0.5,
        Math.cos(a) * spd,
        6.2 + Math.random() * 3.8,
        Math.sin(a) * spd,
        col,
        0.05 + Math.random() * 0.035,
        0.015,
        1.0 + Math.random() * 0.35,
        15.0,
        0.45
      );
    }

    // 10 celebratory floating pink latte hearts!
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + Math.random() * 0.35;
      const r = 0.30 + Math.random() * 0.85;
      this.spawnHeart(
        pos.x + Math.cos(a) * r,
        pos.y + 1.0 + Math.random() * 1.2,
        pos.z + Math.sin(a) * r,
        0.72
      );
    }
  }

  public spawnHoleInOneConfetti(pos: THREE.Vector3): void {
    this.spawnRing(pos.x, pos.y + 0.08, pos.z, 0xffe066, 0.25, 3.8, 0.9, 0.95);

    for (let i = 0; i < 72; i++) {
      const idx = this.confettiCursor;
      this.confettiCursor = (this.confettiCursor + 1) % MAX_CONFETTI;
      const c = this.confetti[idx];
      const a = Math.random() * Math.PI * 2;
      const spd = 1.6 + Math.random() * 4.8;
      c.active = true;
      c.x = pos.x + (Math.random() - 0.5) * 0.35;
      c.y = pos.y + 0.25 + Math.random() * 0.4;
      c.z = pos.z + (Math.random() - 0.5) * 0.35;
      c.vx = Math.cos(a) * spd;
      c.vy = 5.4 + Math.random() * 4.6;
      c.vz = Math.sin(a) * spd;
      c.rx = Math.random() * Math.PI;
      c.ry = Math.random() * Math.PI;
      c.rz = Math.random() * Math.PI;
      c.vrx = (Math.random() - 0.5) * 9.0;
      c.vry = (Math.random() - 0.5) * 9.0;
      c.vrz = (Math.random() - 0.5) * 9.0;
      c.age = 0;
      c.life = 2.0 + Math.random() * 1.1;
      c.scale = 0.85 + Math.random() * 0.65;

      this._dummyColor.setHex(EffectsManager.CONFETTI_COLORS[i % EffectsManager.CONFETTI_COLORS.length]);
      this.confettiMesh.setColorAt(idx, this._dummyColor);
    }
    if (this.confettiMesh.instanceColor) {
      this.confettiMesh.instanceColor.needsUpdate = true;
    }

    this.spawnGreenSparkles(pos);
  }

  public spawnGreenSparkles(pos: THREE.Vector3): void {
    this.spawnRing(pos.x, pos.y + 0.06, pos.z, 0xb8f2a2, 0.2, 2.0, 0.65, 0.85);
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + Math.random() * 0.2;
      const spd = 1.0 + Math.random() * 2.4;
      const col = EffectsManager.SPARKLE_COLORS[i % EffectsManager.SPARKLE_COLORS.length];
      this.spawnSphere(
        pos.x,
        pos.y + 0.25,
        pos.z,
        Math.cos(a) * spd,
        2.2 + Math.random() * 3.0,
        Math.sin(a) * spd,
        col,
        0.11 + Math.random() * 0.06,
        0.005,
        0.55 + Math.random() * 0.35,
        4.2,
        2.2
      );
    }
  }

  public spawnCodeSparks(pos: THREE.Vector3): void {
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 1.8 + Math.random() * 3.6;
      const col = EffectsManager.CODE_COLORS[i % EffectsManager.CODE_COLORS.length];
      this.spawnSphere(
        pos.x,
        pos.y,
        pos.z,
        Math.cos(a) * spd,
        1.8 + Math.random() * 3.4,
        Math.sin(a) * spd,
        col,
        0.10 + Math.random() * 0.05,
        0.005,
        0.45 + Math.random() * 0.3,
        6.8,
        2.4
      );
    }
  }

  public setAimArc(
    points: THREE.Vector3[],
    landing: THREE.Vector3,
    targetSurface: SurfaceType | 'coffee-cup'
  ): void {
    this.aimVisible = true;
    const count = Math.min(points.length, MAX_AIM_DOTS);
    this.aimDotCount = count;

    for (let i = 0; i < count; i++) {
      this.aimDotPositions[i].copy(points[i]);
    }

    let ringHex = 0xffe066;
    let dotHex = 0xfff6d1;
    if (targetSurface === 'coffee-cup') {
      ringHex = 0xff8fab;
      dotHex = 0xffe6ee;
    } else if (targetSurface === 'green') {
      ringHex = 0x7bf1a8;
      dotHex = 0xf4ffea;
    } else if (targetSurface === 'ocean') {
      ringHex = 0x48e5f5;
      dotHex = 0xdafaff;
    } else if (targetSurface === 'bunker') {
      ringHex = 0xf5b942;
      dotHex = 0xfff2cc;
    }

    this.aimRingMat.color.setHex(ringHex);
    this.aimDotMat.color.setHex(dotHex);
    this.aimDotsMesh.visible = true;
    this.aimTargetGroup.visible = true;

    // Position target ring aligned to terrain normal (except flat water/coffee)
    this.aimTargetGroup.position.set(landing.x, landing.y + 0.05, landing.z);
    if (targetSurface === 'ocean' || targetSurface === 'coffee-cup') {
      this.aimTargetGroup.quaternion.identity();
    } else {
      getTerrainNormal(landing.x, landing.z, this._normalRaw);
      this._normalVec.set(this._normalRaw.x, this._normalRaw.y, this._normalRaw.z);
      this.aimTargetGroup.quaternion.setFromUnitVectors(this._upVec, this._normalVec);
    }
  }

  public hideAimArc(): void {
    this.aimVisible = false;
    this.aimDotCount = 0;
    this.aimDotsMesh.visible = false;
    this.aimTargetGroup.visible = false;
  }

  public resetTrail(): void {
    this._dummyMat4.makeScale(0, 0, 0);
    for (let i = 0; i < MAX_TRAIL_BEADS; i++) {
      const b = this.trailBeads[i];
      b.active = false;
      b.age = 0;
      this.trailMesh.setMatrixAt(i, this._dummyMat4);
    }
    this.trailMesh.instanceMatrix.needsUpdate = true;
    this.trailCursor = 0;
  }

  public pushTrailPoint(pos: THREE.Vector3): void {
    const idx = this.trailCursor;
    this.trailCursor = (this.trailCursor + 1) % MAX_TRAIL_BEADS;
    const b = this.trailBeads[idx];
    b.active = true;
    b.x = pos.x;
    b.y = pos.y;
    b.z = pos.z;
    b.age = 0;
    b.life = 0.65;
  }

  public updateBallShadow(ballPos: THREE.Vector3, visible: boolean): void {
    if (!visible) {
      this.shadowMesh.visible = false;
      return;
    }

    const groundY = getTerrainHeight(ballPos.x, ballPos.z);
    const height = Math.max(0, ballPos.y - groundY);
    const factor = 1 / (1 + height * 0.14);

    this.shadowMesh.visible = true;
    this.shadowMesh.position.set(ballPos.x, groundY + 0.03, ballPos.z);
    this.shadowMesh.scale.setScalar(0.62 + 0.68 * (1 - factor * 0.35));
    this.shadowMat.opacity = Math.max(0.14, 0.72 * factor);

    getTerrainNormal(ballPos.x, ballPos.z, this._normalRaw);
    this._normalVec.set(this._normalRaw.x, this._normalRaw.y, this._normalRaw.z);
    this.shadowMesh.quaternion.setFromUnitVectors(this._upVec, this._normalVec);
  }

  public update(dt: number, elapsed: number): void {
    const safeDt = Math.min(Math.max(dt, 0), 0.05);

    // 0. Sustained multi-layer Coffee & Frothy Milk Volcano fountain
    if (this.volcanoEmitterTimer > 0) {
      this.volcanoEmitterTimer = Math.max(0, this.volcanoEmitterTimer - safeDt);
      this.volcanoEmitAccum += safeDt;
      const power = Math.max(0.25, Math.min(1.0, this.volcanoEmitterTimer / 1.45));
      while (this.volcanoEmitAccum >= 0.022) {
        this.volcanoEmitAccum -= 0.022;

        // 1) High-arcing dark espresso splash droplet
        const a1 = Math.random() * Math.PI * 2;
        const spd1 = (0.75 + Math.random() * 2.5) * (0.75 + power * 0.4);
        const espCol = EffectsManager.ESPRESSO_COLORS[Math.floor(Math.random() * EffectsManager.ESPRESSO_COLORS.length)];
        this.spawnSphere(
          this.volcanoOrigin.x + (Math.random() - 0.5) * 0.62,
          this.volcanoOrigin.y + 0.22 + Math.random() * 0.35,
          this.volcanoOrigin.z + (Math.random() - 0.5) * 0.62,
          Math.cos(a1) * spd1,
          (4.8 + Math.random() * 3.8) * (0.72 + power * 0.35),
          Math.sin(a1) * spd1,
          espCol,
          0.085 + Math.random() * 0.085,
          0.02,
          1.1 + Math.random() * 0.4,
          14.0,
          0.55
        );

        // 2) Fluffy frothy milk puff billowing upward & outward
        const a2 = Math.random() * Math.PI * 2;
        const spd2 = (0.55 + Math.random() * 1.9) * (0.75 + power * 0.35);
        const frothCol = EffectsManager.FROTH_COLORS[Math.floor(Math.random() * EffectsManager.FROTH_COLORS.length)];
        this.spawnSphere(
          this.volcanoOrigin.x + (Math.random() - 0.5) * 0.72,
          this.volcanoOrigin.y + 0.25 + Math.random() * 0.40,
          this.volcanoOrigin.z + (Math.random() - 0.5) * 0.72,
          Math.cos(a2) * spd2,
          (3.2 + Math.random() * 3.4) * (0.72 + power * 0.32),
          Math.sin(a2) * spd2,
          frothCol,
          0.13 + Math.random() * 0.12,
          0.03,
          1.18 + Math.random() * 0.5,
          7.2,
          1.25
        );

        // 3) Mid-arc golden crema splash blob
        if (Math.random() < 0.78) {
          const a3 = Math.random() * Math.PI * 2;
          const spd3 = 0.9 + Math.random() * 2.6;
          this.spawnSphere(
            this.volcanoOrigin.x + (Math.random() - 0.5) * 0.56,
            this.volcanoOrigin.y + 0.2,
            this.volcanoOrigin.z + (Math.random() - 0.5) * 0.56,
            Math.cos(a3) * spd3,
            4.0 + Math.random() * 3.4,
            Math.sin(a3) * spd3,
            Math.random() < 0.5 ? 0xd9a870 : 0x582c14,
            0.065 + Math.random() * 0.06,
            0.015,
            0.95 + Math.random() * 0.35,
            13.8,
            0.7
          );
        }
      }
    }

    // 1. Sphere particles
    let spheresDirty = false;
    for (let i = 0; i < MAX_SPHERES; i++) {
      const p = this.spheres[i];
      if (!p.active) continue;
      spheresDirty = true;
      p.age += safeDt;
      if (p.age >= p.life) {
        p.active = false;
        this._dummyScale.set(0, 0, 0);
        this._dummyPos.set(0, -100, 0);
        this._dummyQuat.identity();
        this._dummyMat4.compose(this._dummyPos, this._dummyQuat, this._dummyScale);
        this.sphereMesh.setMatrixAt(i, this._dummyMat4);
        continue;
      }

      const damp = Math.exp(-p.drag * safeDt);
      p.vx *= damp;
      p.vy *= damp;
      p.vz *= damp;
      p.vy -= p.gravity * safeDt;
      p.x += p.vx * safeDt;
      p.y += p.vy * safeDt;
      p.z += p.vz * safeDt;

      const t = p.age / p.life;
      const scale = p.startScale + (p.endScale - p.startScale) * t;
      this._dummyPos.set(p.x, p.y, p.z);
      this._dummyQuat.identity();
      this._dummyScale.setScalar(Math.max(0.001, scale));
      this._dummyMat4.compose(this._dummyPos, this._dummyQuat, this._dummyScale);
      this.sphereMesh.setMatrixAt(i, this._dummyMat4);
    }
    if (spheresDirty) {
      this.sphereMesh.instanceMatrix.needsUpdate = true;
    }

    // 2. Confetti
    let confettiDirty = false;
    for (let i = 0; i < MAX_CONFETTI; i++) {
      const c = this.confetti[i];
      if (!c.active) continue;
      confettiDirty = true;
      c.age += safeDt;
      if (c.age >= c.life) {
        c.active = false;
        this._dummyScale.set(0, 0, 0);
        this._dummyPos.set(0, -100, 0);
        this._dummyQuat.identity();
        this._dummyMat4.compose(this._dummyPos, this._dummyQuat, this._dummyScale);
        this.confettiMesh.setMatrixAt(i, this._dummyMat4);
        continue;
      }

      const drag = Math.exp(-2.2 * safeDt);
      c.vx *= drag;
      c.vz *= drag;
      c.vy -= 5.2 * safeDt;
      if (c.vy < -1.8) c.vy = -1.8; // Gentle fluttering terminal velocity
      c.x += (c.vx + Math.sin(elapsed * 4.5 + i) * 0.45) * safeDt;
      c.y += c.vy * safeDt;
      c.z += (c.vz + Math.cos(elapsed * 3.8 + i) * 0.45) * safeDt;
      c.rx += c.vrx * safeDt;
      c.ry += c.vry * safeDt;
      c.rz += c.vrz * safeDt;

      const fade = c.age > c.life * 0.7 ? 1 - (c.age - c.life * 0.7) / (c.life * 0.3) : 1;
      this._dummyPos.set(c.x, c.y, c.z);
      this._dummyEuler.set(c.rx, c.ry, c.rz);
      this._dummyQuat.setFromEuler(this._dummyEuler);
      this._dummyScale.setScalar(Math.max(0.001, c.scale * fade));
      this._dummyMat4.compose(this._dummyPos, this._dummyQuat, this._dummyScale);
      this.confettiMesh.setMatrixAt(i, this._dummyMat4);
    }
    if (confettiDirty) {
      this.confettiMesh.instanceMatrix.needsUpdate = true;
    }

    // 3. Expanding rings
    for (let i = 0; i < MAX_RINGS; i++) {
      const r = this.rings[i];
      if (!r.active) continue;
      r.age += safeDt;
      if (r.age >= r.life) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const t = r.age / r.life;
      const eased = 1 - Math.pow(1 - t, 2.2);
      r.mesh.scale.setScalar(r.startScale + (r.endScale - r.startScale) * eased);
      r.material.opacity = r.startOpacity * (1 - t);
    }

    // 4. Floating hearts
    for (let i = 0; i < MAX_HEARTS; i++) {
      const h = this.hearts[i];
      if (!h.active) continue;
      h.age += safeDt;
      if (h.age >= h.life) {
        h.active = false;
        h.sprite.visible = false;
        continue;
      }
      const t = h.age / h.life;
      h.y += h.vy * safeDt;
      const sway = Math.sin(h.age * h.swayFreq + h.swayPhase) * h.swayAmp;
      h.sprite.position.set(h.baseX + sway, h.y, h.baseZ + sway * 0.4);

      const pop = t < 0.18 ? t / 0.18 : 1;
      const scale = h.maxScale * (0.4 + 0.6 * pop) * (1 + t * 0.18);
      h.sprite.scale.setScalar(scale);
      h.material.opacity = t > 0.65 ? Math.max(0, 1 - (t - 0.65) / 0.35) : 1;
    }

    // 5. Animated BotW dotted aim arc
    if (this.aimVisible && this.aimDotCount > 0) {
      const invMax = this.aimDotCount > 1 ? 1 / (this.aimDotCount - 1) : 1;
      for (let i = 0; i < MAX_AIM_DOTS; i++) {
        if (i >= this.aimDotCount) {
          this._dummyScale.set(0, 0, 0);
          this._dummyPos.set(0, -100, 0);
          this._dummyQuat.identity();
          this._dummyMat4.compose(this._dummyPos, this._dummyQuat, this._dummyScale);
          this.aimDotsMesh.setMatrixAt(i, this._dummyMat4);
          continue;
        }
        const t = i * invMax;
        // Larger crisp beads near apex, tapering near tee and landing
        const archScale = 0.55 + 0.85 * Math.sin(t * Math.PI);
        const pulse = 0.9 + 0.22 * Math.sin(elapsed * 5.2 - i * 0.45);
        this._dummyPos.copy(this.aimDotPositions[i]);
        this._dummyQuat.identity();
        this._dummyScale.setScalar(archScale * pulse);
        this._dummyMat4.compose(this._dummyPos, this._dummyQuat, this._dummyScale);
        this.aimDotsMesh.setMatrixAt(i, this._dummyMat4);
      }
      this.aimDotsMesh.instanceMatrix.needsUpdate = true;

      const ringPulse = 1.0 + 0.14 * Math.sin(elapsed * 4.5);
      this.aimRingMesh.scale.setScalar(ringPulse);
      this.aimRingMat.opacity = 0.72 + 0.22 * Math.sin(elapsed * 4.5);
    }

    // 6. Ball flight trail beads
    let trailDirty = false;
    for (let i = 0; i < MAX_TRAIL_BEADS; i++) {
      const b = this.trailBeads[i];
      if (!b.active) continue;
      trailDirty = true;
      b.age += safeDt;
      if (b.age >= b.life) {
        b.active = false;
        this._dummyScale.set(0, 0, 0);
        this._dummyPos.set(0, -100, 0);
        this._dummyQuat.identity();
        this._dummyMat4.compose(this._dummyPos, this._dummyQuat, this._dummyScale);
        this.trailMesh.setMatrixAt(i, this._dummyMat4);
        continue;
      }
      const fade = 1 - b.age / b.life;
      this._dummyPos.set(b.x, b.y, b.z);
      this._dummyQuat.identity();
      this._dummyScale.setScalar(Math.max(0.01, fade));
      this._dummyMat4.compose(this._dummyPos, this._dummyQuat, this._dummyScale);
      this.trailMesh.setMatrixAt(i, this._dummyMat4);
    }
    if (trailDirty) {
      this.trailMesh.instanceMatrix.needsUpdate = true;
    }
  }

  public dispose(): void {
    this.sphereGeo.dispose();
    this.sphereMat.dispose();
    this.confettiGeo.dispose();
    this.confettiMat.dispose();
    this.ringGeo.dispose();
    for (const r of this.rings) r.material.dispose();
    this.heartTex.dispose();
    for (const h of this.hearts) h.material.dispose();
    this.aimDotGeo.dispose();
    this.aimDotMat.dispose();
    this.aimRingGeo.dispose();
    this.aimRingMat.dispose();
    this.aimCenterGeo.dispose();
    this.aimCenterMat.dispose();
    this.trailGeo.dispose();
    this.trailMat.dispose();
    this.shadowTex.dispose();
    this.shadowGeo.dispose();
    this.shadowMat.dispose();
    this.root.removeFromParent();
  }
}
