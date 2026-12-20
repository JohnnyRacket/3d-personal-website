import * as THREE from 'three';
import type { ShotOutcome, SurfaceType } from '../types/game';
import { formatGolfDistance } from './formatDistance';
import {
  BALL_RADIUS,
  BEACH_PROPS,
  COFFEE_CUP,
  HOLE_POS,
  LAPTOP_POS,
  SEA_LEVEL,
  SHARK_CATCH_POS,
  TOTORO_POS,
  ZUKO_CAVE,
  ZUKO_CAVE_ROCKS,
  ZUKO_FLANK_BOULDERS,
  getDistanceToPin,
  getSurfaceType,
  getTerrainHeight,
  getTerrainNormal,
  isOverBeachWater,
} from '../world/terrainMath';

export const GRAVITY = 15.0;
export const AIR_DRAG = 0.018;
export const MIN_POWER = 0.12;
export const MAX_POWER = 1.0;

const FIXED_DT = 1 / 120;
const MAX_FRAME_DT = 0.05;
const SETTLE_TIME_REQUIRED = 0.45;
const SETTLE_SPEED_THRESHOLD = 0.16;
const MAX_FLIGHT_SECONDS = 11.5;

const FLAGSTICK_RADIUS = 0.08;
const FLAGSTICK_HEIGHT = 3.3;

const LAPTOP_COS = Math.cos(LAPTOP_POS.rotationY);
const LAPTOP_SIN = Math.sin(LAPTOP_POS.rotationY);
const LAPTOP_DESK_TOP_Y = 1.65;
const LAPTOP_BASE_HEIGHT = 0.22;
const LAPTOP_HINGE_Y = LAPTOP_DESK_TOP_Y + 0.01 + LAPTOP_BASE_HEIGHT + 0.02; // 1.90
const LAPTOP_HINGE_Z = -LAPTOP_POS.depth * 0.5 + 0.09; // -3.66
const LAPTOP_LID_HEIGHT = LAPTOP_POS.depth * 0.96; // 7.2
const LAPTOP_LID_TILT = 0.28; // inverse of baseTiltX = -0.28
const LID_COS = Math.cos(LAPTOP_LID_TILT);
const LID_SIN = Math.sin(LAPTOP_LID_TILT);

interface SurfacePhysics {
  restitution: number;
  bounceFriction: number;
  rollDecel: number;
}

const SURFACE_PHYSICS: Record<SurfaceType, SurfacePhysics> = {
  green: { restitution: 0.26, bounceFriction: 0.78, rollDecel: 1.45 },
  fairway: { restitution: 0.36, bounceFriction: 0.80, rollDecel: 3.1 },
  tee: { restitution: 0.36, bounceFriction: 0.80, rollDecel: 3.0 },
  rough: { restitution: 0.22, bounceFriction: 0.62, rollDecel: 6.4 },
  bunker: { restitution: 0.08, bounceFriction: 0.38, rollDecel: 12.8 },
  beach: { restitution: 0.15, bounceFriction: 0.50, rollDecel: 8.6 },
  patio: { restitution: 0.48, bounceFriction: 0.86, rollDecel: 2.0 },
  ocean: { restitution: 0.0, bounceFriction: 0.0, rollDecel: 20.0 },
};

export interface PhysicsCallbacks {
  onBounce?: (surface: SurfaceType, impactSpeed: number, pos: THREE.Vector3) => void;
  onCoffeeRim?: (pos: THREE.Vector3, impactSpeed: number) => void;
  onCoffeeSplash?: (pos: THREE.Vector3) => void;
  onLaptopHit?: (pos: THREE.Vector3) => void;
  onTotoroHit?: (pos: THREE.Vector3) => void;
  onUmbrellaHit?: (hitPos: THREE.Vector3) => void;
  onBeachWaterIntercept?: (catchPos: THREE.Vector3, timeUntilCatch: number, fromUmbrella: boolean) => void;
  onFlagHit?: (pos: THREE.Vector3) => void;
  onWaterSplash?: (pos: THREE.Vector3) => void;
  onCupDrop?: (pos: THREE.Vector3) => void;
  onSettle?: (outcome: ShotOutcome) => void;
}

