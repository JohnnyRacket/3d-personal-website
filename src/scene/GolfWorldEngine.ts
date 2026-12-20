import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { soundEngine } from '../audio/soundEngine';
import { loadPersistedProgress, savePersistedProgress } from '../config/secrets';
import { EffectsManager } from '../golf/effects';
import {
  GolfBallPhysics,
  MAX_POWER,
  computeTrajectoryPreview,
  type PhysicsCallbacks,
} from '../golf/physics';
import type {
  GameMode,
  GameStateSnapshot,
  InteractableId,
  LaptopTab,
  LaptopTerminalView,
  SecretId,
  ShotOutcome,
  SurfaceType,
  TimeOfDay,
  WindLevel,
  WindState,
  WorldActions,
} from '../types/game';
import { createBeachArea, type BeachHandle } from '../world/createBeach';
import { createCoffeeCup, type CoffeeCupHandle } from '../world/createCoffeeCup';
import { createGolfer, type GolferHandle } from '../world/createGolfer';
import { createLaptop, type LaptopHandle } from '../world/createLaptop';
import { createTerrainWorld, type TerrainWorldHandle } from '../world/createTerrain';
import {
  TOTORO_POS,
  createTotoroStatue,
  type TotoroStatueHandle,
} from '../world/createTotoroStatue';
import { createSandworm, type SandwormHandle } from '../world/createSandworm';
import { createShark, type SharkHandle } from '../world/createShark';
import { createZukoCave, type ZukoCaveHandle } from '../world/createZukoCave';
import {
  BALL_RADIUS,
  COFFEE_CUP,
  HOLE_POS,
  LAPTOP_POS,
  SURFBOARD_POS,
  TEE_POS,
  ZUKO_CAVE,
  getDistanceToPin,
  getSurfaceType,
  getTerrainHeight,
} from '../world/terrainMath';
import { addInkOutline, createToonMaterial } from '../world/toonMaterials';

export interface GolfWorldDebugHandle {
  enterGolfMode: () => void;
  exitGolfMode: () => void;
  setAimAngle: (rad: number) => void;
  aimAtLandmark: (target: 'pin' | 'coffee' | 'beach') => void;
  fireShot: (power: number) => void;
  triggerLaptopGlitch: () => void;
  clickLandmark: (id: 'laptop' | 'coffee' | 'surfboard' | 'flag' | 'totoro' | 'zuko') => void;
  setCamera: (pos: [number, number, number], target: [number, number, number]) => void;
  resetCamera: () => void;
  teeUpAgain: () => void;
  toggleTimeOfDay: () => void;
  toggleWind: () => void;
  setWindLevel: (level: WindLevel) => void;
  getState: () => GameStateSnapshot;
  getBallPosition: () => [number, number, number];
}

declare global {
  interface Window {
    __golfWorld?: GolfWorldDebugHandle;
  }
}

const CLICK_DRAG_THRESHOLD_PX = 8;
const TOUCH_CLICK_DRAG_THRESHOLD_PX = 15;
const AIM_DRAG_SENSITIVITY = 0.0065;
const TOUCH_AIM_DRAG_SENSITIVITY = 0.0105;
const BALL_OFFSET_RIGHT = 0.74;
const BALL_OFFSET_FORWARD = 0.28;
const CHARGE_MIN_POWER = 0.15;
const CHARGE_PHASE_SPEED = 1.85; // Smooth, easy-to-time ~1.7s rise (full bounce cycle ~3.4s)
const HOVER_RAYCAST_THROTTLE_MS = 40;
const FOLLOW_THROUGH_DURATION = 0.72;
const SWING_IMPACT_DELAY = 0.22; // Crisp downswing whip before club meets ball!
const TRAIL_INTERVAL = 0.026;
const STATE_THROTTLE_MS = 38; // ~26Hz during charging / flight

const HERO_CAM_POS = new THREE.Vector3(22.5, 22.0, 38.5);
const HERO_CAM_TARGET = new THREE.Vector3(-0.5, 2.2, -3.5);
const HERO_CAM_MOBILE_POS = new THREE.Vector3(16.0, 41.0, 68.0);
const HERO_CAM_MOBILE_TARGET = new THREE.Vector3(-0.8, 1.2, 0.2);

const COFFEE_CAM_POS = new THREE.Vector3(-8.0, 6.2, 17.4);
const COFFEE_CAM_TARGET = new THREE.Vector3(-13.2, 3.8, 9.8);
const COFFEE_CAM_MOBILE_POS = new THREE.Vector3(-6.8, 7.2, 20.6);
const COFFEE_CAM_MOBILE_TARGET = new THREE.Vector3(-13.2, 1.3, 9.8);

const SURFBOARD_CAM_POS = new THREE.Vector3(27.8, 5.4, 11.4);
const SURFBOARD_CAM_TARGET = new THREE.Vector3(20.0, 1.0, 2.0);
const SURFBOARD_CAM_MOBILE_POS = new THREE.Vector3(30.5, 7.0, 15.2);
const SURFBOARD_CAM_MOBILE_TARGET = new THREE.Vector3(20.2, 0.7, 2.4);

const TOTORO_CAM_POS = new THREE.Vector3(-5.0, 12.6, 23.5);
const TOTORO_CAM_TARGET = new THREE.Vector3(TOTORO_POS.x, 8.8, TOTORO_POS.z);
const TOTORO_CAM_MOBILE_POS = new THREE.Vector3(2.0, 14.5, 18.0);
const TOTORO_CAM_MOBILE_TARGET = new THREE.Vector3(2.0, 4.0, 59.0);

const ZUKO_CAM_POS = new THREE.Vector3(3.4, 6.2, -19.5);
const ZUKO_CAM_TARGET = new THREE.Vector3(ZUKO_CAVE.x, 3.8, ZUKO_CAVE.z);
const ZUKO_CAM_MOBILE_POS = new THREE.Vector3(1.8, 8.2, -12.0);
const ZUKO_CAM_MOBILE_TARGET = new THREE.Vector3(0.2, 1.8, -31.2);

const AIM_CAM_DIST = 12.6;
const AIM_CAM_HEIGHT = 6.2;
const AIM_LOOK_DIST = 11.5;

const SECRET_TOAST_DURATION = 4.6;
const WIND_ACCEL_PER_MPH = 0.20;

const DAY_SUN_POS = new THREE.Vector3(33, 43, 25);
const GOLDEN_SUN_POS = new THREE.Vector3(-42, 16, -34);
const DAY_SUN_COL = new THREE.Color(0xfff4de);
const GOLDEN_SUN_COL = new THREE.Color(0xffb366);
const DAY_HEMI_SKY = new THREE.Color(0x9ce2ff);
const GOLDEN_HEMI_SKY = new THREE.Color(0xffbe8a);
const DAY_HEMI_GROUND = new THREE.Color(0x6ea64f);
const GOLDEN_HEMI_GROUND = new THREE.Color(0x5a6c44);
const DAY_FILL_COL = new THREE.Color(0xffe7c2);
const GOLDEN_FILL_COL = new THREE.Color(0x7fa6e8);
const DAY_BG_COL = new THREE.Color(0xcff0ff);
const GOLDEN_BG_COL = new THREE.Color(0xf7b982);
const DAY_FOG_COL = new THREE.Color(0xd8f1fb);
const GOLDEN_FOG_COL = new THREE.Color(0xf4b886);

