export type GameMode =
  | 'explore'
  | 'golf-aim'
  | 'golf-charging'
  | 'golf-flight'
  | 'golf-result'
  | 'focus-landmark';

export type InteractableId = 'golfer' | 'laptop' | 'coffee' | 'surfboard' | 'flag' | 'totoro' | 'zuko';

export type SurfaceType =
  | 'ocean'
  | 'beach'
  | 'rough'
  | 'fairway'
  | 'green'
  | 'bunker'
  | 'tee'
  | 'patio';

export type LaptopTab = 'about' | 'projects' | 'stack' | 'terminal';

export type TerminalLineKind = 'cmd' | 'ok' | 'out' | 'err' | 'muted' | 'dir' | 'accent';

export interface TerminalLineItem {
  kind: TerminalLineKind;
  text: string;
}

export interface LaptopTerminalView {
  lines: TerminalLineItem[];
  input: string;
  focused: boolean;
  cwd: string;
  scrollOffset: number;
}

export type SecretId =
  | 'hole-in-one'
  | 'coffee-cup'
  | 'bank-shot'
  | 'zuko-stole'
  | 'sandworm'
  | 'shark-caught'
  | 'totoro-blessed';

export type TimeOfDay = 'day' | 'golden';

export type WindLevel = 'calm' | 'breeze' | 'strong';

export interface WindState {
  level: WindLevel;
  enabled: boolean;
  speedMph: number;
  directionDeg: number;
  vx: number;
  vz: number;
}

export type ShotOutcomeType =
  | 'hole-in-one'
  | 'birdie-or-in'
  | 'coffee-cup'
  | 'green'
  | 'bunker'
  | 'water'
  | 'laptop-hit'
  | 'fairway'
  | 'rough'
  | 'beach'
  | 'zuko-stole'
  | 'totoro-blessed'
  | 'sandworm'
  | 'shark-caught';

export interface ShotOutcome {
  type: ShotOutcomeType;
  title: string;
  subtitle: string;
  distanceToPin: number;
  strokes: number;
  surface: SurfaceType;
  canChipFromLie: boolean;
  dunked?: boolean;
}

export interface GameStateSnapshot {
  mode: GameMode;
  activeLandmark: InteractableId | null;
  hoveredLandmark: InteractableId | null;
  laptopTab: LaptopTab;
  muted: boolean;
  strokes: number;
  bestScore: number | null;
  coffeeMakes: number;
  holesMade: number;
  aimAngleDeg: number;
  distanceToPin: number;
  ballSurface: SurfaceType;
  chargePower: number;
  lastOutcome: ShotOutcome | null;
  hintDismissed: boolean;
  hasDraggedAim: boolean;
  hitLaptopThisShot: boolean;
  discoveredSecrets: SecretId[];
  newlyDiscoveredSecret: SecretId | null;
  timeOfDay: TimeOfDay;
  wind: WindState;
  sceneReady: boolean;
}

export interface WorldActions {
  enterGolfMode: () => void;
  exitGolfMode: () => void;
  resetCamera: () => void;
  toggleMute: () => void;
  setAimAngleDelta: (deltaRad: number) => void;
  setAimAngle: (rad: number) => void;
  aimAtLandmark: (target: 'pin' | 'coffee' | 'beach') => void;
  startCharge: () => void;
  releaseCharge: () => void;
  cancelCharge: () => void;
  teeUpAgain: () => void;
  chipFromLie: () => void;
  closeLandmark: () => void;
  openLaptop: () => void;
  openLandmark: (id: 'laptop' | 'coffee' | 'surfboard' | 'totoro' | 'zuko') => void;
  setLaptopTab: (tab: LaptopTab) => void;
  setTerminalView: (view: LaptopTerminalView) => void;
  triggerLandmarkAnimation: (id: 'laptop' | 'coffee' | 'surfboard' | 'totoro' | 'zuko') => void;
  dismissHint: () => void;
  toggleTimeOfDay: () => void;
  toggleWind: () => void;
  setWindLevel: (level: WindLevel) => void;
  rerollWind: () => void;
  clearNewSecret: () => void;
}