export interface TrajectoryPreview {
  points: THREE.Vector3[];
  landing: THREE.Vector3;
  targetSurface: SurfaceType | 'coffee-cup';
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Computes initial 60° lob-wedge velocity matching GolfBallPhysics kinematics.
 * Orientation convention: aimAngle = 0 aims North (-Z).
 */
export function getLaunchVelocity(
  aimAngle: number,
  power: number,
  out: THREE.Vector3 = new THREE.Vector3()
): THREE.Vector3 {
  const p = clamp(power, MIN_POWER, MAX_POWER);
  // Extended lob-wedge carry: ~0.66 hits giant coffee mug, ~0.73 lands on green, ~0.88–1.0 reaches Zuko's cave!
  const speed = lerp(7.4, 28.4, p);
  const pitchRad = THREE.MathUtils.degToRad(lerp(53.0, 44.0, p));

  const horizSpeed = Math.cos(pitchRad) * speed;
  const vy = Math.sin(pitchRad) * speed;

  out.set(Math.sin(aimAngle) * horizSpeed, vy, -Math.cos(aimAngle) * horizSpeed);
  return out;
}

// Pre-allocated scratch pools for zero-allocation trajectory preview during aiming/charging
const PREVIEW_DT = 1 / 40;
const PREVIEW_MAX_DOTS = 34;
const PREVIEW_RAW_CAPACITY = 160;
const _previewRawPool: THREE.Vector3[] = Array.from(
  { length: PREVIEW_RAW_CAPACITY },
  () => new THREE.Vector3()
);
const _previewSamplePool: THREE.Vector3[] = Array.from(
  { length: PREVIEW_MAX_DOTS },
  () => new THREE.Vector3()
);
const _previewOutPoints: THREE.Vector3[] = [];
const _previewVel = new THREE.Vector3();
const _previewPos = new THREE.Vector3();
const _previewLanding = new THREE.Vector3();
const _previewCoffeeGroundY = getTerrainHeight(COFFEE_CUP.x, COFFEE_CUP.z);
const _previewCoffeeRimY = _previewCoffeeGroundY + COFFEE_CUP.height;
const _previewCoffeeSurfaceY = _previewCoffeeGroundY + COFFEE_CUP.coffeeLevelOffset;
const _previewLaptopGroundY = getTerrainHeight(LAPTOP_POS.x, LAPTOP_POS.z);
const _previewUmbGroundY = getTerrainHeight(BEACH_PROPS.umbrella.x, BEACH_PROPS.umbrella.z);
const UMB_CANOPY_X = BEACH_PROPS.umbrella.x + 0.6;
const UMB_CANOPY_Z = BEACH_PROPS.umbrella.z + 0.53;
const UMB_CANOPY_Y = _previewUmbGroundY + 3.17;
const UMB_RADIUS = 2.18;
const DODEC_RAD = 0.89;
const _caveGroundY = getTerrainHeight(ZUKO_CAVE.x, ZUKO_CAVE.z);
const _flankGroundYs = ZUKO_FLANK_BOULDERS.map((b) => getTerrainHeight(b.x, b.z) - 0.2);

function hitsEllipsoidPoint(
  px: number,
  py: number,
  pz: number,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number
): boolean {
  const ux = (px - cx) / rx;
  const uy = (py - cy) / ry;
  const uz = (pz - cz) / rz;
  return ux * ux + uy * uy + uz * uz < 1.0;
}

/**
 * Predicts ball trajectory using the exact same gravity and air drag as GolfBallPhysics.
 * Reuses module-level Vector3 pools so charging causes zero GC allocations per frame.
 */
export function computeTrajectoryPreview(
  origin: THREE.Vector3,
  aimAngle: number,
  power: number,
  maxSteps = 140,
  windX = 0,
  windZ = 0
): TrajectoryPreview {
  getLaunchVelocity(aimAngle, power, _previewVel);
  _previewPos.copy(origin);

  const damp = Math.exp(-AIR_DRAG * PREVIEW_DT);
  const clampedMaxSteps = Math.min(maxSteps, PREVIEW_RAW_CAPACITY - 2);
  let rawCount = 1;
  _previewRawPool[0].copy(_previewPos);

  _previewLanding.copy(_previewPos);
  let targetSurface: SurfaceType | 'coffee-cup' = getSurfaceType(_previewPos.x, _previewPos.z);
  let foundLanding = false;

  for (let i = 1; i <= clampedMaxSteps; i++) {
    _previewVel.x += windX * PREVIEW_DT;
    _previewVel.z += windZ * PREVIEW_DT;
    _previewVel.x *= damp;
    _previewVel.y *= damp;
    _previewVel.z *= damp;
    _previewVel.y -= GRAVITY * PREVIEW_DT;

    _previewPos.x += _previewVel.x * PREVIEW_DT;
    _previewPos.y += _previewVel.y * PREVIEW_DT;
    _previewPos.z += _previewVel.z * PREVIEW_DT;

    _previewRawPool[rawCount].copy(_previewPos);
    rawCount += 1;

    // Check coffee cup splash target
    const cdx = _previewPos.x - COFFEE_CUP.x;
    const cdz = _previewPos.z - COFFEE_CUP.z;
    const cDistXZ = Math.hypot(cdx, cdz);
    if (
      _previewVel.y < 0 &&
      cDistXZ < COFFEE_CUP.innerRadius &&
      _previewPos.y <= _previewCoffeeSurfaceY + 0.12 &&
      _previewPos.y >= _previewCoffeeGroundY + 0.4
    ) {
      _previewLanding.set(_previewPos.x, _previewCoffeeSurfaceY + 0.04, _previewPos.z);
      targetSurface = 'coffee-cup';
      _previewRawPool[rawCount - 1].copy(_previewLanding);
      foundLanding = true;
      break;
    }

    // Stop preview if it clips the giant mug rim
    if (
      cDistXZ >= COFFEE_CUP.innerRadius &&
      cDistXZ <= COFFEE_CUP.outerRadius + BALL_RADIUS * 0.7 &&
      _previewPos.y <= _previewCoffeeRimY + BALL_RADIUS &&
      _previewPos.y >= _previewCoffeeGroundY
    ) {
      _previewLanding.copy(_previewPos);
      targetSurface = 'patio';
      foundLanding = true;
      break;
    }

    // Check Zuko's 3D cave mountain rocks & flanking clearing boulders
    if (_previewPos.z <= -21.5 && Math.abs(_previewPos.x - ZUKO_CAVE.x) < 13.5) {
      let hitCaveRock = false;
      for (let r = 0; r < ZUKO_CAVE_ROCKS.length; r++) {
        const rk = ZUKO_CAVE_ROCKS[r];
        if (
          hitsEllipsoidPoint(
            _previewPos.x,
            _previewPos.y,
            _previewPos.z,
            ZUKO_CAVE.x + rk.x,
            _caveGroundY + rk.y - 0.35,
            ZUKO_CAVE.z + rk.z,
            rk.sx * DODEC_RAD + BALL_RADIUS,
            rk.sy * DODEC_RAD + BALL_RADIUS,
            rk.sz * DODEC_RAD + BALL_RADIUS
          )
        ) {
          hitCaveRock = true;
          break;
        }
      }
      if (!hitCaveRock) {
        for (let b = 0; b < ZUKO_FLANK_BOULDERS.length; b++) {
          const bo = ZUKO_FLANK_BOULDERS[b];
          if (
            hitsEllipsoidPoint(
              _previewPos.x,
              _previewPos.y,
              _previewPos.z,
              bo.x,
              _flankGroundYs[b],
              bo.z,
              bo.sx * DODEC_RAD + BALL_RADIUS,
              bo.sy * DODEC_RAD + BALL_RADIUS,
              bo.sz * DODEC_RAD + BALL_RADIUS
            )
          ) {
            hitCaveRock = true;
            break;
          }
        }
      }
      if (hitCaveRock) {
        _previewLanding.copy(_previewPos);
        targetSurface = 'patio';
        foundLanding = true;
        break;
      }
      if (
        Math.abs(_previewPos.x - ZUKO_CAVE.x) < ZUKO_CAVE.mouthWidth * 0.45 &&
        _previewPos.y < _caveGroundY + ZUKO_CAVE.mouthHeight - 0.35 &&
        _previewPos.z <= ZUKO_CAVE.z - 0.55
      ) {
        _previewLanding.set(_previewPos.x, _caveGroundY + 0.04, ZUKO_CAVE.z - 0.55);
        targetSurface = 'rough';
        foundLanding = true;
        break;
      }
    }

    // Check MacBook tilted display / base / wood desk so aim arc lands cleanly on it!
    const ldx = _previewPos.x - LAPTOP_POS.x;
    const ldz = _previewPos.z - LAPTOP_POS.z;
    if (ldx * ldx + ldz * ldz < 145.0) {
      const lx = ldx * LAPTOP_COS - ldz * LAPTOP_SIN;
      const lz = ldx * LAPTOP_SIN + ldz * LAPTOP_COS;
      const ly = _previewPos.y - _previewLaptopGroundY;
      // Tilted screen box
      const hdy = ly - LAPTOP_HINGE_Y;
      const hdz = lz - LAPTOP_HINGE_Z;
      const sy = hdy * LID_COS - hdz * LID_SIN;
      const sz = hdy * LID_SIN + hdz * LID_COS;
      const hitLid =
        Math.abs(lx) <= LAPTOP_POS.width * 0.52 &&
        sy >= -0.05 &&
        sy <= LAPTOP_LID_HEIGHT + 0.08 &&
        sz >= -0.24 &&
        sz <= 0.16;
      const hitDeskOrBase =
        Math.abs(lx) <= 6.28 &&
        Math.abs(lz) <= 4.18 &&
        ly >= 1.12 &&
        ly <= LAPTOP_DESK_TOP_Y + LAPTOP_BASE_HEIGHT + 0.06;
      if (hitLid || hitDeskOrBase) {
        _previewLanding.copy(_previewPos);
        targetSurface = 'patio';
        foundLanding = true;
        break;
      }
    }

    // Stop trajectory preview on beach umbrella canopy
    const udx = _previewPos.x - UMB_CANOPY_X;
    const udz = _previewPos.z - UMB_CANOPY_Z;
    if (
      Math.hypot(udx, udz) <= UMB_RADIUS &&
      _previewPos.y >= UMB_CANOPY_Y - 0.65 &&
      _previewPos.y <= UMB_CANOPY_Y + 0.85
    ) {
      _previewLanding.copy(_previewPos);
      targetSurface = 'patio';
      foundLanding = true;
      break;
    }

    // Stop trajectory preview on Giant Stone Totoro statue south of the tee
    const tdx = _previewPos.x - TOTORO_POS.x;
    const tdz = _previewPos.z - TOTORO_POS.z;
    const tDist = Math.hypot(tdx, tdz);
    if (tDist < 6.4 && _previewPos.y <= 15.6 && _previewPos.y >= 0.0) {
      _previewLanding.copy(_previewPos);
      targetSurface = 'patio';
      foundLanding = true;
      break;
    }

    // Check water landing
    if (_previewPos.y <= SEA_LEVEL + 0.05) {
      _previewLanding.set(_previewPos.x, SEA_LEVEL + 0.05, _previewPos.z);
      targetSurface = 'ocean';
      _previewRawPool[rawCount - 1].copy(_previewLanding);
      foundLanding = true;
      break;
    }

    // Skip expensive terrain heightmap lookup while still ascending
    if (_previewVel.y <= 0) {
      const groundY = getTerrainHeight(_previewPos.x, _previewPos.z);
      if (_previewPos.y <= groundY + BALL_RADIUS) {
        const surface = getSurfaceType(_previewPos.x, _previewPos.z);
        _previewLanding.set(
          _previewPos.x,
          surface === 'ocean' ? SEA_LEVEL + 0.05 : groundY + 0.04,
          _previewPos.z
        );
        targetSurface = surface;
        _previewRawPool[rawCount - 1].copy(_previewLanding);
        foundLanding = true;
        break;
      }
    }
  }

  if (!foundLanding) {
    _previewLanding.copy(_previewPos);
    targetSurface = _previewPos.y <= SEA_LEVEL + 0.05 ? 'ocean' : getSurfaceType(_previewPos.x, _previewPos.z);
  }

  // Downsample smoothly to <= 34 evenly distributed points into reused array
  _previewOutPoints.length = 0;
  if (rawCount <= PREVIEW_MAX_DOTS) {
    for (let i = 0; i < rawCount; i++) {
      _previewSamplePool[i].copy(_previewRawPool[i]);
      _previewOutPoints.push(_previewSamplePool[i]);
    }
  } else {
    for (let i = 0; i < PREVIEW_MAX_DOTS; i++) {
      const idx = Math.round((i / (PREVIEW_MAX_DOTS - 1)) * (rawCount - 1));
      _previewSamplePool[i].copy(_previewRawPool[idx]);
      _previewOutPoints.push(_previewSamplePool[i]);
    }
  }

  return { points: _previewOutPoints, landing: _previewLanding, targetSurface };
}

export class GolfBallPhysics {
  public readonly position = new THREE.Vector3();
  public readonly velocity = new THREE.Vector3();
  public active = false;
  public inCup = false;
  public dunkedInCup = false;
  public inCoffee = false;
  public inWater = false;
  public hitLaptop = false;
  public hitTotoro = false;
  public hitUmbrella = false;
  public strokeCount = 0;
  public lastSurface: SurfaceType = 'tee';