function computeAdaptiveFov(aspect: number): number {
  return aspect < 1 ? Math.min(64, 42 / Math.pow(aspect, 0.44)) : 42;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function isInteractableId(value: unknown): value is InteractableId {
  return (
    value === 'golfer' ||
    value === 'laptop' ||
    value === 'coffee' ||
    value === 'surfboard' ||
    value === 'flag' ||
    value === 'totoro' ||
    value === 'zuko'
  );
}

/** Crisp dimpled golf ball CanvasTexture so the ball pops cleanly in close-ups and afar. */
function createGolfBallTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, size, size);

    const rows = 10;
    for (let r = 0; r < rows; r++) {
      const v = (r + 0.5) / rows;
      const y = v * size;
      // Fewer dimples near poles for cleaner equirectangular spacing
      const cols = Math.max(6, Math.round(20 * Math.sin(v * Math.PI)));
      const offset = (r % 2) * 0.5;
      for (let c = 0; c < cols; c++) {
        const x = ((c + offset) / cols) * size;
        const grad = ctx.createRadialGradient(x - 1, y - 1, 1, x, y, 5.2);
        grad.addColorStop(0, '#D7E2EA');
        grad.addColorStop(0.65, '#E9F0F5');
        grad.addColorStop(1, '#FFFFFF');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(x, y, 5.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

export class GolfWorldEngine {
  public readonly actions: WorldActions;

  private readonly container: HTMLElement;
  private readonly onStateChange: (snapshot: GameStateSnapshot) => void;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly sceneBgColor: THREE.Color;
  private readonly sceneFog: THREE.FogExp2;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly fillLight: THREE.DirectionalLight;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;

  private readonly terrain: TerrainWorldHandle;
  private readonly golfer: GolferHandle;
  private readonly beach: BeachHandle;
  private readonly coffeeCup: CoffeeCupHandle;
  private readonly laptop: LaptopHandle;
  private readonly totoro: TotoroStatueHandle;
  private readonly zukoCave: ZukoCaveHandle;
  private readonly sandworm: SandwormHandle;
  private readonly shark: SharkHandle;
  private readonly effects: EffectsManager;
  private readonly physics: GolfBallPhysics;

  private readonly ballGeo: THREE.SphereGeometry;
  private readonly ballTex: THREE.CanvasTexture;
  private readonly ballMat: THREE.MeshToonMaterial;
  private readonly ballMesh: THREE.Mesh;

  private readonly interactableRoots: THREE.Object3D[];
  private readonly pickTargets: THREE.Object3D[] = [];
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNDC = new THREE.Vector2();
  private lastHoverRaycastTime = 0;

  private readonly resizeObserver: ResizeObserver | null;

  // Game & UI state
  private mode: GameMode = 'explore';
  private activeLandmark: InteractableId | null = null;
  private hoveredLandmark: InteractableId | null = null;
  private laptopTab: LaptopTab = 'about';
  private muted = false;
  private bestScore: number | null = null;
  private coffeeMakes = 0;
  private holesMade = 0;
  private aimAngle = 0;
  private lastPreviewPower = 0.68;
  private chargePower = CHARGE_MIN_POWER;
  private chargePhase = 0;
  private lastOutcome: ShotOutcome | null = null;
  private hintDismissed = false;
  private hasDraggedAim = false;
  private hitLaptopThisShot = false;
  private readonly discoveredSecrets: Set<SecretId>;
  private newlyDiscoveredSecret: SecretId | null = null;
  private newSecretTimer = 0;
  private timeOfDay: TimeOfDay = 'day';
  private goldenMix = 0;
  private wind: WindState = {
    level: 'calm',
    enabled: false,
    speedMph: 0,
    directionDeg: 0,
    vx: 0,
    vz: 0,
  };
  private sceneReady = false;

  // Shot flow state
  private isChippingFromLie = false;
  private lieBallX = TEE_POS.x + BALL_OFFSET_RIGHT;
  private lieBallZ = TEE_POS.z + BALL_OFFSET_FORWARD;
  private aimArcDirty = false;
  private followThroughTimer = -1;
  private pendingSwingPower: number | null = null;
  private pendingSwingTimer = 0;
  private trailTimer = 0;
  private coffeeVolcanoDelay = -1;
  private sharkSequenceActive = false;
  private lastEmitTime = 0;
  private emitDirty = false;
  private lastFlightEmitX = 0;
  private lastFlightEmitZ = 0;

  // Camera glide / tracking state
  private cameraGlideActive = false;
  private readonly camTargetPos = new THREE.Vector3().copy(HERO_CAM_POS);
  private readonly camTargetLook = new THREE.Vector3().copy(HERO_CAM_TARGET);
  private readonly camCurrentLook = new THREE.Vector3().copy(HERO_CAM_TARGET);
  private readonly launchDir = new THREE.Vector3(0, 0, -1);

  // Pointer & drag state
  private activePointerId: number | null = null;
  private pointerDownX = 0;
  private pointerDownY = 0;
  private pointerLastX = 0;
  private pointerTravelPx = 0;
  private pointerIsMouse = false;
  private isDraggingControls = false;
  private touchStartX = 0;
  private touchStartY = 0;
  private touchMoved = false;
  private lastTapTravelPx = Infinity;

  // Timing & lifecycle
  private rafId = 0;
  private disposed = false;
  private lastFrameTime = 0;
  private elapsed = 0;

  // Pre-allocated temporary math objects (zero allocations in animate loop)
  private readonly _tmpVecA = new THREE.Vector3();
  private readonly _tmpVecB = new THREE.Vector3();
  private readonly _tmpVecC = new THREE.Vector3();
  private readonly _tmpQuat = new THREE.Quaternion();
  private readonly _tmpAxis = new THREE.Vector3();
  private readonly _prevBallPos = new THREE.Vector3();
  private readonly _holePos = new THREE.Vector3();

  private readonly physicsCallbacks: PhysicsCallbacks;

  constructor(container: HTMLElement, onStateChange: (snapshot: GameStateSnapshot) => void) {
    this.container = container;
    this.onStateChange = onStateChange;

    const width = Math.max(1, container.clientWidth || window.innerWidth);
    const height = Math.max(1, container.clientHeight || window.innerHeight);

    // 1. Renderer tuned for bright, crisp sunlit BotW cel-shading
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.setPixelRatio(this.getTargetPixelRatio(width));
    this.renderer.setSize(width, height, false);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    const canvas = this.renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.touchAction = 'none';
    container.style.cursor = 'grab';
    container.appendChild(canvas);

    // Hydrate persisted player progress & preferences
    const persisted = loadPersistedProgress();
    this.bestScore = persisted.bestScore;
    this.coffeeMakes = persisted.coffeeMakes;
    this.holesMade = persisted.holesMade;
    this.muted = persisted.muted;
    this.discoveredSecrets = new Set<SecretId>(persisted.discoveredSecrets);
    this.timeOfDay = persisted.timeOfDay;
    this.goldenMix = this.timeOfDay === 'golden' ? 1 : 0;
    soundEngine.setMuted(this.muted);

    // 2. Scene, atmospheric horizon fog & camera
    this.scene = new THREE.Scene();
    this.sceneBgColor = DAY_BG_COL.clone();
    this.scene.background = this.sceneBgColor;
    this.sceneFog = new THREE.FogExp2(DAY_FOG_COL.getHex(), 0.0036);
    this.scene.fog = this.sceneFog;

    const initAspect = width / height;
    const isPortrait = initAspect < 0.85;
    this.camera = new THREE.PerspectiveCamera(computeAdaptiveFov(initAspect), initAspect, 0.5, 420);
    this.camera.position.copy(isPortrait ? HERO_CAM_MOBILE_POS : HERO_CAM_POS);

    // 3. Sunlit coastal lighting matching sky dome sun direction (0.55, 0.72, 0.42)
    this.sunLight = new THREE.DirectionalLight(0xfff4de, 2.15);
    this.sunLight.position.copy(DAY_SUN_POS);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.left = -34;
    this.sunLight.shadow.camera.right = 34;
    this.sunLight.shadow.camera.top = 34;
    this.sunLight.shadow.camera.bottom = -34;
    this.sunLight.shadow.camera.near = 5;
    this.sunLight.shadow.camera.far = 120;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.045;
    this.scene.add(this.sunLight);

    this.hemiLight = new THREE.HemisphereLight(0x9ce2ff, 0x6ea64f, 0.88);
    this.scene.add(this.hemiLight);

    this.fillLight = new THREE.DirectionalLight(0xffe7c2, 0.28);
    this.fillLight.position.set(-24, 18, -16);
    this.fillLight.castShadow = false;
    this.scene.add(this.fillLight);

    // 4. OrbitControls
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.copy(isPortrait ? HERO_CAM_MOBILE_TARGET : HERO_CAM_TARGET);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.075;
    this.controls.maxPolarAngle = Math.PI * 0.46;
    this.controls.minPolarAngle = 0.2;
    this.controls.minDistance = 7;
    this.controls.maxDistance = 86;
    this.controls.enablePan = true;
    this.controls.panSpeed = 0.7;
    this.controls.update();

    this.controls.addEventListener('start', this.handleControlsStart);
    this.controls.addEventListener('end', this.handleControlsEnd);

    // 5. Build world modules
    this.terrain = createTerrainWorld();
    this.scene.add(this.terrain.group);

    this.golfer = createGolfer();
    this.golfer.setPosition(TEE_POS.x, TEE_POS.z);
    this.scene.add(this.golfer.group);

    this.beach = createBeachArea();
    this.scene.add(this.beach.group);

    this.coffeeCup = createCoffeeCup();
    this.scene.add(this.coffeeCup.group);

    this.laptop = createLaptop();
    this.laptop.setMobileLayout(this.isMobileLaptopLayout(width, height));
    this.scene.add(this.laptop.group);

    this.totoro = createTotoroStatue();
    this.scene.add(this.totoro.group);

    this.zukoCave = createZukoCave();
    this.scene.add(this.zukoCave.group);

    this.sandworm = createSandworm();
    this.scene.add(this.sandworm.group);

    this.shark = createShark();
    this.scene.add(this.shark.group);

    this.effects = new EffectsManager(this.scene);
    this.physics = new GolfBallPhysics();
    this.applyEnvironment();

    // 6. Crisp dimpled cel-shaded golf ball
    this.ballGeo = new THREE.SphereGeometry(BALL_RADIUS, 20, 16);
    this.ballTex = createGolfBallTexture();
    this.ballMat = createToonMaterial(0xffffff, {
      steps: 3,
      map: this.ballTex,
    });
    this.ballMesh = new THREE.Mesh(this.ballGeo, this.ballMat);
    this.ballMesh.name = 'golf_ball';
    this.ballMesh.castShadow = true;
    this.ballMesh.receiveShadow = false;
    addInkOutline(this.ballMesh, 1.07, 0x24302a);
    this.scene.add(this.ballMesh);

    this._holePos.set(HOLE_POS.x, getTerrainHeight(HOLE_POS.x, HOLE_POS.z) + 0.05, HOLE_POS.z);

    // Aim golfer cleanly toward the pin initially
    this.aimAngle = Math.atan2(HOLE_POS.x - TEE_POS.x, -(HOLE_POS.z - TEE_POS.z));
    this.golfer.setAimAngle(this.aimAngle);
    this.golfer.setPose('idle');
    this.placeBallAtGolferSpawn();
    this._prevBallPos.copy(this.physics.position);

    this.interactableRoots = [
      this.golfer.group,
      this.laptop.group,
      this.coffeeCup.group,
      this.beach.group,
      this.terrain.flagGroup,
      this.totoro.group,
      this.zukoCave.group,
    ];
    // Collect only the 5 lightweight invisible *_hitbox meshes for super-fast non-recursive picking
    for (let i = 0; i < this.interactableRoots.length; i++) {
      this.interactableRoots[i].traverse((obj) => {
        if (obj.name.endsWith('_hitbox') && isInteractableId(obj.userData.interactable)) {
          this.pickTargets.push(obj);
        }
      });
    }

    // 7. Wire physics callbacks
    this.physicsCallbacks = {
      onBounce: (surface: SurfaceType, impactSpeed: number, pos: THREE.Vector3) => {
        soundEngine.playBounce(surface, impactSpeed);
        if (surface === 'bunker' && impactSpeed > 1.2) {
          this.effects.spawnSandPuff(pos);
        } else if (surface === 'beach' && impactSpeed > 2.2) {
          this.effects.spawnSandPuff(pos);
        } else if ((surface === 'fairway' || surface === 'green' || surface === 'rough') && impactSpeed > 3.8) {
          this.effects.spawnDivot(pos);
        }
      },
      onCoffeeRim: (_pos: THREE.Vector3, _impactSpeed: number) => {
        soundEngine.playCeramicClink();
      },
      onCoffeeSplash: (pos: THREE.Vector3) => {
        this.vibrate([12, 30, 18]);
        this.coffeeCup.triggerBallSplash();
        this.effects.spawnCoffeeSplash(pos);
        soundEngine.playCoffeeVolcano();
        this.coffeeVolcanoDelay = 0.72; // erupts right after the pressurized shake!
      },
      onLaptopHit: (pos: THREE.Vector3) => {
        this.vibrate(10);
        this.hitLaptopThisShot = true;
        this.unlockSecret('bank-shot');
        this.laptop.triggerGlitch();
        this.effects.spawnCodeSparks(pos);
        soundEngine.playLaptopGlitch();
        this.emitStateImmediate();
      },
      onTotoroHit: (pos: THREE.Vector3) => {
        this.totoro.triggerHolyLight();
        soundEngine.playHolyLight();
        this.effects.spawnGreenSparkles(pos);
        this.effects.spawnHoleInOneConfetti(pos);
        // Frame the majestic heavenly light beam right over Totoro!
        this.camTargetPos.set(-6.0, 14.5, 22.0);
        this.camTargetLook.set(TOTORO_POS.x, 10.5, TOTORO_POS.z);
        this.emitStateImmediate();
      },
      onUmbrellaHit: (hitPos: THREE.Vector3) => {
        this.vibrate(10);
        this.beach.triggerUmbrellaBounce();
        soundEngine.playUmbrellaBounce();
        this.effects.spawnGreenSparkles(hitPos);
      },
      onBeachWaterIntercept: (
        catchPos: THREE.Vector3,
        timeUntilCatch: number,
        fromUmbrella: boolean
      ) => {
        this.sharkSequenceActive = true;
        this.camTargetPos.set(catchPos.x - 10.5, 8.2, catchPos.z + 12.6);
        this.camTargetLook.set(catchPos.x - 1.0, Math.max(2.0, catchPos.y + 0.35), catchPos.z);
        this.shark.triggerBeachCatch(
          catchPos,
          timeUntilCatch,
          (p) => {
            this.effects.spawnWaterSplash(p);
            soundEngine.playWaterSplash();
          },
          (p) => {
            this.ballMesh.visible = false;
            this.effects.spawnWaterSplash(p);
            soundEngine.playSharkChomp();
          },
          (p) => {
            this.effects.spawnWaterSplash(p);
            soundEngine.playWaterSplash();
          },
          () => {
            this.sharkSequenceActive = false;
            this.unlockSecret('shark-caught');
            this.mode = 'golf-result';
            this.lastOutcome = {
              type: 'shark-caught',
              title: 'Shark Snack!',
              subtitle: fromUmbrella
                ? 'Bounced off the beach umbrella straight into the sea — the coastal shark snatched it mid-air!'
                : 'A hungry coastal shark leaped straight out of the turquoise waves and snatched your ball mid-air!',
              distanceToPin: getDistanceToPin(catchPos.x, catchPos.z),
              strokes: Math.max(1, this.physics.strokeCount),
              surface: 'ocean',
              canChipFromLie: false,
            };
            this.golfer.setPose('idle');
            this.emitStateImmediate();
          }
        );
      },
      onFlagHit: (pos: THREE.Vector3) => {
        this.terrain.triggerFlagCelebration();
        this.effects.spawnGreenSparkles(pos);
        soundEngine.playCeramicClink();
      },
      onWaterSplash: (pos: THREE.Vector3) => {
        this.effects.spawnWaterSplash(pos);
        soundEngine.playWaterSplash();
      },
      onCupDrop: (_pos: THREE.Vector3) => {
        this.vibrate([12, 30, 18]);
        soundEngine.playCupDrop();
      },
      onSettle: (outcome: ShotOutcome) => {
        this.handleShotSettle(outcome);
      },
    };

    // 8. Public WorldActions API
    this.actions = {
      enterGolfMode: () => this.enterGolfMode(),
      exitGolfMode: () => this.exitGolfMode(),
      resetCamera: () => this.resetCamera(),
      toggleMute: () => this.toggleMute(),
      setAimAngleDelta: (deltaRad: number) => {
        this.hasDraggedAim = true;
        this.setAimAngle(this.aimAngle + deltaRad);
      },
      setAimAngle: (rad: number) => this.setAimAngle(rad),
      aimAtLandmark: (target: 'pin' | 'coffee' | 'beach') => this.aimAtLandmark(target),
      startCharge: () => this.startCharge(),
      releaseCharge: () => this.releaseCharge(),
      cancelCharge: () => this.cancelCharge(),
      teeUpAgain: () => this.teeUpAgain(),
      chipFromLie: () => this.chipFromLie(),
      closeLandmark: () => this.closeLandmark(),
      openLaptop: () => this.openLaptop(),
      openLandmark: (id: 'laptop' | 'coffee' | 'surfboard' | 'totoro' | 'zuko') =>
        this.openLandmark(id),
      setLaptopTab: (tab: LaptopTab) => this.setLaptopTab(tab),
      setTerminalView: (view: LaptopTerminalView) => this.laptop.setTerminalView(view),
      triggerLandmarkAnimation: (id: 'laptop' | 'coffee' | 'surfboard' | 'totoro' | 'zuko') =>
        this.triggerLandmarkAnimation(id),
      dismissHint: () => this.dismissHint(),
      toggleTimeOfDay: () => this.toggleTimeOfDay(),
      toggleWind: () => this.toggleWind(),
      setWindLevel: (level: WindLevel) => this.setWindLevel(level),
      rerollWind: () => this.rerollWind(),
      clearNewSecret: () => this.clearNewSecret(),
    };

    // 9. Attach deterministic verification hook
    window.__golfWorld = {
      enterGolfMode: () => this.enterGolfMode(),
      exitGolfMode: () => this.exitGolfMode(),
      setAimAngle: (rad: number) => this.setAimAngle(rad),
      aimAtLandmark: (target: 'pin' | 'coffee' | 'beach') => this.aimAtLandmark(target),
      fireShot: (power: number) => this.fireShot(power),
      triggerLaptopGlitch: () => {
        this.laptop.triggerGlitch();
        soundEngine.playLaptopGlitch();
        this._tmpVecA.set(LAPTOP_POS.x, 7.2, LAPTOP_POS.z);
        this.effects.spawnCodeSparks(this._tmpVecA);
      },
      clickLandmark: (id: 'laptop' | 'coffee' | 'surfboard' | 'flag' | 'totoro' | 'zuko') =>
        this.handleLandmarkClick(id),
      setCamera: (pos, target) => this.setCameraImmediate(pos, target),
      resetCamera: () => this.resetCamera(),
      teeUpAgain: () => this.teeUpAgain(),
      toggleTimeOfDay: () => this.toggleTimeOfDay(),
      toggleWind: () => this.toggleWind(),
      setWindLevel: (level: WindLevel) => this.setWindLevel(level),
      getState: () => this.buildSnapshot(),
      getBallPosition: () => [
        this.physics.position.x,
        this.physics.position.y,
        this.physics.position.z,
      ],
    };

    // 10. Event listeners & resize handling
    canvas.addEventListener('pointerdown', this.handlePointerDown);
    canvas.addEventListener('touchstart', this.handleCanvasTouchStart, { passive: true });
    canvas.addEventListener('touchmove', this.handleCanvasTouchMove, { passive: true });
    canvas.addEventListener('touchend', this.handleCanvasTouchEnd, { passive: true });
    canvas.addEventListener('click', this.handleCanvasClick);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerCancel);
    canvas.addEventListener('pointerleave', this.handlePointerLeave);
    window.addEventListener('resize', this.handleResize);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.handleResize());
      this.resizeObserver.observe(container);
    } else {
      this.resizeObserver = null;
    }

    // Emit initial state & kick off 60fps loop
    this.emitStateImmediate();
    this.lastFrameTime = performance.now();
    this.rafId = requestAnimationFrame(this.animate);
  }

  private placeBallAtGolferSpawn(): void {
    this.golfer.getBallSpawnPosition(this.aimAngle, this._tmpVecA);
    this.physics.placeAt(this._tmpVecA);
    this.ballMesh.position.copy(this._tmpVecA);
    this.ballMesh.visible = true;
    this.effects.updateBallShadow(this._tmpVecA, true);
  }

  private positionGolferForLie(bx: number, bz: number, aimAngleRad: number): void {
    const fx = Math.sin(aimAngleRad);
    const fz = -Math.cos(aimAngleRad);
    const rx = Math.cos(aimAngleRad);
    const rz = Math.sin(aimAngleRad);
    const gx = bx - rx * BALL_OFFSET_RIGHT - fx * BALL_OFFSET_FORWARD;
    const gz = bz - rz * BALL_OFFSET_RIGHT - fz * BALL_OFFSET_FORWARD;
    this.golfer.setPosition(gx, gz);
    this.golfer.setAimAngle(aimAngleRad);
  }

  private setAimAngle(rad: number): void {
    this.aimAngle = rad;
    if (this.isChippingFromLie && (this.mode === 'golf-aim' || this.mode === 'golf-charging')) {
      this.positionGolferForLie(this.lieBallX, this.lieBallZ, this.aimAngle);
    } else {
      this.golfer.setAimAngle(this.aimAngle);
      if (this.mode === 'golf-aim' || this.mode === 'golf-charging' || this.mode === 'explore') {
        this.placeBallAtGolferSpawn();
      }
    }

    if (this.mode === 'golf-aim' || this.mode === 'golf-charging') {
      this.aimArcDirty = true;
      this.markStateDirty();
    } else {
      this.emitStateImmediate();
    }
  }

  private aimAtLandmark(target: 'pin' | 'coffee' | 'beach'): void {
    if (this.mode !== 'golf-aim' && this.mode !== 'golf-charging') {
      this.enterGolfMode();
    }

    let tx: number = HOLE_POS.x;
    let tz: number = HOLE_POS.z;
    let previewPower = 0.68;

    if (target === 'coffee') {
      tx = COFFEE_CUP.x;
      tz = COFFEE_CUP.z;
      previewPower = 0.45;
    } else if (target === 'beach') {
      tx = SURFBOARD_POS.x;
      tz = SURFBOARD_POS.z;
      previewPower = 0.64;
    }

    const originX = this.isChippingFromLie ? this.lieBallX : this.golfer.group.position.x;
    const originZ = this.isChippingFromLie ? this.lieBallZ : this.golfer.group.position.z;

    if (this.isChippingFromLie) {
      const dist = Math.hypot(tx - originX, tz - originZ);
      previewPower = clamp(dist / 36.0, 0.22, 0.92);
    }

    this.lastPreviewPower = previewPower;
    const angle = Math.atan2(tx - originX, -(tz - originZ));
    this.setAimAngle(angle);
    this.aimArcDirty = true;
    this.updateAimArcPreview(this.mode === 'golf-charging' ? this.chargePower : this.lastPreviewPower);
    soundEngine.playUiTick();
    this.emitStateImmediate();
  }

  private enterGolfMode(): void {
    soundEngine.unlock();
    soundEngine.playUiTick();
    this.clearHighlights();
    this.activeLandmark = null;
    this.lastOutcome = null;
    this.hintDismissed = true;
    this.followThroughTimer = -1;

    if (!this.isChippingFromLie) {
      this.golfer.setPosition(TEE_POS.x, TEE_POS.z);
      this.aimAngle = Math.atan2(HOLE_POS.x - TEE_POS.x, -(HOLE_POS.z - TEE_POS.z));
      this.golfer.setAimAngle(this.aimAngle);
      this.lastPreviewPower = 0.68;
      this.placeBallAtGolferSpawn();
    } else {
      this.positionGolferForLie(this.lieBallX, this.lieBallZ, this.aimAngle);
    }

    this.mode = 'golf-aim';
    this.controls.enabled = false;
    this.cameraGlideActive = false;
    this.camCurrentLook.copy(this.controls.target);
    this.chargePower = CHARGE_MIN_POWER;
    this.chargePhase = 0;
    this.golfer.setPose('aim');
    this.effects.resetTrail();
    this.aimArcDirty = true;
    this.updateAimArcPreview(this.lastPreviewPower);
    this.emitStateImmediate();
  }

  private exitGolfMode(): void {
    soundEngine.playUiTick();
    this.mode = 'explore';
    this.activeLandmark = null;
    this.lastOutcome = null;
    this.isChippingFromLie = false;
    this.followThroughTimer = -1;
    this.pendingSwingPower = null;
    this.pendingSwingTimer = 0;
    this.effects.hideAimArc();
    this.effects.resetTrail();
    this.zukoCave.cancelSteal();
    this.sandworm.cancel();
    this.shark.cancelJump();
    this.sharkSequenceActive = false;
    this.physics.resetStrokes();
    this.golfer.setPosition(TEE_POS.x, TEE_POS.z);
    this.aimAngle = Math.atan2(HOLE_POS.x - TEE_POS.x, -(HOLE_POS.z - TEE_POS.z));
    this.golfer.setAimAngle(this.aimAngle);
    this.golfer.setPose('idle');
    this.placeBallAtGolferSpawn();
    this.controls.enabled = true;
    const isMob = this.camera.aspect < 0.85;
    this.glideCameraTo(
      isMob ? HERO_CAM_MOBILE_POS : HERO_CAM_POS,
      isMob ? HERO_CAM_MOBILE_TARGET : HERO_CAM_TARGET
    );
    this.emitStateImmediate();
  }

  private teeUpAgain(): void {
    soundEngine.unlock();
    soundEngine.playUiTick();
    this.isChippingFromLie = false;
    this.physics.resetStrokes();
    this.hitLaptopThisShot = false;
    this.lastOutcome = null;
    this.followThroughTimer = -1;
    this.pendingSwingPower = null;
    this.pendingSwingTimer = 0;
    this.zukoCave.cancelSteal();
    this.sandworm.cancel();
    this.shark.cancelJump();
    this.sharkSequenceActive = false;
    this.effects.resetTrail();

    this.golfer.setPosition(TEE_POS.x, TEE_POS.z);
    this.aimAngle = Math.atan2(HOLE_POS.x - TEE_POS.x, -(HOLE_POS.z - TEE_POS.z));
    this.golfer.setAimAngle(this.aimAngle);
    this.lastPreviewPower = 0.73;
    this.placeBallAtGolferSpawn();

    this.mode = 'golf-aim';
    this.activeLandmark = null;
    this.controls.enabled = false;
    this.cameraGlideActive = false;
    this.camCurrentLook.copy(this.controls.target);
    this.golfer.setPose('aim');
    this.aimArcDirty = true;
    this.updateAimArcPreview(this.lastPreviewPower);
    this.emitStateImmediate();
  }

  private chipFromLie(): void {
    if (this.physics.inCup || this.physics.inCoffee || this.physics.inWater) {
      this.teeUpAgain();
      return;
    }
    soundEngine.unlock();
    soundEngine.playUiTick();
    this.isChippingFromLie = true;
    this.lieBallX = this.physics.position.x;
    this.lieBallZ = this.physics.position.z;
    this.lastOutcome = null;
    this.hitLaptopThisShot = false;
    this.followThroughTimer = -1;
    this.effects.resetTrail();

    const angleToPin = Math.atan2(HOLE_POS.x - this.lieBallX, -(HOLE_POS.z - this.lieBallZ));
    this.aimAngle = angleToPin;
    this.positionGolferForLie(this.lieBallX, this.lieBallZ, this.aimAngle);

    const dist = getDistanceToPin(this.lieBallX, this.lieBallZ);
    this.lastPreviewPower = clamp(dist / 36.0, 0.22, 0.88);
    this.ballMesh.position.copy(this.physics.position);
    this.ballMesh.visible = true;

    this.mode = 'golf-aim';
    this.activeLandmark = null;
    this.controls.enabled = false;
    this.cameraGlideActive = false;
    this.camCurrentLook.copy(this.controls.target);
    this.golfer.setPose('aim');
    this.aimArcDirty = true;
    this.updateAimArcPreview(this.lastPreviewPower);
    this.emitStateImmediate();
  }

  private vibrate(pattern: number | number[]): void {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(pattern);
      } catch {
        // Ignore unsupported or blocked haptics
      }
    }
  }

  private getAimCameraParams(): { dist: number; height: number; lookY: number } {
    if (this.camera.aspect < 0.72) {
      return { dist: 14.2, height: 7.0, lookY: 0.2 };
    }
    if (this.container.clientHeight > 0 && this.container.clientHeight < 500) {
      return { dist: 13.6, height: 6.9, lookY: 0.25 };
    }
    return { dist: AIM_CAM_DIST, height: AIM_CAM_HEIGHT, lookY: 0.55 };
  }

  private startCharge(): void {
    if (this.mode !== 'golf-aim' || this.pendingSwingPower !== null) return;
    soundEngine.unlock();
    this.vibrate(8);
    this.mode = 'golf-charging';
    this.chargePhase = 0;
    this.chargePower = CHARGE_MIN_POWER;
    this.golfer.setPose('backswing', this.chargePower);
    this.aimArcDirty = true;
    this.emitStateImmediate();
  }

  private cancelCharge(): void {
    if (this.mode !== 'golf-charging' || this.pendingSwingPower !== null) return;
    this.mode = 'golf-aim';
    this.chargePower = CHARGE_MIN_POWER;
    this.golfer.setPose('aim');
    this.aimArcDirty = true;
    this.updateAimArcPreview(this.lastPreviewPower);
    this.emitStateImmediate();
  }

  private releaseCharge(): void {
    if (this.mode !== 'golf-charging' || this.pendingSwingPower !== null) return;
    const power = clamp(this.chargePower, CHARGE_MIN_POWER, MAX_POWER);
    this.startSwing(power);
  }

  private fireShot(power: number): void {
    soundEngine.unlock();
    if (this.pendingSwingPower !== null) return;
    if (this.mode !== 'golf-aim' && this.mode !== 'golf-charging') {
      this.enterGolfMode();
    }
    const clampedPower = clamp(power, CHARGE_MIN_POWER, MAX_POWER);
    this.chargePower = clampedPower;
    this.startSwing(clampedPower);
  }

  private startSwing(power: number): void {
    this.lastPreviewPower = power;
    this.effects.hideAimArc();
    this.effects.resetTrail();
    this.trailTimer = 0;
    this.hitLaptopThisShot = false;
    this.lastOutcome = null;

    this.launchDir.set(Math.sin(this.aimAngle), 0, -Math.cos(this.aimAngle));
    this.ballMesh.visible = true;
    this._prevBallPos.copy(this.physics.position);

    // Kick off downswing; ball launches when club meets ball at SWING_IMPACT_DELAY!
    this.pendingSwingPower = power;
    this.pendingSwingTimer = 0;
    this.followThroughTimer = 0;
    this.golfer.setPose('follow-through', 0);
    this.mode = 'golf-flight';
    this.controls.enabled = false;
    this.cameraGlideActive = false;
    this.emitStateImmediate();
  }

  private executeBallImpact(power: number): void {
    // Impact particles matching lie surface
    const lieSurface = this.physics.lastSurface;
    if (lieSurface === 'bunker' || lieSurface === 'beach') {
      this.effects.spawnSandPuff(this.physics.position);
    } else {
      this.effects.spawnDivot(this.physics.position);
    }

    this.vibrate(14);
    soundEngine.playClubHit(power);
    this.physics.launch(this.aimAngle, power, true);
    this.lastFlightEmitX = this.physics.position.x;
    this.lastFlightEmitZ = this.physics.position.z;
    this.emitStateImmediate();
  }

  private handleShotSettle(outcome: ShotOutcome): void {
    if (this.sharkSequenceActive) return;
    // Check if the ball landed past the green in Zuko's cave territory!
    const bx = this.physics.position.x;
    const bz = this.physics.position.z;
    const inZukoZone =
      outcome.surface !== 'green' &&
      outcome.surface !== 'ocean' &&
      !this.physics.inCup &&
      !this.physics.inCoffee &&
      !this.physics.inWater &&
      bz < ZUKO_CAVE.stealZoneMaxZ &&
      bz > ZUKO_CAVE.stealZoneMinZ - 2.0 &&
      Math.abs(bx - ZUKO_CAVE.x) < ZUKO_CAVE.stealZoneHalfX;

    if (inZukoZone) {
      this.followThroughTimer = -1;
      this.effects.hideAimArc();
      // Frame the grassy clearing & cave mouth so you watch Zuko sprint out and steal it!
      this.camTargetPos.set(bx * 0.45 + 6.2, this.physics.position.y + 6.0, bz + 12.2);
      this.camTargetLook.set(
        (bx + ZUKO_CAVE.x) * 0.5,
        getTerrainHeight(ZUKO_CAVE.x, ZUKO_CAVE.z) + 1.4,
        (bz + ZUKO_CAVE.z) * 0.5
      );
      soundEngine.playCatMeow(true);
      this.zukoCave.triggerStealSequence(
        this.physics.position,
        () => {
          this.ballMesh.visible = false;
          this.effects.spawnDivot(this.physics.position);
          soundEngine.playCatMeow(false);
        },
        () => {
          this.unlockSecret('zuko-stole');
          this.mode = 'golf-result';
          this.lastOutcome = {
            type: 'zuko-stole',
            title: 'Zuko Stole Your Ball!',
            subtitle:
              'Hit it past the green and the resident brown tabby sprinted out of his cave and swiped it!',
            distanceToPin: outcome.distanceToPin,
            strokes: outcome.strokes,
            surface: outcome.surface,
            canChipFromLie: false,
          };
          this.golfer.setPose('idle');
          this.emitStateImmediate();
        }
      );
      return;
    }

    if (outcome.type === 'bunker') {
      this.followThroughTimer = -1;
      this.effects.hideAimArc();
      const by = this.physics.position.y;
      this.camTargetPos.set(bx + 7.2, by + 8.0, bz + 10.6);
      this.camTargetLook.set(bx, by + 2.4, bz);
      soundEngine.playSandwormRumble();
      this.effects.spawnSandPuff(this.physics.position);
      this.sandworm.triggerSwallow(
        this.physics.position,
        () => {
          this.ballMesh.visible = false;
          this.effects.spawnSandPuff(this.physics.position);
          this.effects.spawnSandPuff(this.physics.position);
        },
        () => {
          this.unlockSecret('sandworm');
          this.mode = 'golf-result';
          this.lastOutcome = {
            type: 'sandworm',
            title: 'Swallowed by Shai-Hulud!',
            subtitle: 'Walk without rhythm — the sandworm claimed your ball for the deep desert!',
            distanceToPin: outcome.distanceToPin,
            strokes: outcome.strokes,
            surface: 'bunker',
            canChipFromLie: false,
          };
          this.golfer.setPose('idle');
          this.emitStateImmediate();
        }
      );
      return;
    }

    this.mode = 'golf-result';
    this.lastOutcome = outcome;
    this.hitLaptopThisShot = this.physics.hitLaptop;
    this.followThroughTimer = -1;
    this.effects.hideAimArc();

    if (outcome.type === 'hole-in-one' || outcome.type === 'birdie-or-in') {
      if (outcome.type === 'hole-in-one') {
        this.unlockSecret('hole-in-one');
      }
      this.golfer.setPose('celebrate');
      this.terrain.triggerFlagCelebration();
      this.effects.spawnHoleInOneConfetti(this._holePos);
      if (outcome.dunked) {
        this.effects.spawnGreenSparkles(this._holePos);
      }
      soundEngine.playHoleInOneFanfare();
      this.holesMade += 1;
      if (this.bestScore === null || outcome.strokes < this.bestScore) {
        this.bestScore = outcome.strokes;
      }
      this.persistProgress();
      const holeY = getTerrainHeight(HOLE_POS.x, HOLE_POS.z);
      this.camTargetPos.set(HOLE_POS.x + 5.8, holeY + 4.8, HOLE_POS.z + 7.2);
      this.camTargetLook.set(HOLE_POS.x, holeY + 0.9, HOLE_POS.z);
    } else if (outcome.type === 'coffee-cup') {
      this.unlockSecret('coffee-cup');
      this.golfer.setPose('celebrate');
      this.coffeeMakes += 1;
      this.persistProgress();
      const coffeeGroundY = getTerrainHeight(COFFEE_CUP.x, COFFEE_CUP.z);
      this.camTargetPos.set(COFFEE_CUP.x + 6.4, coffeeGroundY + 5.6, COFFEE_CUP.z + 6.8);
      this.camTargetLook.set(COFFEE_CUP.x, coffeeGroundY + 3.0, COFFEE_CUP.z);
    } else if (outcome.type === 'green') {
      this.effects.spawnGreenSparkles(this.physics.position);
      soundEngine.playGreenChime();
      this.golfer.setPose('celebrate');
      this.camTargetPos.set(
        this.physics.position.x + 4.8,
        this.physics.position.y + 4.2,
        this.physics.position.z + 6.8
      );
      this.camTargetLook.set(
        (this.physics.position.x + HOLE_POS.x) * 0.5,
        this.physics.position.y + 0.5,
        (this.physics.position.z + HOLE_POS.z) * 0.5
      );
    } else if (outcome.type === 'totoro-blessed') {
      this.unlockSecret('totoro-blessed');
      this.ballMesh.visible = false;
      this.golfer.setPose('celebrate');
      this.camTargetPos.set(-6.0, 14.5, 22.0);
      this.camTargetLook.set(TOTORO_POS.x, 10.5, TOTORO_POS.z);
    } else if (outcome.type === 'water') {
      this.ballMesh.visible = false;
      this.golfer.setPose('idle');
      this.camTargetPos.set(
        this.physics.position.x + 6.4,
        this.physics.position.y + 5.6,
        this.physics.position.z + 8.6
      );
      this.camTargetLook.set(this.physics.position.x, 0.3, this.physics.position.z);
    } else {
      this.golfer.setPose('idle');
      this.camTargetPos.set(
        this.physics.position.x + 5.2,
        this.physics.position.y + 4.8,
        this.physics.position.z + 7.6
      );
      this.camTargetLook.set(this.physics.position.x, this.physics.position.y + 0.4, this.physics.position.z);
    }

    this.emitStateImmediate();
  }

  private focusLandmark(id: 'laptop' | 'coffee' | 'surfboard' | 'totoro' | 'zuko'): void {
    this.clearHighlights();
    this.effects.hideAimArc();
    this.activeLandmark = id;
    this.mode = 'focus-landmark';
    this.controls.enabled = true;
    this.golfer.setPose('idle');

    const isMob = this.camera.aspect < 0.85;
    if (id === 'laptop') {
      this.glideCameraToLaptopScreen();
    } else if (id === 'coffee') {
      this.glideCameraTo(
        isMob ? COFFEE_CAM_MOBILE_POS : COFFEE_CAM_POS,
        isMob ? COFFEE_CAM_MOBILE_TARGET : COFFEE_CAM_TARGET
      );
    } else if (id === 'totoro') {
      this.glideCameraTo(
        isMob ? TOTORO_CAM_MOBILE_POS : TOTORO_CAM_POS,
        isMob ? TOTORO_CAM_MOBILE_TARGET : TOTORO_CAM_TARGET
      );
    } else if (id === 'zuko') {
      this.glideCameraTo(
        isMob ? ZUKO_CAM_MOBILE_POS : ZUKO_CAM_POS,
        isMob ? ZUKO_CAM_MOBILE_TARGET : ZUKO_CAM_TARGET
      );
    } else {
      this.glideCameraTo(
        isMob ? SURFBOARD_CAM_MOBILE_POS : SURFBOARD_CAM_POS,
        isMob ? SURFBOARD_CAM_MOBILE_TARGET : SURFBOARD_CAM_TARGET
      );
    }
    this.emitStateImmediate();
  }

  private closeLandmark(): void {
    if (this.mode !== 'focus-landmark') return;
    soundEngine.playUiTick();
    this.laptop.clearScreenHover();
    this.activeLandmark = null;
    this.mode = 'explore';
    const isMob = this.camera.aspect < 0.85;
    this.glideCameraTo(
      isMob ? HERO_CAM_MOBILE_POS : HERO_CAM_POS,
      isMob ? HERO_CAM_MOBILE_TARGET : HERO_CAM_TARGET
    );
    this.emitStateImmediate();
  }

  private openLaptop(): void {
    soundEngine.unlock();
    this.hintDismissed = true;
    this.clearHighlights();
    this.followThroughTimer = -1;
    this.pendingSwingPower = null;
    this.pendingSwingTimer = 0;
    this.effects.hideAimArc();
    this.effects.resetTrail();
    this.zukoCave.cancelSteal();
    this.sandworm.cancel();
    this.shark.cancelJump();
    this.sharkSequenceActive = false;
    this.physics.active = false;
    this.golfer.setPose('idle');
    this.controls.enabled = true;
    this.laptopTab = 'about';
    this.laptop.setScreenTab('about');
    this.focusLandmark('laptop');
    this.laptop.triggerFocusBounce();
    soundEngine.playLaptopClick();
  }

  private openLandmark(id: 'laptop' | 'coffee' | 'surfboard' | 'totoro' | 'zuko'): void {
    if (id === 'laptop') {
      this.openLaptop();
      return;
    }
    soundEngine.unlock();
    this.hintDismissed = true;
    this.clearHighlights();
    this.followThroughTimer = -1;
    this.pendingSwingPower = null;
    this.pendingSwingTimer = 0;
    this.effects.hideAimArc();
    this.effects.resetTrail();
    this.zukoCave.cancelSteal();
    this.sandworm.cancel();
    this.shark.cancelJump();
    this.sharkSequenceActive = false;
    this.physics.active = false;
    this.golfer.setPose('idle');
    this.controls.enabled = true;
    this.handleLandmarkClick(id);
  }

  private glideCameraToLaptopScreen(): void {
    this.laptop.getScreenCameraPose(this.camera, this._tmpVecA, this._tmpVecB);
    this.glideCameraTo(this._tmpVecA, this._tmpVecB);
  }

  private setLaptopTab(tab: LaptopTab): void {
    this.laptopTab = tab;
    this.laptop.setScreenTab(tab);
    if (this.mode === 'focus-landmark' && this.activeLandmark === 'laptop') {
      this.glideCameraToLaptopScreen();
    }
    soundEngine.playUiTick();
    this.emitStateImmediate();
  }

  private triggerBeachWaveAndShark(): void {
    this.beach.triggerSurfboardAnimation();
    soundEngine.playSurfSplash();
    this.shark.triggerBeachWashup(
      (pos) => {
        this.effects.spawnWaterSplash(pos);
      },
      (pos) => {
        this.effects.spawnSandPuff(pos);
        soundEngine.playBounce('beach', 8.0);
      },
      (pos) => {
        this.effects.spawnWaterSplash(pos);
        soundEngine.playWaterSplash();
      }
    );
  }

  private triggerLandmarkAnimation(id: 'laptop' | 'coffee' | 'surfboard' | 'totoro' | 'zuko'): void {
    soundEngine.unlock();
    if (id === 'laptop') {
      this.laptop.triggerClickAnimation();
      soundEngine.playLaptopClick();
    } else if (id === 'coffee') {
      this.coffeeCup.triggerClickAnimation();
      soundEngine.playCoffeeSplash();
    } else if (id === 'totoro') {
      this.totoro.triggerEasterEgg();
      soundEngine.playTotoroChime();
      this._tmpVecA.set(TOTORO_POS.x, 9.0, TOTORO_POS.z);
      this.effects.spawnGreenSparkles(this._tmpVecA);
    } else if (id === 'zuko') {
      this.zukoCave.triggerPeekGreeting();
      soundEngine.playCatMeow(false);
    } else {
      this.triggerBeachWaveAndShark();
    }
  }

  private handleLandmarkClick(id: InteractableId): void {
    soundEngine.unlock();
    this.hintDismissed = true;

    switch (id) {
      case 'golfer':
        this.enterGolfMode();
        break;
      case 'laptop':
        if (this.mode === 'focus-landmark' && this.activeLandmark === 'laptop') {
          if (this.laptopTab === 'terminal') {
            window.dispatchEvent(new CustomEvent('par3:terminal-focus'));
          } else {
            this.glideCameraToLaptopScreen();
          }
        } else {
          this.focusLandmark('laptop');
          this.laptop.triggerFocusBounce();
          soundEngine.playLaptopClick();
        }
        break;
      case 'coffee':
        this.focusLandmark('coffee');
        this.coffeeCup.triggerClickAnimation();
        soundEngine.playCoffeeSplash();
        break;
      case 'surfboard':
        this.focusLandmark('surfboard');
        this.triggerBeachWaveAndShark();
        break;
      case 'flag':
        this.terrain.triggerFlagCelebration();
        soundEngine.playGreenChime();
        this.effects.spawnGreenSparkles(this._holePos);
        break;
      case 'totoro':
        this.focusLandmark('totoro');
        this.totoro.triggerEasterEgg();
        soundEngine.playTotoroChime();
        this._tmpVecA.set(TOTORO_POS.x, 9.0, TOTORO_POS.z);
        this.effects.spawnGreenSparkles(this._tmpVecA);
        break;
      case 'zuko':
        this.focusLandmark('zuko');
        this.zukoCave.triggerPeekGreeting();
        soundEngine.playCatMeow(false);
        break;
    }
  }

  private resetCamera(): void {
    soundEngine.playUiTick();
    if (this.mode === 'golf-aim' || this.mode === 'golf-charging') {
      this.exitGolfMode();
      return;
    }
    this.activeLandmark = null;
    this.mode = 'explore';
    this.controls.enabled = true;
    const isMob = this.camera.aspect < 0.85;
    this.glideCameraTo(
      isMob ? HERO_CAM_MOBILE_POS : HERO_CAM_POS,
      isMob ? HERO_CAM_MOBILE_TARGET : HERO_CAM_TARGET
    );
    this.emitStateImmediate();
  }

  private setCameraImmediate(pos: [number, number, number], target: [number, number, number]): void {
    this.cameraGlideActive = false;
    this.camera.position.set(pos[0], pos[1], pos[2]);
    this.camTargetPos.copy(this.camera.position);
    this.controls.target.set(target[0], target[1], target[2]);
    this.camTargetLook.copy(this.controls.target);
    this.camCurrentLook.copy(this.controls.target);
    this.camera.lookAt(this.controls.target);
    this.controls.update();
  }

  private glideCameraTo(pos: THREE.Vector3, target: THREE.Vector3): void {
    this.camTargetPos.copy(pos);
    this.camTargetLook.copy(target);
    this.cameraGlideActive = true;
  }

  private toggleMute(): void {
    this.muted = soundEngine.toggleMute();
    this.persistProgress();
    this.emitStateImmediate();
  }

  private persistProgress(): void {
    savePersistedProgress({
      bestScore: this.bestScore,
      coffeeMakes: this.coffeeMakes,
      holesMade: this.holesMade,
      muted: this.muted,
      discoveredSecrets: Array.from(this.discoveredSecrets),
      timeOfDay: this.timeOfDay,
    });
  }

  private unlockSecret(id: SecretId): void {
    if (this.discoveredSecrets.has(id)) return;
    this.discoveredSecrets.add(id);
    this.newlyDiscoveredSecret = id;
    this.newSecretTimer = SECRET_TOAST_DURATION;
    soundEngine.playSecretUnlocked();
    this.persistProgress();
    this.emitStateImmediate();
  }

  private clearNewSecret(): void {
    if (this.newlyDiscoveredSecret === null) return;
    this.newlyDiscoveredSecret = null;
    this.newSecretTimer = 0;
    this.emitStateImmediate();
  }

  private toggleTimeOfDay(): void {
    soundEngine.unlock();
    soundEngine.playUiTick();
    this.timeOfDay = this.timeOfDay === 'day' ? 'golden' : 'day';
    this.persistProgress();
    this.emitStateImmediate();
  }

  private toggleWind(): void {
    soundEngine.unlock();
    soundEngine.playUiTick();
    if (this.wind.level === 'calm') {
      this.setWindLevel('breeze');
    } else if (this.wind.level === 'breeze') {
      this.setWindLevel('strong');
    } else {
      this.setWindLevel('calm');
    }
  }

  private setWindLevel(level: WindLevel): void {
    if (level === 'calm') {
      this.wind = { level: 'calm', enabled: false, speedMph: 0, directionDeg: 0, vx: 0, vz: 0 };
      this.physics.setWind(0, 0);
      this.laptop.setWindLabel('CALM');
      this.aimArcDirty = true;
      this.emitStateImmediate();
      return;
    }

    const speedMph =
      level === 'strong'
        ? 17 + Math.floor(Math.random() * 7) // 17..23 mph
        : 8 + Math.floor(Math.random() * 6); // 8..13 mph
    const directionDeg = Math.floor(Math.random() * 360);
    const rad = (directionDeg * Math.PI) / 180;
    const accel = speedMph * WIND_ACCEL_PER_MPH;
    const vx = Math.sin(rad) * accel;
    const vz = -Math.cos(rad) * accel;
    this.wind = { level, enabled: true, speedMph, directionDeg, vx, vz };
    this.physics.setWind(vx, vz);
    this.laptop.setWindLabel(
      level === 'strong' ? `STRONG ${speedMph} MPH` : `BREEZE ${speedMph} MPH`
    );
    this.aimArcDirty = true;
    this.emitStateImmediate();
  }

  private rerollWind(): void {
    const targetLevel: WindLevel = this.wind.level === 'calm' ? 'strong' : this.wind.level;
    this.setWindLevel(targetLevel);
  }

  private applyEnvironment(): void {
    const g = this.goldenMix;
    this.sunLight.position.lerpVectors(DAY_SUN_POS, GOLDEN_SUN_POS, g);
    this.sunLight.color.lerpColors(DAY_SUN_COL, GOLDEN_SUN_COL, g);
    this.sunLight.intensity = 2.15 + (2.35 - 2.15) * g;

    this.hemiLight.color.lerpColors(DAY_HEMI_SKY, GOLDEN_HEMI_SKY, g);
    this.hemiLight.groundColor.lerpColors(DAY_HEMI_GROUND, GOLDEN_HEMI_GROUND, g);
    this.hemiLight.intensity = 0.88 + (0.78 - 0.88) * g;

    this.fillLight.color.lerpColors(DAY_FILL_COL, GOLDEN_FILL_COL, g);
    this.fillLight.intensity = 0.28 + (0.36 - 0.28) * g;

    this.sceneBgColor.lerpColors(DAY_BG_COL, GOLDEN_BG_COL, g);
    this.sceneFog.color.lerpColors(DAY_FOG_COL, GOLDEN_FOG_COL, g);
    this.sceneFog.density = 0.0036 + (0.0042 - 0.0036) * g;

    const windSpeedFactor = this.wind.enabled ? this.wind.speedMph / 10 : 0;
    // Flag pennant local +X points East; Three.js rotation.y rotates +X toward -Z
    const windAngleRad = this.wind.enabled
      ? Math.PI * 0.5 - (this.wind.directionDeg * Math.PI) / 180
      : 0.25;
    this.terrain.setEnvironment(g, windSpeedFactor, windAngleRad);
  }

  private dismissHint(): void {
    if (this.hintDismissed) return;
    this.hintDismissed = true;
    this.emitStateImmediate();
  }

  private updateAimArcPreview(power: number): void {
    // Always show calm-air launch line so players read the 3D flag & wind wisps
    const preview = computeTrajectoryPreview(
      this.physics.position,
      this.aimAngle,
      power,
      140,
      0,
      0
    );
    this.effects.setAimArc(preview.points, preview.landing, preview.targetSurface);
    this.aimArcDirty = false;
  }

  private clearHighlights(): void {
    this.laptop.clearScreenHover();
    if (this.hoveredLandmark === null) return;
    this.applyHighlight(this.hoveredLandmark, false);
    this.hoveredLandmark = null;
    this.container.style.cursor = this.isDraggingControls ? 'grabbing' : 'grab';
  }

  private applyHighlight(id: InteractableId, active: boolean): void {
    switch (id) {
      case 'golfer':
        this.golfer.setHighlight(active);
        break;
      case 'laptop':
        this.laptop.setHighlight(active);
        break;
      case 'coffee':
        this.coffeeCup.setHighlight(active);
        break;
      case 'surfboard':
        this.beach.setSurfboardHighlight(active);
        break;
      case 'flag':
        this.terrain.setFlagHighlight(active);
        break;
      case 'totoro':
        this.totoro.setHighlight(active);
        break;
      case 'zuko':
        this.zukoCave.setHighlight(active);
        break;
    }
  }

  private raycastLaptopScreen(clientX: number, clientY: number): THREE.Vector2 | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    this.pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNDC, this.camera);

    const hits = this.raycaster.intersectObject(this.laptop.screenMesh, false);
    return hits[0]?.uv ?? null;
  }

  private pickInteractable(clientX: number, clientY: number): InteractableId | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    this.pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.pointerNDC, this.camera);
    const hits = this.pickTargets.length > 0
      ? this.raycaster.intersectObjects(this.pickTargets, false)
      : this.raycaster.intersectObjects(this.interactableRoots, true);

    for (let i = 0; i < hits.length; i++) {
      let cur: THREE.Object3D | null = hits[i].object;
      while (cur) {
        if (isInteractableId(cur.userData.interactable)) {
          return cur.userData.interactable;
        }
        cur = cur.parent;
      }
    }
    return null;
  }

  private handleControlsStart = (): void => {
    this.isDraggingControls = true;
    // Immediately cancel any active glide tween so user dragging never fights the camera
    if (this.mode === 'explore' || this.mode === 'focus-landmark') {
      this.cameraGlideActive = false;
    }
    if (!this.hoveredLandmark) {
      this.container.style.cursor = 'grabbing';
    }
  };

  private handleControlsEnd = (): void => {
    this.isDraggingControls = false;
    this.container.style.cursor = this.hoveredLandmark ? 'pointer' : 'grab';
  };

  private handlePointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    this.activePointerId = e.pointerId;
    this.pointerDownX = e.clientX;
    this.pointerDownY = e.clientY;
    this.pointerLastX = e.clientX;
    this.pointerTravelPx = 0;
    this.pointerIsMouse = e.pointerType === 'mouse';
  };

  private handlePointerMove = (e: PointerEvent): void => {
    // Handle active pointer drag (aim rotation in golf-aim, travel tracking for click disambiguation)
    if (this.activePointerId === e.pointerId) {
      const dx = e.clientX - this.pointerLastX;
      this.pointerTravelPx = Math.max(
        this.pointerTravelPx,
        Math.hypot(e.clientX - this.pointerDownX, e.clientY - this.pointerDownY)
      );
      this.pointerLastX = e.clientX;

      if (this.mode === 'golf-aim' && Math.abs(dx) > 0) {
        const sensitivity = this.pointerIsMouse ? AIM_DRAG_SENSITIVITY : TOUCH_AIM_DRAG_SENSITIVITY;
        if (!this.hasDraggedAim && Math.abs(dx) > 1) {
          this.hasDraggedAim = true;
          this.markStateDirty();
        }
        this.setAimAngle(this.aimAngle + dx * sensitivity);
      }
      return;
    }

    // Desktop-only hover raycasting (3D MacBook screen OS hover + Free Look landmark hover)
    if (e.pointerType !== 'mouse') return;
    if (this.isDraggingControls) return;

    if (this.mode === 'focus-landmark' && this.activeLandmark === 'laptop') {
      const nowMs = performance.now();
      if (nowMs - this.lastHoverRaycastTime < 30) return;
      this.lastHoverRaycastTime = nowMs;

      const uv = this.raycastLaptopScreen(e.clientX, e.clientY);
      if (uv) {
        const action = this.laptop.setScreenHoverUV(uv.x, uv.y);
        this.container.style.cursor =
          action?.type === 'terminal-focus'
            ? 'text'
            : action
              ? 'pointer'
              : 'grab';
      } else {
        this.laptop.clearScreenHover();
        this.container.style.cursor = 'grab';
      }
      return;
    }

    if (this.mode !== 'explore') {
      this.clearHighlights();
      this.container.style.cursor = this.mode === 'golf-aim' ? 'ew-resize' : this.isDraggingControls ? 'grabbing' : 'grab';
      return;
    }

    const nowMs = performance.now();
    if (nowMs - this.lastHoverRaycastTime < HOVER_RAYCAST_THROTTLE_MS) return;
    this.lastHoverRaycastTime = nowMs;

    const hitId = this.pickInteractable(e.clientX, e.clientY);
    if (hitId !== this.hoveredLandmark) {
      if (this.hoveredLandmark) this.applyHighlight(this.hoveredLandmark, false);
      this.hoveredLandmark = hitId;
      if (hitId) this.applyHighlight(hitId, true);
      this.container.style.cursor = hitId ? 'pointer' : 'grab';
      this.emitStateImmediate();
    }
  };

  private getTargetPixelRatio(width: number): number {
    return Math.min(window.devicePixelRatio || 1, width <= 768 ? 2 : 1.5);
  }

  private isMobileLaptopLayout(width: number, height: number): boolean {
    return width <= 640 || width / height < 0.85;
  }

  private handleCanvasTouchStart = (e: TouchEvent): void => {
    if (e.touches.length === 1) {
      this.touchStartX = e.touches[0].clientX;
      this.touchStartY = e.touches[0].clientY;
      this.touchMoved = false;
    } else {
      this.touchMoved = true;
    }
  };

  private handleCanvasTouchMove = (e: TouchEvent): void => {
    if (e.touches.length === 1) {
      const dist = Math.hypot(
        e.touches[0].clientX - this.touchStartX,
        e.touches[0].clientY - this.touchStartY
      );
      if (dist >= TOUCH_CLICK_DRAG_THRESHOLD_PX) {
        this.touchMoved = true;
      }
    } else {
      this.touchMoved = true;
    }
  };

  private handleCanvasTouchEnd = (e: TouchEvent): void => {
    if (
      this.touchMoved ||
      e.changedTouches.length !== 1 ||
      this.mode !== 'focus-landmark' ||
      this.activeLandmark !== 'laptop' ||
      this.laptopTab !== 'terminal'
    ) {
      return;
    }
    const t = e.changedTouches[0];
    const uv = this.raycastLaptopScreen(t.clientX, t.clientY);
    if (uv && this.laptop.hitTestScreenUV(uv.x, uv.y)?.type === 'terminal-focus') {
      window.dispatchEvent(new CustomEvent('par3:terminal-focus'));
    }
  };

  private handleCanvasClick = (e: MouseEvent): void => {
    if (
      this.lastTapTravelPx >= TOUCH_CLICK_DRAG_THRESHOLD_PX ||
      this.mode !== 'focus-landmark' ||
      this.activeLandmark !== 'laptop' ||
      this.laptopTab !== 'terminal'
    ) {
      return;
    }
    const uv = this.raycastLaptopScreen(e.clientX, e.clientY);
    if (uv && this.laptop.hitTestScreenUV(uv.x, uv.y)?.type === 'terminal-focus') {
      window.dispatchEvent(new CustomEvent('par3:terminal-focus'));
    }
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (this.activePointerId !== e.pointerId) return;
    const travel = Math.max(
      this.pointerTravelPx,
      Math.hypot(e.clientX - this.pointerDownX, e.clientY - this.pointerDownY)
    );
    this.lastTapTravelPx = travel;
    const wasMouse = this.pointerIsMouse;
    this.activePointerId = null;

    const threshold = wasMouse ? CLICK_DRAG_THRESHOLD_PX : TOUCH_CLICK_DRAG_THRESHOLD_PX;
    if (travel >= threshold) return;

    // When focused on the 3D MacBook, check interactive browser/OS regions first!
    if (this.mode === 'focus-landmark' && this.activeLandmark === 'laptop') {
      const uv = this.raycastLaptopScreen(e.clientX, e.clientY);
      if (uv) {
        const action = this.laptop.hitTestScreenUV(uv.x, uv.y);
        if (action) {
          switch (action.type) {
            case 'tab':
              this.setLaptopTab(action.tab);
              break;
            case 'url':
              soundEngine.playLaptopClick();
              window.open(action.url, '_blank', 'noopener,noreferrer');
              break;
            case 'close':
              this.closeLandmark();
              break;
            case 'deploy':
              this.triggerLandmarkAnimation('laptop');
              break;
            case 'terminal-focus':
              window.dispatchEvent(new CustomEvent('par3:terminal-focus'));
              break;
            case 'terminal-cmd':
              soundEngine.playUiTick();
              window.dispatchEvent(
                new CustomEvent('par3:terminal-cmd', { detail: action.command })
              );
              break;
          }
          return;
        }
      }
    }

    // Only click interactables during explore, focus-landmark, or golf-result
    if (this.mode === 'explore' || this.mode === 'focus-landmark' || this.mode === 'golf-result') {
      const hitId = this.pickInteractable(e.clientX, e.clientY);
      if (hitId) {
        this.handleLandmarkClick(hitId);
      } else {
        if (!wasMouse) {
          this.clearHighlights();
        }
        if (this.mode === 'focus-landmark') {
          this.closeLandmark();
        }
      }
    }
  };

  private handlePointerCancel = (e: PointerEvent): void => {
    if (this.activePointerId === e.pointerId) {
      this.activePointerId = null;
    }
  };

  private handlePointerLeave = (): void => {
    if (!this.activePointerId) {
      this.clearHighlights();
    }
  };

  private handleVisibilityChange = (): void => {
    if (this.disposed) return;
    if (document.hidden) {
      if (this.rafId !== 0) {
        cancelAnimationFrame(this.rafId);
        this.rafId = 0;
      }
      soundEngine.setPaused(true);
    } else {
      soundEngine.setPaused(false);
      this.lastFrameTime = performance.now();
      if (this.rafId === 0) {
        this.rafId = requestAnimationFrame(this.animate);
      }
    }
  };

  private handleResize = (): void => {
    if (this.disposed) return;
    const width = Math.max(1, this.container.clientWidth || window.innerWidth);
    const height = Math.max(1, this.container.clientHeight || window.innerHeight);
    const nextAspect = width / height;
    this.camera.aspect = nextAspect;
    this.camera.fov = computeAdaptiveFov(nextAspect);
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(this.getTargetPixelRatio(width));
    this.renderer.setSize(width, height, false);
    this.laptop.setMobileLayout(this.isMobileLaptopLayout(width, height));
    if (this.mode === 'focus-landmark' && this.activeLandmark === 'laptop') {
      this.glideCameraToLaptopScreen();
    }
  };

  private buildSnapshot(): GameStateSnapshot {
    const aimDeg = ((this.aimAngle * 180) / Math.PI) % 360;
    const normDeg = aimDeg < -180 ? aimDeg + 360 : aimDeg > 180 ? aimDeg - 360 : aimDeg;
    return {
      mode: this.mode,
      activeLandmark: this.activeLandmark,
      hoveredLandmark: this.hoveredLandmark,
      laptopTab: this.laptopTab,
      muted: this.muted,
      strokes: this.physics.strokeCount,
      bestScore: this.bestScore,
      coffeeMakes: this.coffeeMakes,
      holesMade: this.holesMade,
      aimAngleDeg: Math.round(normDeg),
      distanceToPin: Number(getDistanceToPin(this.physics.position.x, this.physics.position.z).toFixed(1)),
      ballSurface: getSurfaceType(this.physics.position.x, this.physics.position.z),
      chargePower: this.chargePower,
      lastOutcome: this.lastOutcome,
      hintDismissed: this.hintDismissed,
      hasDraggedAim: this.hasDraggedAim,
      hitLaptopThisShot: this.hitLaptopThisShot,
      discoveredSecrets: Array.from(this.discoveredSecrets),
      newlyDiscoveredSecret: this.newlyDiscoveredSecret,
      timeOfDay: this.timeOfDay,
      wind: { ...this.wind },
      sceneReady: this.sceneReady,
    };
  }

  private emitStateImmediate(): void {
    this.emitDirty = false;
    this.lastEmitTime = performance.now();
    this.onStateChange(this.buildSnapshot());
  }

  private markStateDirty(): void {
    this.emitDirty = true;
  }

  private animate = (now: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.animate);

    const rawDt = (now - this.lastFrameTime) * 0.001;
    this.lastFrameTime = now;
    const dt = Math.min(Math.max(rawDt, 0.0001), 0.05);
    this.elapsed += dt;

    // 1. Update charging power oscillation, secret toast timer & golden-hour blend
    if (this.newlyDiscoveredSecret !== null) {
      this.newSecretTimer -= dt;
      if (this.newSecretTimer <= 0) {
        this.newlyDiscoveredSecret = null;
        this.newSecretTimer = 0;
        this.markStateDirty();
      }
    }

    const goldenTarget = this.timeOfDay === 'golden' ? 1 : 0;
    if (Math.abs(goldenTarget - this.goldenMix) > 0.001) {
      this.goldenMix += (goldenTarget - this.goldenMix) * Math.min(1, dt * 3.8);
      if (Math.abs(goldenTarget - this.goldenMix) <= 0.002) {
        this.goldenMix = goldenTarget;
      }
    }
    this.applyEnvironment();

    if (this.mode === 'golf-charging') {
      this.chargePhase += dt * CHARGE_PHASE_SPEED;
      const wave = (1 - Math.cos(this.chargePhase)) * 0.5;
      this.chargePower = CHARGE_MIN_POWER + wave * (MAX_POWER - CHARGE_MIN_POWER);
      this.golfer.setPose('backswing', this.chargePower);
      this.updateAimArcPreview(this.chargePower);
      this.markStateDirty();
    } else if (this.mode === 'golf-aim' && this.aimArcDirty) {
      this.updateAimArcPreview(this.lastPreviewPower);
    }

    if (this.followThroughTimer >= 0) {
      this.followThroughTimer += dt;
      const t = clamp(this.followThroughTimer / FOLLOW_THROUGH_DURATION, 0, 1);
      this.golfer.setPose('follow-through', t);
      if (this.followThroughTimer >= FOLLOW_THROUGH_DURATION) {
        this.followThroughTimer = -1;
      }
    }

    // 2. Pending downswing delay -> execute ball strike right as club meets ball!
    if (this.pendingSwingPower !== null) {
      this.pendingSwingTimer += dt;
      if (this.pendingSwingTimer >= SWING_IMPACT_DELAY) {
        const p = this.pendingSwingPower;
        this.pendingSwingPower = null;
        this.pendingSwingTimer = 0;
        this.executeBallImpact(p);
      }
    }

    // 2b. Step ball physics & spin mesh visually
    if (this.mode === 'golf-flight' && this.pendingSwingPower === null) {
      this._prevBallPos.copy(this.physics.position);
      this.physics.step(dt, this.physicsCallbacks);
      this.ballMesh.position.copy(this.physics.position);

      // Roll ball visually along displacement vector
      this._tmpVecA.subVectors(this.physics.position, this._prevBallPos);
      const dispLen = this._tmpVecA.length();
      if (dispLen > 0.0005) {
        this._tmpAxis.set(this._tmpVecA.z, 0, -this._tmpVecA.x);
        const axisLen = this._tmpAxis.length();
        if (axisLen > 0.0001) {
          this._tmpAxis.divideScalar(axisLen);
          this._tmpQuat.setFromAxisAngle(this._tmpAxis, dispLen / BALL_RADIUS);
          this.ballMesh.quaternion.premultiply(this._tmpQuat);
        }
      }

      // Emit graceful trail beads during flight
      this.trailTimer += dt;
      if (this.trailTimer >= TRAIL_INTERVAL && this.physics.active) {
        this.trailTimer = 0;
        this.effects.pushTrailPoint(this.physics.position);
      }

      // Emit state throttled when ball travels noticeably
      if (
        Math.hypot(
          this.physics.position.x - this.lastFlightEmitX,
          this.physics.position.z - this.lastFlightEmitZ
        ) > 0.35
      ) {
        this.lastFlightEmitX = this.physics.position.x;
        this.lastFlightEmitZ = this.physics.position.z;
        this.markStateDirty();
      }
    }

    // Update grounded blob shadow beneath ball
    this.effects.updateBallShadow(
      this.ballMesh.position,
      this.ballMesh.visible && !this.physics.inCup && !this.physics.inCoffee && !this.physics.inWater
    );

    // 3. Update world subsystems
    if (this.coffeeVolcanoDelay >= 0) {
      this.coffeeVolcanoDelay -= dt;
      if (this.coffeeVolcanoDelay <= 0) {
        this.coffeeVolcanoDelay = -1;
        this._tmpVecA.set(COFFEE_CUP.x, this.coffeeCup.getCoffeeSurfaceY() + 0.15, COFFEE_CUP.z);
        this.effects.startCoffeeVolcano(this._tmpVecA);
      }
    }
    const showHints = this.mode === 'explore';
    this.terrain.update(dt, this.elapsed, showHints);
    this.golfer.update(dt, this.elapsed, showHints);
    this.beach.update(dt, this.elapsed, showHints);
    this.coffeeCup.update(dt, this.elapsed, showHints);
    const isLaptopFocused = this.mode === 'focus-landmark' && this.activeLandmark === 'laptop';
    const pauseLaptopRedraw = this.mode === 'golf-charging' || this.mode === 'golf-flight';
    this.laptop.update(dt, this.elapsed, isLaptopFocused, pauseLaptopRedraw, showHints);
    this.totoro.update(dt, this.elapsed, showHints);
    this.zukoCave.update(dt, this.elapsed, showHints);
    this.sandworm.update(dt, this.elapsed);
    this.shark.update(dt, this.elapsed);
    this.effects.update(dt, this.elapsed);

    // 4. Camera state machine
    this.updateCamera(dt);

    // 5. Throttled React state emission
    if (this.emitDirty && now - this.lastEmitTime >= STATE_THROTTLE_MS) {
      this.emitStateImmediate();
    }

    // 6. Render frame
    this.renderer.render(this.scene, this.camera);
    if (!this.sceneReady) {
      this.sceneReady = true;
      this.emitStateImmediate();
    }
  };

  private updateCamera(dt: number): void {
    const damp = 1.0 - Math.exp(-dt * 7.8);

    if (this.mode === 'explore' || this.mode === 'focus-landmark') {
      if (this.cameraGlideActive) {
        this.camera.position.lerp(this.camTargetPos, damp);
        this.controls.target.lerp(this.camTargetLook, damp);
        if (
          this.camera.position.distanceToSquared(this.camTargetPos) < 0.008 &&
          this.controls.target.distanceToSquared(this.camTargetLook) < 0.008
        ) {
          this.camera.position.copy(this.camTargetPos);
          this.controls.target.copy(this.camTargetLook);
          this.cameraGlideActive = false;
        }
      }
      this.controls.update();
      return;
    }

    if (this.mode === 'golf-aim' || this.mode === 'golf-charging') {
      const fx = Math.sin(this.aimAngle);
      const fz = -Math.cos(this.aimAngle);
      const gPos = this.golfer.group.position;
      const aimCam = this.getAimCameraParams();

      this._tmpVecB.set(
        gPos.x - fx * aimCam.dist,
        gPos.y + aimCam.height,
        gPos.z - fz * aimCam.dist
      );
      this._tmpVecC.set(
        gPos.x + fx * AIM_LOOK_DIST,
        gPos.y + aimCam.lookY,
        gPos.z + fz * AIM_LOOK_DIST
      );

      this.camera.position.lerp(this._tmpVecB, damp);
      this.camCurrentLook.lerp(this._tmpVecC, damp);
      this.controls.target.copy(this.camCurrentLook);
      this.camera.lookAt(this.camCurrentLook);
      return;
    }

    if (this.mode === 'golf-flight') {
      if (this.pendingSwingPower !== null) {
        // Keep camera watching behind the golfer as he whips the club into impact!
        const fx = Math.sin(this.aimAngle);
        const fz = -Math.cos(this.aimAngle);
        const gPos = this.golfer.group.position;
        const aimCam = this.getAimCameraParams();
        this._tmpVecB.set(
          gPos.x - fx * aimCam.dist,
          gPos.y + aimCam.height,
          gPos.z - fz * aimCam.dist
        );
        this._tmpVecC.set(
          gPos.x + fx * AIM_LOOK_DIST,
          gPos.y + aimCam.lookY,
          gPos.z + fz * AIM_LOOK_DIST
        );
        this.camera.position.lerp(this._tmpVecB, damp);
        this.camCurrentLook.lerp(this._tmpVecC, damp);
        this.controls.target.copy(this.camCurrentLook);
        this.camera.lookAt(this.camCurrentLook);
        return;
      }
      if (!this.physics.active || this.sharkSequenceActive) {
        // Zuko steal / sandworm / jumping shark sequence active — smoothly frame the action!
        this.camera.position.lerp(this.camTargetPos, damp);
        this.camCurrentLook.lerp(this.camTargetLook, damp);
        this.controls.target.copy(this.camCurrentLook);
        this.camera.lookAt(this.camCurrentLook);
        return;
      }
      const bPos = this.physics.position;
      this._tmpVecB.set(
        bPos.x - this.launchDir.x * 11.2 + this.launchDir.z * 2.2,
        Math.max(bPos.y + 5.2, 4.6),
        bPos.z - this.launchDir.z * 11.2 - this.launchDir.x * 2.2
      );
      this._tmpVecC.set(
        bPos.x + this.launchDir.x * 2.6,
        Math.max(bPos.y * 0.85, 1.2),
        bPos.z + this.launchDir.z * 2.6
      );

      const flightDamp = 1.0 - Math.exp(-dt * 4.8);
      this.camera.position.lerp(this._tmpVecB, flightDamp);
      this.camCurrentLook.lerp(this._tmpVecC, flightDamp);
      this.controls.target.copy(this.camCurrentLook);
      this.camera.lookAt(this.camCurrentLook);
      return;
    }

    if (this.mode === 'golf-result') {
      const resultDamp = 1.0 - Math.exp(-dt * 4.2);
      this.camera.position.lerp(this.camTargetPos, resultDamp);
      this.camCurrentLook.lerp(this.camTargetLook, resultDamp);
      this.controls.target.copy(this.camCurrentLook);
      this.camera.lookAt(this.camCurrentLook);
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.rafId);

    const canvas = this.renderer.domElement;
    canvas.removeEventListener('pointerdown', this.handlePointerDown);
    canvas.removeEventListener('touchstart', this.handleCanvasTouchStart);
    canvas.removeEventListener('touchmove', this.handleCanvasTouchMove);
    canvas.removeEventListener('touchend', this.handleCanvasTouchEnd);
    canvas.removeEventListener('click', this.handleCanvasClick);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerCancel);
    canvas.removeEventListener('pointerleave', this.handlePointerLeave);
    window.removeEventListener('resize', this.handleResize);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);

    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
    }

    this.controls.removeEventListener('start', this.handleControlsStart);
    this.controls.removeEventListener('end', this.handleControlsEnd);
    this.controls.dispose();

    this.effects.dispose();
    this.ballGeo.dispose();
    this.ballTex.dispose();
    this.ballMat.dispose();

    if (window.__golfWorld) {
      delete window.__golfWorld;
    }

    this.renderer.dispose();
    if (canvas.parentElement === this.container) {
      this.container.removeChild(canvas);
    }
  }
}