  private accumulator = 0;
  private settleTimer = 0;
  private flightElapsed = 0;
  private touchedGroundThisShot = false;
  private sharkCatchActive = false;
  private sharkCatchElapsed = 0;
  private sharkCatchDuration = 1.45;
  private sharkInterceptScheduled = false;
  private sharkInterceptTriggerAt = 0;
  private sharkCatchTime = 0;
  private rimSoundCooldown = 0;
  private laptopSoundCooldown = 0;
  private bounceSoundCooldown = 0;
  private flagSoundCooldown = 0;
  private grounded = false;
  private groundedSlopeAccel = 0;
  private windX = 0;
  private windZ = 0;

  // Pre-allocated scratch values (zero allocations in step loop)
  private readonly _normal = { x: 0, y: 1, z: 0 };
  private readonly _eventPos = new THREE.Vector3();
  private readonly _catchPos = new THREE.Vector3();
  private readonly _simPos = new THREE.Vector3();
  private readonly _simVel = new THREE.Vector3();

  private readonly coffeeGroundY: number;
  private readonly coffeeRimY: number;
  private readonly coffeeSurfaceY: number;
  private readonly laptopGroundY: number;

  constructor() {
    this.coffeeGroundY = getTerrainHeight(COFFEE_CUP.x, COFFEE_CUP.z);
    this.coffeeRimY = this.coffeeGroundY + COFFEE_CUP.height;
    this.coffeeSurfaceY = this.coffeeGroundY + COFFEE_CUP.coffeeLevelOffset;
    this.laptopGroundY = getTerrainHeight(LAPTOP_POS.x, LAPTOP_POS.z);
  }

  public placeAt(pos: THREE.Vector3): void {
    this.position.copy(pos);
    this.velocity.set(0, 0, 0);
    this.active = false;
    this.inCup = false;
    this.dunkedInCup = false;
    this.inCoffee = false;
    this.inWater = false;
    this.hitLaptop = false;
    this.hitTotoro = false;
    this.hitUmbrella = false;
    this.touchedGroundThisShot = false;
    this.sharkCatchActive = false;
    this.sharkCatchElapsed = 0;
    this.sharkInterceptScheduled = false;
    this.sharkInterceptTriggerAt = 0;
    this.sharkCatchTime = 0;
    this.accumulator = 0;
    this.settleTimer = 0;
    this.flightElapsed = 0;
    this.grounded = true;
    this.lastSurface = getSurfaceType(pos.x, pos.z);
  }

  public launch(aimAngle: number, power: number, isNewStroke: boolean): void {
    getLaunchVelocity(aimAngle, power, this.velocity);
    if (isNewStroke) {
      this.strokeCount += 1;
    }
    this.active = true;
    this.inCup = false;
    this.dunkedInCup = false;
    this.inCoffee = false;
    this.inWater = false;
    this.hitLaptop = false;
    this.hitTotoro = false;
    this.hitUmbrella = false;
    this.touchedGroundThisShot = false;
    this.sharkCatchActive = false;
    this.sharkCatchElapsed = 0;
    this.sharkInterceptScheduled = false;
    this.sharkInterceptTriggerAt = 0;
    this.sharkCatchTime = 0;
    this.accumulator = 0;
    this.settleTimer = 0;
    this.flightElapsed = 0;
    this.rimSoundCooldown = 0;
    this.laptopSoundCooldown = 0;
    this.bounceSoundCooldown = 0;
    this.flagSoundCooldown = 0;
    this.grounded = false;
    this.scheduleBeachWaterIntercept();
  }

  public setWind(wx: number, wz: number): void {
    this.windX = wx;
    this.windZ = wz;
  }

  public resetStrokes(): void {
    this.strokeCount = 0;
  }

  public step(dt: number, callbacks: PhysicsCallbacks): void {
    if (!this.active) return;

    const clampedDt = Math.min(Math.max(dt, 0), MAX_FRAME_DT);
    this.accumulator += clampedDt;

    while (this.accumulator >= FIXED_DT && this.active) {
      this.substep(FIXED_DT, callbacks);
      this.accumulator -= FIXED_DT;
    }
  }

  private substep(dt: number, callbacks: PhysicsCallbacks): void {
    this.flightElapsed += dt;
    if (this.rimSoundCooldown > 0) this.rimSoundCooldown -= dt;
    if (this.laptopSoundCooldown > 0) this.laptopSoundCooldown -= dt;
    if (this.bounceSoundCooldown > 0) this.bounceSoundCooldown -= dt;
    if (this.flagSoundCooldown > 0) this.flagSoundCooldown -= dt;

    // Wind acceleration while airborne
    if (!this.grounded && !this.sharkCatchActive) {
      this.velocity.x += this.windX * dt;
      this.velocity.z += this.windZ * dt;
    }

    // Gentle air drag matching computeTrajectoryPreview
    const damp = Math.exp(-AIR_DRAG * dt);
    this.velocity.x *= damp;
    this.velocity.y *= damp;
    this.velocity.z *= damp;

    // Gravity
    this.velocity.y -= GRAVITY * dt;

    // Integrate
    this.position.x += this.velocity.x * dt;
    this.position.y += this.velocity.y * dt;
    this.position.z += this.velocity.z * dt;

    // Trigger scheduled mid-air shark intercept for shots flying out over beach-side water
    if (
      this.sharkInterceptScheduled &&
      !this.sharkCatchActive &&
      this.flightElapsed >= this.sharkInterceptTriggerAt
    ) {
      const remaining = Math.max(0.45, this.sharkCatchTime - this.flightElapsed);
      this.sharkInterceptScheduled = false;
      this.sharkCatchActive = true;
      this.sharkCatchElapsed = 0;
      this.sharkCatchDuration = remaining;
      callbacks.onBeachWaterIntercept?.(this._catchPos, remaining, false);
    }

    // While ball is arcing into the jumping shark's jaws, fly uninterrupted to catch point!
    if (this.sharkCatchActive) {
      this.sharkCatchElapsed += dt;
      if (this.sharkCatchElapsed >= this.sharkCatchDuration) {
        this.sharkCatchActive = false;
        this.active = false;
        this.inWater = true;
        this.velocity.set(0, 0, 0);
      }
      return;
    }

    // Collide with hero landmarks
    this.resolveFlagstick(callbacks);
    if (this.resolveCoffeeCup(callbacks)) return;
    this.resolveLaptop(callbacks);
    this.resolveBackboard(callbacks);
    this.resolveTotoro(callbacks);
    if (this.resolveUmbrella(callbacks)) return;

    // Check water landing (ocean or out-of-bounds, extended north for Zuko & south for Totoro!)
    const surface = getSurfaceType(this.position.x, this.position.z);
    if (
      this.position.y <= SEA_LEVEL + 0.05 &&
      (surface === 'ocean' ||
        Math.abs(this.position.x) > 36 ||
        this.position.z > 70 ||
        this.position.z < -45)
    ) {
      // Fallback: if a low skipper touches beach-side water before lookahead fired, shark still grabs it!
      if (isOverBeachWater(this.position.x, this.position.z)) {
        this.sharkInterceptScheduled = false;
        this.sharkCatchActive = true;
        this.sharkCatchElapsed = 0;
        this.sharkCatchDuration = 0.55;
        this._catchPos.set(this.position.x, 1.45, this.position.z);
        this.velocity.set(
          0,
          (1.45 - this.position.y + 0.5 * GRAVITY * 0.55 * 0.55) / (0.55 * 0.99),
          0
        );
        callbacks.onBeachWaterIntercept?.(this._catchPos, 0.55, false);
        return;
      }
      this.position.y = SEA_LEVEL + 0.04;
      this.velocity.set(0, 0, 0);
      this.inWater = true;
      this.active = false;
      this.lastSurface = 'ocean';
      this._eventPos.copy(this.position);
      callbacks.onWaterSplash?.(this._eventPos);
      callbacks.onSettle?.(this.buildOutcome('ocean'));
      return;
    }

    // Terrain interaction
    const groundY = getTerrainHeight(this.position.x, this.position.z);
    this.grounded = false;
    this.groundedSlopeAccel = 0;

    // Hole cup drop-in check (no outer magnetic drain pull; faster balls need a cleaner center line)
    const hdx = this.position.x - HOLE_POS.x;
    const hdz = this.position.z - HOLE_POS.z;
    const holeDistXZ = Math.hypot(hdx, hdz);
    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);

    const isFlyInDunk =
      !this.touchedGroundThisShot &&
      this.velocity.y < -2.0 &&
      holeDistXZ < HOLE_POS.cupRadius * 0.96 &&
      this.position.y <= groundY + BALL_RADIUS + 0.36 &&
      horizSpeed < 19.0;
    const speedT = clamp((horizSpeed - 2.4) / 3.8, 0, 1);
    const smoothSpeedT = speedT * speedT * (3 - 2 * speedT);
    const effectiveCupRadius = HOLE_POS.cupRadius * (1.0 - 0.32 * smoothSpeedT);
    const isRollingCupIn =
      holeDistXZ < effectiveCupRadius &&
      this.position.y <= groundY + BALL_RADIUS + 0.28 &&
      horizSpeed < 6.8;

    if (isFlyInDunk || isRollingCupIn) {
      this.dunkedInCup = !this.touchedGroundThisShot;
      this.position.set(HOLE_POS.x, groundY - 0.1, HOLE_POS.z);
      this.velocity.set(0, 0, 0);
      this.inCup = true;
      this.active = false;
      this.lastSurface = 'green';
      this._eventPos.set(HOLE_POS.x, groundY + 0.05, HOLE_POS.z);
      callbacks.onCupDrop?.(this._eventPos);
      callbacks.onSettle?.(this.buildOutcome('green'));
      return;
    }

    // Ground plane bounce & rolling response
    if (this.position.y <= groundY + BALL_RADIUS) {
      this.position.y = groundY + BALL_RADIUS;
      this.grounded = true;
      this.touchedGroundThisShot = true;
      this.lastSurface = surface;

      getTerrainNormal(this.position.x, this.position.z, this._normal);
      const nx = this._normal.x;
      const ny = this._normal.y;
      const nz = this._normal.z;

      const vn = this.velocity.x * nx + this.velocity.y * ny + this.velocity.z * nz;
      const surfPhys = SURFACE_PHYSICS[surface];

      if (vn < 0) {
        const impactSpeed = -vn;
        // Separate normal and tangential velocity
        const vnx = vn * nx;
        const vny = vn * ny;
        const vnz = vn * nz;
        const vtx = this.velocity.x - vnx;
        const vty = this.velocity.y - vny;
        const vtz = this.velocity.z - vnz;

        if (impactSpeed > 0.65) {
          const bounceSpeed = impactSpeed * surfPhys.restitution;
          this.velocity.x = vtx * surfPhys.bounceFriction + nx * bounceSpeed;
          this.velocity.y = vty * surfPhys.bounceFriction + ny * bounceSpeed;
          this.velocity.z = vtz * surfPhys.bounceFriction + nz * bounceSpeed;

          if (this.bounceSoundCooldown <= 0) {
            this._eventPos.copy(this.position);
            this._eventPos.y = groundY + 0.04;
            callbacks.onBounce?.(surface, impactSpeed, this._eventPos);
            this.bounceSoundCooldown = 0.08;
          }
          if (!this.sharkCatchActive && !this.sharkInterceptScheduled) {
            this.scheduleBeachWaterIntercept();
          }
        } else {
          // Rolling contact
          this.velocity.x = vtx;
          this.velocity.y = vty;
          this.velocity.z = vtz;
        }
      }

      // Slope roll acceleration along terrain tangent (higher responsiveness on manicured green)
      const gDotN = -GRAVITY * ny;
      const slopeX = -gDotN * nx;
      const slopeZ = -gDotN * nz;
      const slopeGain = surface === 'green' ? 0.92 : 0.62;
      this.velocity.x += slopeX * dt * slopeGain;
      this.velocity.z += slopeZ * dt * slopeGain;
      this.groundedSlopeAccel = Math.hypot(slopeX, slopeZ) * slopeGain;

      // Rolling deceleration
      const speedXZ = Math.hypot(this.velocity.x, this.velocity.z);
      if (speedXZ > 0.0001) {
        const newSpeed = Math.max(0, speedXZ - surfPhys.rollDecel * dt);
        const ratio = newSpeed / speedXZ;
        this.velocity.x *= ratio;
        this.velocity.z *= ratio;
      }
      if (this.velocity.y < 0) this.velocity.y = 0;
    }

    // Settle detection (avoid freezing mid-slope at the apex of a ridge before rolling back down)
    const totalSpeed = this.velocity.length();
    const canSettleOnSlope =
      this.groundedSlopeAccel < SURFACE_PHYSICS[this.lastSurface].rollDecel * 1.05;
    if (this.grounded && totalSpeed < SETTLE_SPEED_THRESHOLD && canSettleOnSlope) {
      this.settleTimer += dt;
      if (this.settleTimer >= SETTLE_TIME_REQUIRED) {
        this.velocity.set(0, 0, 0);
        this.active = false;
        callbacks.onSettle?.(this.buildOutcome(this.lastSurface));
      }
    } else {
      this.settleTimer = 0;
    }

    // Safety bailout if shot runs excessively long
    if (this.flightElapsed >= MAX_FLIGHT_SECONDS) {
      this.velocity.set(0, 0, 0);
      this.active = false;
      callbacks.onSettle?.(this.buildOutcome(this.lastSurface));
    }
  }

  /**
   * Zuko's mountainous cave face behind the green acts as a rugged rocky backboard,
   * bouncing high/wide overshot balls back into Zuko's grassy clearing!
   */
  private resolveEllipsoidRock(
    cx: number,
    cy: number,
    cz: number,
    rx: number,
    ry: number,
    rz: number,
    callbacks: PhysicsCallbacks
  ): void {
    const dx = this.position.x - cx;
    const dy = this.position.y - cy;
    const dz = this.position.z - cz;
    const ux = dx / rx;
    const uy = dy / ry;
    const uz = dz / rz;
    const d2 = ux * ux + uy * uy + uz * uz;
    if (d2 >= 1.0 || d2 <= 1e-6) return;

    // Push ball cleanly out to exact 3D ellipsoid surface
    const invD = 1.0 / Math.sqrt(d2);
    this.position.x = cx + dx * invD;
    this.position.y = cy + dy * invD;
    this.position.z = cz + dz * invD;

    // Outward ellipsoid surface normal (gradient of (x/rx)^2 + (y/ry)^2 + (z/rz)^2)
    const gx = ux / rx;
    const gy = uy / ry;
    const gz = uz / rz;
    const gLen = Math.hypot(gx, gy, gz) || 1.0;
    const nx = gx / gLen;
    const ny = gy / gLen;
    const nz = gz / gLen;

    const vn = this.velocity.x * nx + this.velocity.y * ny + this.velocity.z * nz;
    if (vn < 0) {
      this.touchedGroundThisShot = true;
      const impulse = -1.56 * vn;
      this.velocity.x = (this.velocity.x + impulse * nx) * 0.88;
      this.velocity.y = (this.velocity.y + impulse * ny) * 0.88;
      this.velocity.z = (this.velocity.z + impulse * nz) * 0.88;
      if (this.bounceSoundCooldown <= 0 && -vn > 0.7) {
        this._eventPos.copy(this.position);
        callbacks.onBounce?.('patio', -vn, this._eventPos);
        this.bounceSoundCooldown = 0.1;
      }
    }
  }

  private resolveBackboard(callbacks: PhysicsCallbacks): void {
    if (
      this.position.z > -21.0 ||
      Math.abs(this.position.x - ZUKO_CAVE.x) > 14.0 ||
      this.position.y > _caveGroundY + 13.5
    ) {
      return;
    }

    // Exact 3D ellipsoid hitboxes matching all 15 Zuko cave mountain & arch rocks
    for (let i = 0; i < ZUKO_CAVE_ROCKS.length; i++) {
      const rk = ZUKO_CAVE_ROCKS[i];
      this.resolveEllipsoidRock(
        ZUKO_CAVE.x + rk.x,
        _caveGroundY + rk.y - 0.35,
        ZUKO_CAVE.z + rk.z,
        rk.sx * DODEC_RAD + BALL_RADIUS,
        rk.sy * DODEC_RAD + BALL_RADIUS,
        rk.sz * DODEC_RAD + BALL_RADIUS,
        callbacks
      );
    }

    // Flanking boulders in front of the clearing
    for (let i = 0; i < ZUKO_FLANK_BOULDERS.length; i++) {
      const bo = ZUKO_FLANK_BOULDERS[i];
      this.resolveEllipsoidRock(
        bo.x,
        _flankGroundYs[i],
        bo.z,
        bo.sx * DODEC_RAD + BALL_RADIUS,
        bo.sy * DODEC_RAD + BALL_RADIUS,
        bo.sz * DODEC_RAD + BALL_RADIUS,
        callbacks
      );
    }

    // Soft backstop only inside the dark cave mouth so balls rolling straight in stay for Zuko!
    if (
      Math.abs(this.position.x - ZUKO_CAVE.x) < ZUKO_CAVE.mouthWidth * 0.45 &&
      this.position.y < _caveGroundY + ZUKO_CAVE.mouthHeight - 0.25 &&
      this.position.z < ZUKO_CAVE.z - 0.55
    ) {
      this.position.z = ZUKO_CAVE.z - 0.55;
      this.velocity.multiplyScalar(0.25);
    }
  }

  /**
   * Giant Stone Totoro statue out in the southern ocean triggers a heavenly blessing on impact!
   */
  private resolveTotoro(callbacks: PhysicsCallbacks): void {
    const dx = this.position.x - TOTORO_POS.x;
    const dz = this.position.z - TOTORO_POS.z;
    const distSq = dx * dx + dz * dz;
    if (distSq > 72.0) return;
    if (this.position.y > 16.0 || this.position.y < -0.4) return;

    // Tapered stone silhouette: wide sea-stack base -> plump belly -> rounded head
    const y = this.position.y;
    const bodyRadius =
      y < 2.1
        ? 6.9
        : y < 8.5
          ? lerp(5.7, 5.1, (y - 2.1) / 6.4)
          : lerp(5.1, 3.3, (y - 8.5) / 7.5);
    const minDist = bodyRadius + BALL_RADIUS;

    if (distSq < minDist * minDist && distSq > 0.0001) {
      const dist = Math.sqrt(distSq);
      const nx = dx / dist;
      const nz = dz / dist;
      this.position.x = TOTORO_POS.x + nx * minDist;
      this.position.z = TOTORO_POS.z + nz * minDist;

      const vn = this.velocity.x * nx + this.velocity.z * nz;
      if (vn < 0) {
        this.velocity.x -= 1.62 * vn * nx;
        this.velocity.z -= 1.62 * vn * nz;
        this.velocity.y = Math.max(this.velocity.y, 1.8);
        this.velocity.multiplyScalar(0.84);
      }

      if (!this.hitTotoro) {
        this.hitTotoro = true;
        this.touchedGroundThisShot = true;
        this._eventPos.set(TOTORO_POS.x, Math.max(6.0, this.position.y), TOTORO_POS.z);
        callbacks.onTotoroHit?.(this._eventPos);
      }
    }
  }

  private resolveUmbrella(callbacks: PhysicsCallbacks): boolean {
    if (this.hitUmbrella) return false;

    const dx = this.position.x - UMB_CANOPY_X;
    const dz = this.position.z - UMB_CANOPY_Z;
    const distXZ = Math.hypot(dx, dz);

    const hitCanopy =
      distXZ <= UMB_RADIUS + BALL_RADIUS &&
      this.position.y >= UMB_CANOPY_Y - 0.72 &&
      this.position.y <= UMB_CANOPY_Y + 0.92;

    const pdx = this.position.x - BEACH_PROPS.umbrella.x;
    const pdz = this.position.z - BEACH_PROPS.umbrella.z;
    const hitPole =
      Math.hypot(pdx, pdz) <= 0.22 + BALL_RADIUS &&
      this.position.y >= _previewUmbGroundY &&
      this.position.y <= UMB_CANOPY_Y;

    if (!hitCanopy && !hitPole) return false;

    this.hitUmbrella = true;
    this.sharkInterceptScheduled = false;
    this.sharkCatchActive = true;
    this.sharkCatchElapsed = 0;
    this.sharkCatchDuration = 1.45;

    // Lift ball cleanly onto top/sea-side of canopy before firing arc out to the ocean
    this.position.y = Math.max(this.position.y, UMB_CANOPY_Y + 0.45);
    this._eventPos.copy(this.position);
    this._catchPos.set(SHARK_CATCH_POS.x, SHARK_CATCH_POS.y, SHARK_CATCH_POS.z);

    // Ballistic deflection straight into the jumping shark's open jaws (compensating AIR_DRAG)
    const T = this.sharkCatchDuration;
    const dragComp = 0.987;
    this.velocity.set(
      (SHARK_CATCH_POS.x - this.position.x) / (T * dragComp),
      (SHARK_CATCH_POS.y - this.position.y + 0.5 * GRAVITY * T * T) / (T * dragComp),
      (SHARK_CATCH_POS.z - this.position.z) / (T * dragComp)
    );

    callbacks.onUmbrellaHit?.(this._eventPos);
    callbacks.onBeachWaterIntercept?.(this._catchPos, T, true);
    return true;
  }

  /**
   * Lightweight zero-allocation lookahead detecting if the current trajectory will descend
   * over the east beach-side ocean, scheduling the shark's breach cleanly in advance!
   */
  private scheduleBeachWaterIntercept(): void {
    this._simPos.copy(this.position);
    this._simVel.copy(this.velocity);
    const simDt = 1 / 30;
    const damp = Math.exp(-AIR_DRAG * simDt);

    for (let i = 1; i <= 120; i++) {
      this._simVel.x += this.windX * simDt;
      this._simVel.z += this.windZ * simDt;
      this._simVel.multiplyScalar(damp);
      this._simVel.y -= GRAVITY * simDt;
      this._simPos.x += this._simVel.x * simDt;
      this._simPos.y += this._simVel.y * simDt;
      this._simPos.z += this._simVel.z * simDt;

      // Bail if leaving the east beach-water corridor
      if (this._simPos.x < 0 || this._simPos.z < -26 || this._simPos.z > 22) return;

      const overWater = isOverBeachWater(this._simPos.x, this._simPos.z);
      if (!overWater && this._simVel.y <= 0) {
        const gY = getTerrainHeight(this._simPos.x, this._simPos.z);
        if (this._simPos.y <= gY + BALL_RADIUS) return;
      }

      if (
        overWater &&
        this._simVel.y < 0 &&
        (this._simPos.y <= 2.25 || this._simPos.y <= SEA_LEVEL + 0.05)
      ) {
        const tFuture = i * simDt;
        const catchY = clamp(this._simPos.y, 1.35, 2.35);
        this.sharkInterceptScheduled = true;
        this.sharkCatchTime = this.flightElapsed + tFuture;
        this.sharkInterceptTriggerAt = Math.max(
          this.flightElapsed + 0.05,
          this.sharkCatchTime - 1.35
        );
        this._catchPos.set(this._simPos.x, catchY, this._simPos.z);
        return;
      }
    }
  }

  private resolveFlagstick(callbacks: PhysicsCallbacks): void {
    const groundY = getTerrainHeight(HOLE_POS.x, HOLE_POS.z);
    if (this.position.y < groundY || this.position.y > groundY + FLAGSTICK_HEIGHT) return;

    const dx = this.position.x - HOLE_POS.x;
    const dz = this.position.z - HOLE_POS.z;
    const dist = Math.hypot(dx, dz);
    const minDist = FLAGSTICK_RADIUS + BALL_RADIUS;

    if (dist < minDist && dist > 0.0001) {
      const nx = dx / dist;
      const nz = dz / dist;
      this.position.x = HOLE_POS.x + nx * minDist;
      this.position.z = HOLE_POS.z + nz * minDist;

      const vn = this.velocity.x * nx + this.velocity.z * nz;
      if (vn < 0) {
        this.velocity.x -= 1.48 * vn * nx;
        this.velocity.z -= 1.48 * vn * nz;
        this.velocity.x *= 0.86;
        this.velocity.z *= 0.86;
        if (this.flagSoundCooldown <= 0) {
          this._eventPos.copy(this.position);
          callbacks.onFlagHit?.(this._eventPos);
          this.flagSoundCooldown = 0.18;
        }
      }
    }
  }

  /**
   * Returns true if the ball splashed into the coffee and the shot ended.
   */
  private resolveCoffeeCup(callbacks: PhysicsCallbacks): boolean {
    const dx = this.position.x - COFFEE_CUP.x;
    const dz = this.position.z - COFFEE_CUP.z;
    const distXZ = Math.hypot(dx, dz);

    // Quick broad-phase cull
    if (distXZ > COFFEE_CUP.outerRadius + BALL_RADIUS + 0.35) return false;
    if (this.position.y > this.coffeeRimY + BALL_RADIUS + 0.35 || this.position.y < this.coffeeGroundY) {
      return false;
    }

    const invD = distXZ > 0.0001 ? 1 / distXZ : 0;
    const rx = dx * invD;
    const rz = dz * invD;

    // 1. Interior coffee splash trigger!
    if (
      distXZ < COFFEE_CUP.innerRadius &&
      this.position.y <= this.coffeeSurfaceY + 0.12 &&
      this.position.y >= this.coffeeGroundY + 0.4
    ) {
      this.position.y = this.coffeeSurfaceY - 0.02;
      this.velocity.set(0, 0, 0);
      this.inCoffee = true;
      this.active = false;
      this.lastSurface = 'patio';
      this._eventPos.set(this.position.x, this.coffeeSurfaceY + 0.04, this.position.z);
      callbacks.onCoffeeSplash?.(this._eventPos);
      callbacks.onSettle?.(this.buildOutcome('patio'));
      return true;
    }

    // 2. Top rounded ceramic rim (torus-like lip between innerRadius and outerRadius)
    const rimMid = (COFFEE_CUP.innerRadius + COFFEE_CUP.outerRadius) * 0.5;
    const rimTube = (COFFEE_CUP.outerRadius - COFFEE_CUP.innerRadius) * 0.5 + 0.06;
    if (distXZ >= COFFEE_CUP.innerRadius - 0.12 && distXZ <= COFFEE_CUP.outerRadius + 0.18) {
      const closestX = COFFEE_CUP.x + rx * rimMid;
      const closestZ = COFFEE_CUP.z + rz * rimMid;
      const cx = this.position.x - closestX;
      const cy = this.position.y - this.coffeeRimY;
      const cz = this.position.z - closestZ;
      const distToRim = Math.hypot(cx, cy, cz);
      const minRimDist = rimTube + BALL_RADIUS;

      if (distToRim < minRimDist && distToRim > 0.0001 && this.position.y >= this.coffeeRimY - 0.22) {
        this.touchedGroundThisShot = true;
        const nx = cx / distToRim;
        const ny = cy / distToRim;
        const nz = cz / distToRim;
        this.position.x = closestX + nx * minRimDist;
        this.position.y = this.coffeeRimY + ny * minRimDist;
        this.position.z = closestZ + nz * minRimDist;

        const vn = this.velocity.x * nx + this.velocity.y * ny + this.velocity.z * nz;
        if (vn < 0) {
          const impact = -vn;
          this.velocity.x -= 1.56 * vn * nx;
          this.velocity.y -= 1.56 * vn * ny;
          this.velocity.z -= 1.56 * vn * nz;
          this.velocity.multiplyScalar(0.88);
          if (this.rimSoundCooldown <= 0 && impact > 0.5) {
            this._eventPos.copy(this.position);
            callbacks.onCoffeeRim?.(this._eventPos, impact);
            this.rimSoundCooldown = 0.14;
          }
        }
        return false;
      }
    }

    // 3. Outer wall bounce
    if (
      this.position.y >= this.coffeeGroundY &&
      this.position.y <= this.coffeeRimY &&
      distXZ >= COFFEE_CUP.outerRadius - 0.22 &&
      distXZ < COFFEE_CUP.outerRadius + BALL_RADIUS
    ) {
      this.position.x = COFFEE_CUP.x + rx * (COFFEE_CUP.outerRadius + BALL_RADIUS);
      this.position.z = COFFEE_CUP.z + rz * (COFFEE_CUP.outerRadius + BALL_RADIUS);
      this.touchedGroundThisShot = true;

      const vn = this.velocity.x * rx + this.velocity.z * rz;
      if (vn < 0) {
        const impact = -vn;
        this.velocity.x -= 1.58 * vn * rx;
        this.velocity.z -= 1.58 * vn * rz;
        this.velocity.multiplyScalar(0.86);
        if (this.rimSoundCooldown <= 0 && impact > 0.5) {
          this._eventPos.copy(this.position);
          callbacks.onCoffeeRim?.(this._eventPos, impact);
          this.rimSoundCooldown = 0.14;
        }
      }
      return false;
    }

    // 4. Inner hollow wall bounce (guides rim-grazers gently into the coffee!)
    if (
      this.position.y >= this.coffeeSurfaceY &&
      this.position.y <= this.coffeeRimY &&
      distXZ > COFFEE_CUP.innerRadius - BALL_RADIUS &&
      distXZ < COFFEE_CUP.innerRadius + 0.18
    ) {
      this.position.x = COFFEE_CUP.x + rx * (COFFEE_CUP.innerRadius - BALL_RADIUS);
      this.position.z = COFFEE_CUP.z + rz * (COFFEE_CUP.innerRadius - BALL_RADIUS);
      this.touchedGroundThisShot = true;

      const vn = this.velocity.x * rx + this.velocity.z * rz;
      if (vn > 0) {
        const impact = vn;
        this.velocity.x -= 1.38 * vn * rx;
        this.velocity.z -= 1.38 * vn * rz;
        this.velocity.multiplyScalar(0.75);
        if (this.rimSoundCooldown <= 0 && impact > 0.5) {
          this._eventPos.copy(this.position);
          callbacks.onCoffeeRim?.(this._eventPos, impact);
          this.rimSoundCooldown = 0.14;
        }
      }
    }

    return false;
  }

  private resolveLaptop(callbacks: PhysicsCallbacks): void {
    // Broad-phase check in XZ (covers 12.4m cedar slab + tilted lid)
    const dx = this.position.x - LAPTOP_POS.x;
    const dz = this.position.z - LAPTOP_POS.z;
    if (dx * dx + dz * dz > 145.0) return;

    // Transform into laptop local space (inverse of Three.js Y-rotation by +rotationY)
    const lx = dx * LAPTOP_COS - dz * LAPTOP_SIN;
    const lz = dx * LAPTOP_SIN + dz * LAPTOP_COS;
    const ly = this.position.y - this.laptopGroundY;

    const halfW = LAPTOP_POS.width * 0.52;
    const halfD = LAPTOP_POS.depth * 0.52;

    // 1. Exact tilted display screen lid OBB (hinged at (0, 1.90, -3.66), tilted -0.28 rad around X)
    const hdy = ly - LAPTOP_HINGE_Y;
    const hdz = lz - LAPTOP_HINGE_Z;
    const sy = hdy * LID_COS - hdz * LID_SIN;
    const sz = hdy * LID_SIN + hdz * LID_COS;

    const minX = -halfW;
    const maxX = halfW;
    const minSy = -0.04;
    const maxSy = LAPTOP_LID_HEIGHT + 0.08;
    const minSz = -0.22; // generous back thickness so fast balls never tunnel through
    const maxSz = 0.14;

    const cx = clamp(lx, minX, maxX);
    const csy = clamp(sy, minSy, maxSy);
    const csz = clamp(sz, minSz, maxSz);
    const ldx = lx - cx;
    const ldy = sy - csy;
    const ldz = sz - csz;
    const lidDistSq = ldx * ldx + ldy * ldy + ldz * ldz;

    if (lidDistSq < BALL_RADIUS * BALL_RADIUS) {
      let nx = 0;
      let ny = 0;
      let nz = 1;
      let pen = BALL_RADIUS;

      if (lidDistSq > 0.00001) {
        const d = Math.sqrt(lidDistSq);
        nx = ldx / d;
        ny = ldy / d;
        nz = ldz / d;
        pen = BALL_RADIUS - d;
      } else {
        // Ball center inside thin lid — push out along shallowest face!
        const dMinX = lx - minX;
        const dMaxX = maxX - lx;
        const dMinY = sy - minSy;
        const dMaxY = maxSy - sy;
        const dMinZ = sz - minSz;
        const dMaxZ = maxSz - sz;
        const best = Math.min(dMinX, dMaxX, dMinY, dMaxY, dMinZ, dMaxZ);
        if (best === dMaxZ) { nx = 0; ny = 0; nz = 1; pen = dMaxZ + BALL_RADIUS; }
        else if (best === dMinZ) { nx = 0; ny = 0; nz = -1; pen = dMinZ + BALL_RADIUS; }
        else if (best === dMaxY) { nx = 0; ny = 1; nz = 0; pen = dMaxY + BALL_RADIUS; }
        else if (best === dMinY) { nx = 0; ny = -1; nz = 0; pen = dMinY + BALL_RADIUS; }
        else if (best === dMaxX) { nx = 1; ny = 0; nz = 0; pen = dMaxX + BALL_RADIUS; }
        else { nx = -1; ny = 0; nz = 0; pen = dMinX + BALL_RADIUS; }
      }

      const newLx = lx + nx * pen;
      const newSy = sy + ny * pen;
      const newSz = sz + nz * pen;

      // Rotate position & normal back by -0.28 around X (inverse of +LID_TILT)
      const newHdy = newSy * LID_COS + newSz * LID_SIN;
      const newHdz = -newSy * LID_SIN + newSz * LID_COS;
      const newLy = LAPTOP_HINGE_Y + newHdy;
      const newLz = LAPTOP_HINGE_Z + newHdz;

      const localNy = ny * LID_COS + nz * LID_SIN;
      const localNz = -ny * LID_SIN + nz * LID_COS;

      this.position.x = LAPTOP_POS.x + newLx * LAPTOP_COS + newLz * LAPTOP_SIN;
      this.position.y = this.laptopGroundY + newLy;
      this.position.z = LAPTOP_POS.z - newLx * LAPTOP_SIN + newLz * LAPTOP_COS;

      const wnx = nx * LAPTOP_COS + localNz * LAPTOP_SIN;
      const wny = localNy;
      const wnz = -nx * LAPTOP_SIN + localNz * LAPTOP_COS;

      const vn = this.velocity.x * wnx + this.velocity.y * wny + this.velocity.z * wnz;
      if (vn < 0) {
        // Lively backboard bounce off the front glass display face (nz > 0.5) so you can bank into the coffee mug!
        const rest = nz > 0.5 ? 0.95 : 0.56;
        const damp = nz > 0.5 ? 0.94 : 0.88;
        this.velocity.x = (this.velocity.x - (1 + rest) * vn * wnx) * damp;
        this.velocity.y = (this.velocity.y - (1 + rest) * vn * wny) * damp;
        this.velocity.z = (this.velocity.z - (1 + rest) * vn * wnz) * damp;
      }

      this.hitLaptop = true;
      this.touchedGroundThisShot = true;
      if (this.laptopSoundCooldown <= 0) {
        this._eventPos.copy(this.position);
        callbacks.onLaptopHit?.(this._eventPos);
        this.laptopSoundCooldown = 0.22;
      }
      return;
    }

    // 2. Laptop aluminum base / keyboard slab (y = 1.62 -> 1.82)
    if (
      this.collideLocalAABB(
        lx,
        ly,
        lz,
        -halfW,
        halfW,
        LAPTOP_DESK_TOP_Y - 0.02,
        LAPTOP_DESK_TOP_Y + LAPTOP_BASE_HEIGHT + 0.04,
        -halfD,
        halfD,
        true,
        callbacks
      )
    ) {
      return;
    }

    // 3. Natural cedar wood-slab desk top (y = 1.12 -> 1.67, 12.4m x 8.2m)
    if (
      this.collideLocalAABB(lx, ly, lz, -6.28, 6.28, 1.12, LAPTOP_DESK_TOP_Y + 0.02, -4.18, 4.18, false, callbacks)
    ) {
      return;
    }

    // 4. Four sturdy timber stump legs beneath the desk slab
    if (ly < 1.32) {
      const legR = 0.74 + BALL_RADIUS;
      for (const sideX of [-4.6, 4.6]) {
        for (const sideZ of [-2.2, 2.2]) {
          const ldxLeg = lx - sideX;
          const ldzLeg = lz - sideZ;
          const dSq = ldxLeg * ldxLeg + ldzLeg * ldzLeg;
          if (dSq < legR * legR && dSq > 0.0001) {
            const d = Math.sqrt(dSq);
            const nx = ldxLeg / d;
            const nz = ldzLeg / d;
            const newLx = sideX + nx * legR;
            const newLz = sideZ + nz * legR;
            this.position.x = LAPTOP_POS.x + newLx * LAPTOP_COS + newLz * LAPTOP_SIN;
            this.position.z = LAPTOP_POS.z - newLx * LAPTOP_SIN + newLz * LAPTOP_COS;

            const wnx = nx * LAPTOP_COS + nz * LAPTOP_SIN;
            const wnz = -nx * LAPTOP_SIN + nz * LAPTOP_COS;
            const vn = this.velocity.x * wnx + this.velocity.z * wnz;
            if (vn < 0) {
              this.touchedGroundThisShot = true;
              this.velocity.x -= 1.48 * vn * wnx;
              this.velocity.z -= 1.48 * vn * wnz;
              this.velocity.multiplyScalar(0.84);
              if (this.bounceSoundCooldown <= 0) {
                this._eventPos.copy(this.position);
                callbacks.onBounce?.('patio', -vn, this._eventPos);
                this.bounceSoundCooldown = 0.14;
              }
            }
            return;
          }
        }
      }
    }
  }

  private collideLocalAABB(
    lx: number,
    ly: number,
    lz: number,
    minX: number,
    maxX: number,
    minY: number,
    maxY: number,
    minZ: number,
    maxZ: number,
    isLaptopSurface: boolean,
    callbacks: PhysicsCallbacks
  ): boolean {
    const cx = clamp(lx, minX, maxX);
    const cy = clamp(ly, minY, maxY);
    const cz = clamp(lz, minZ, maxZ);

    const dx = lx - cx;
    const dy = ly - cy;
    const dz = lz - cz;
    const distSq = dx * dx + dy * dy + dz * dz;

    if (distSq >= BALL_RADIUS * BALL_RADIUS) return false;

    this.touchedGroundThisShot = true;
    let nx = 0;
    let ny = 1;
    let nz = 0;
    let pen = BALL_RADIUS;

    if (distSq > 0.00001) {
      const dist = Math.sqrt(distSq);
      nx = dx / dist;
      ny = dy / dist;
      nz = dz / dist;
      pen = BALL_RADIUS - dist;
    } else {
      // Interior penetration fallback: exit through closest face
      const dMinX = lx - minX;
      const dMaxX = maxX - lx;
      const dMinY = ly - minY;
      const dMaxY = maxY - ly;
      const dMinZ = lz - minZ;
      const dMaxZ = maxZ - lz;
      const best = Math.min(dMinX, dMaxX, dMinY, dMaxY, dMinZ, dMaxZ);
      if (best === dMaxY) { nx = 0; ny = 1; nz = 0; pen = dMaxY + BALL_RADIUS; }
      else if (best === dMinY) { nx = 0; ny = -1; nz = 0; pen = dMinY + BALL_RADIUS; }
      else if (best === dMaxZ) { nx = 0; ny = 0; nz = 1; pen = dMaxZ + BALL_RADIUS; }
      else if (best === dMinZ) { nx = 0; ny = 0; nz = -1; pen = dMinZ + BALL_RADIUS; }
      else if (best === dMaxX) { nx = 1; ny = 0; nz = 0; pen = dMaxX + BALL_RADIUS; }
      else { nx = -1; ny = 0; nz = 0; pen = dMinX + BALL_RADIUS; }
    }

    // Push ball out in local space, then rotate back to world space
    const newLx = lx + nx * pen;
    const newLy = ly + ny * pen;
    const newLz = lz + nz * pen;

    this.position.x = LAPTOP_POS.x + newLx * LAPTOP_COS + newLz * LAPTOP_SIN;
    this.position.y = this.laptopGroundY + newLy;
    this.position.z = LAPTOP_POS.z - newLx * LAPTOP_SIN + newLz * LAPTOP_COS;

    // Rotate normal back to world space (Three.js Y-rotation by +rotationY)
    const wnx = nx * LAPTOP_COS + nz * LAPTOP_SIN;
    const wny = ny;
    const wnz = -nx * LAPTOP_SIN + nz * LAPTOP_COS;

    const vn = this.velocity.x * wnx + this.velocity.y * wny + this.velocity.z * wnz;
    if (vn < 0) {
      const impact = -vn;
      this.velocity.x -= 1.52 * vn * wnx;
      this.velocity.y -= 1.52 * vn * wny;
      this.velocity.z -= 1.52 * vn * wnz;
      this.velocity.multiplyScalar(0.9);
      if (!isLaptopSurface && this.bounceSoundCooldown <= 0 && impact > 0.7) {
        this._eventPos.copy(this.position);
        callbacks.onBounce?.('patio', impact, this._eventPos);
        this.bounceSoundCooldown = 0.14;
      }
    }

    if (isLaptopSurface) {
      this.hitLaptop = true;
      this.touchedGroundThisShot = true;
      if (this.laptopSoundCooldown <= 0) {
        this._eventPos.copy(this.position);
        callbacks.onLaptopHit?.(this._eventPos);
        this.laptopSoundCooldown = 0.22;
      }
    }
    return true;
  }

  private buildOutcome(surface: SurfaceType): ShotOutcome {
    const distanceToPin = getDistanceToPin(this.position.x, this.position.z);
    const strokes = Math.max(1, this.strokeCount);

    if (this.inCoffee) {
      if (this.hitLaptop) {
        return {
          type: 'coffee-cup',
          title: 'MacBook Bank-in-Latte!!',
          subtitle: 'Glitched the MacBook screen and banked it straight into the cowboy mug! Legendary trick shot!',
          distanceToPin,
          strokes,
          surface: 'patio',
          canChipFromLie: false,
        };
      }
      return {
        type: 'coffee-cup',
        title: 'Hole-in-Latte!',
        subtitle: 'Clean arc straight into the oat-milk foam. Barista approved!',
        distanceToPin,
        strokes,
        surface: 'patio',
        canChipFromLie: false,
      };
    }

    if (this.inCup) {
      if (this.dunkedInCup) {
        if (strokes === 1) {
          return {
            type: 'hole-in-one',
            title: 'SLAM DUNK ACE!!',
            subtitle: 'All net, zero bounce! Pure lob-wedge flight straight into the bottom of the cup!',
            distanceToPin: 0,
            strokes,
            surface: 'green',
            canChipFromLie: false,
            dunked: true,
          };
        }
        return {
          type: 'birdie-or-in',
          title:
            strokes === 2
              ? 'Slam Dunk Birdie!!'
              : strokes === 3
                ? 'Slam Dunk Par!!'
                : 'Slam Dunk!!',
          subtitle: 'Nothing but cup — flew straight in on the fly without touching the green!',
          distanceToPin: 0,
          strokes,
          surface: 'green',
          canChipFromLie: false,
          dunked: true,
        };
      }
      if (strokes === 1) {
        return {
          type: 'hole-in-one',
          title: 'Hole-in-One!',
          subtitle: 'Pure lob-wedge magic — right in the bottom of the cup!',
          distanceToPin: 0,
          strokes,
          surface: 'green',
          canChipFromLie: false,
        };
      }
      return {
        type: 'birdie-or-in',
        title: strokes === 2 ? 'Birdie!' : strokes === 3 ? 'Nice Par!' : 'In the Cup!',
        subtitle: `Drained it in ${strokes} stroke${strokes === 1 ? '' : 's'}. Ready for another round?`,
        distanceToPin: 0,
        strokes,
        surface: 'green',
        canChipFromLie: false,
      };
    }

    if (this.hitTotoro) {
      return {
        type: 'totoro-blessed',
        title: "Totoro's Blessing!",
        subtitle: 'A beam of ancient light shines down from the heavens! +1000 short-game luck.',
        distanceToPin,
        strokes,
        surface: 'ocean',
        canChipFromLie: false,
      };
    }

    if (this.inWater || surface === 'ocean') {
      return {
        type: 'water',
        title: 'Coastal Splash!',
        subtitle: 'The turtles appreciate the gift. Tee up another one!',
        distanceToPin,
        strokes,
        surface: 'ocean',
        canChipFromLie: false,
      };
    }

    if (surface === 'green') {
      const bankNote = this.hitLaptop ? ' (Banked off the MacBook!)' : '';
      return {
        type: 'green',
        title: distanceToPin < 2.2 ? 'Tap-In Range!' : 'On the Green!',
        subtitle: `${formatGolfDistance(distanceToPin, true)} to the pin${bankNote}`,
        distanceToPin,
        strokes,
        surface,
        canChipFromLie: true,
      };
    }

    if (this.hitLaptop) {
      return {
        type: 'laptop-hit',
        title: 'MacBook Bank Shot!',
        subtitle: `Shipped a ball off the keyboard! ${formatGolfDistance(distanceToPin, false)} from the pin.`,
        distanceToPin,
        strokes,
        surface,
        canChipFromLie: true,
      };
    }

    if (surface === 'bunker') {
      return {
        type: 'bunker',
        title: 'In the Bunker',
        subtitle: `${formatGolfDistance(distanceToPin, false)} out — splash it softly from the sand.`,
        distanceToPin,
        strokes,
        surface,
        canChipFromLie: true,
      };
    }

    if (surface === 'beach') {
      return {
        type: 'beach',
        title: 'Beach Break!',
        subtitle: `Landed near the surfboard — ${formatGolfDistance(distanceToPin, false)} to the pin.`,
        distanceToPin,
        strokes,
        surface,
        canChipFromLie: true,
      };
    }

    if (surface === 'fairway' || surface === 'tee' || surface === 'patio') {
      return {
        type: 'fairway',
        title: surface === 'patio' ? 'On the Patio' : 'Clean Fairway',
        subtitle: `${formatGolfDistance(distanceToPin, false)} left — dial in that 60° lob wedge.`,
        distanceToPin,
        strokes,
        surface,
        canChipFromLie: true,
      };
    }

    return {
      type: 'rough',
      title: 'In the Rough',
      subtitle: `${formatGolfDistance(distanceToPin, false)} to the flag — chip back onto the green!`,
      distanceToPin,
      strokes,
      surface,
      canChipFromLie: true,
    };
  }
}
