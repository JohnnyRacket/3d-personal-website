import { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Coffee,
  Compass,
  Flag,
  Flame,
  Laptop,
  PawPrint,
  Play,
  RotateCcw,
  Sun,
  Sunset,
  Trophy,
  Volume2,
  VolumeX,
  Waves,
  Wind,
  X,
} from 'lucide-react';
import { PROFILE } from '../config/profile';
import { ISLAND_SECRETS, SECRET_BY_ID } from '../config/secrets';
import { formatGolfDistance } from '../golf/formatDistance';
import type { GameStateSnapshot, InteractableId, ShotOutcomeType, WorldActions } from '../types/game';
import { SecretsDrawer } from './SecretsDrawer';
import { TreasureChestIcon } from './TreasureChestIcon';

interface HudOverlayProps {
  state: GameStateSnapshot;
  actions: WorldActions;
}

const RING_RADIUS = 46;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const AIM_STEP_RAD = 0.08;
const AIM_HOLD_RATE_RAD_PER_SEC = 1.45;

function clamp01(value: number): number {
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

function lerpChannel(a: number, b: number, t: number): number {
  return Math.round(a + (b - a) * t);
}

function getPowerColor(power: number): { main: string; deep: string } {
  const p = clamp01(power);
  // Emerald #49B555 -> Golden Sun #F2A93B -> Coral #E85D4A
  if (p <= 0.55) {
    const t = p / 0.55;
    const r = lerpChannel(0x49, 0xf2, t);
    const g = lerpChannel(0xb5, 0xa9, t);
    const b = lerpChannel(0x55, 0x3b, t);
    return {
      main: `rgb(${r}, ${g}, ${b})`,
      deep: `rgb(${Math.max(0, r - 38)}, ${Math.max(0, g - 38)}, ${Math.max(0, b - 26)})`,
    };
  }
  const t = (p - 0.55) / 0.45;
  const r = lerpChannel(0xf2, 0xe8, t);
  const g = lerpChannel(0xa9, 0x5d, t);
  const b = lerpChannel(0x3b, 0x4a, t);
  return {
    main: `rgb(${r}, ${g}, ${b})`,
    deep: `rgb(${Math.max(0, r - 38)}, ${Math.max(0, g - 36)}, ${Math.max(0, b - 24)})`,
  };
}

const HOVER_LABELS: Record<InteractableId, string> = {
  golfer: 'Golfer · Click to chip',
  laptop: 'MacBook · Portfolio & Projects',
  coffee: 'Giant Cortado · Click or chip into it',
  surfboard: 'Surfboard · Call in a wave',
  flag: 'Hole 1 Pin · Par 3',
  totoro: 'Ancient Sea Guardian · Secret',
  zuko: "Zuko's Cave · Meet Zuko",
};

interface OutcomeVisual {
  icon: typeof Flag;
  bg: string;
  color: string;
  cardClass: string;
  confetti: boolean;
}

function getOutcomeVisual(type: ShotOutcomeType): OutcomeVisual {
  switch (type) {
    case 'hole-in-one':
    case 'birdie-or-in':
      return {
        icon: Trophy,
        bg: '#FFF0C2',
        color: '#B87209',
        cardClass: 'result-card-celebrate',
        confetti: true,
      };
    case 'coffee-cup':
      return {
        icon: Coffee,
        bg: '#EFE2D6',
        color: '#4A2C20',
        cardClass: 'result-card-coffee',
        confetti: true,
      };
    case 'water':
      return {
        icon: Waves,
        bg: '#DFF5FA',
        color: '#1A839E',
        cardClass: 'result-card-water',
        confetti: false,
      };
    case 'laptop-hit':
      return {
        icon: Laptop,
        bg: '#E2F3FB',
        color: '#1E3A2F',
        cardClass: '',
        confetti: false,
      };
    case 'zuko-stole':
      return {
        icon: PawPrint,
        bg: '#DCF7E2',
        color: '#20633A',
        cardClass: '',
        confetti: false,
      };
    case 'totoro-blessed':
      return {
        icon: Sun,
        bg: '#FFF3C4',
        color: '#A66D05',
        cardClass: 'result-card-celebrate',
        confetti: true,
      };
    case 'sandworm':
      return {
        icon: Flame,
        bg: '#F9DFC2',
        color: '#8A4512',
        cardClass: '',
        confetti: false,
      };
    case 'shark-caught':
      return {
        icon: Waves,
        bg: '#D5F2FA',
        color: '#0D6E8A',
        cardClass: 'result-card-water',
        confetti: true,
      };
    case 'bunker':
    case 'beach':
      return {
        icon: Sun,
        bg: '#FAECCE',
        color: '#9C6D1E',
        cardClass: '',
        confetti: false,
      };
    case 'green':
    case 'fairway':
    case 'rough':
    default:
      return {
        icon: Flag,
        bg: '#E2F6E4',
        color: '#328C3D',
        cardClass: '',
        confetti: false,
      };
  }
}

const CONFETTI_PIECES = [
  { left: '8%', color: '#F2A93B', delay: '0s' },
  { left: '20%', color: '#E85D4A', delay: '0.08s' },
  { left: '34%', color: '#49B555', delay: '0.04s' },
  { left: '48%', color: '#29A9C9', delay: '0.12s' },
  { left: '62%', color: '#F2A93B', delay: '0.06s' },
  { left: '76%', color: '#E85D4A', delay: '0.15s' },
  { left: '89%', color: '#49B555', delay: '0.02s' },
] as const;

export function HudOverlay({ state, actions }: HudOverlayProps) {
  const {
    mode,
    muted,
    strokes,
    bestScore,
    coffeeMakes,
    holesMade,
    chargePower,
    distanceToPin,
    ballSurface,
    lastOutcome,
    discoveredSecrets,
    newlyDiscoveredSecret,
    timeOfDay,
    wind,
  } = state;
  const [secretsOpen, setSecretsOpen] = useState(false);
  const isTouchDevice =
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(pointer: coarse)').matches);

  const isGolfMode =
    mode === 'golf-aim' ||
    mode === 'golf-charging' ||
    mode === 'golf-flight' ||
    mode === 'golf-result';
  const isCharging = mode === 'golf-charging';
  const showGolfDock = mode === 'golf-aim' || mode === 'golf-charging';

  const holdRafRef = useRef<number | null>(null);
  const holdLastTsRef = useRef<number>(0);
  const holdDirRef = useRef<number>(0);
  const actionsRef = useRef(actions);
  actionsRef.current = actions;

  const stopAimHold = () => {
    holdDirRef.current = 0;
    if (holdRafRef.current !== null) {
      cancelAnimationFrame(holdRafRef.current);
      holdRafRef.current = null;
    }
  };

  const startAimHold = (direction: -1 | 1) => {
    stopAimHold();
    // Immediate tactile nudge on press
    actionsRef.current.setAimAngleDelta(direction * AIM_STEP_RAD);
    holdDirRef.current = direction;
    holdLastTsRef.current = performance.now();

    const step = (now: number) => {
      if (holdDirRef.current === 0) return;
      const dt = Math.min(0.05, (now - holdLastTsRef.current) / 1000);
      holdLastTsRef.current = now;
      actionsRef.current.setAimAngleDelta(holdDirRef.current * AIM_HOLD_RATE_RAD_PER_SEC * dt);
      holdRafRef.current = requestAnimationFrame(step);
    };
    holdRafRef.current = requestAnimationFrame(step);
  };

  useEffect(() => {
    if (!showGolfDock) {
      stopAimHold();
    }
    return () => {
      stopAimHold();
    };
  }, [showGolfDock]);

  const powerClamped = clamp01(chargePower);
  const powerColor = getPowerColor(powerClamped);
  const ringOffset = RING_CIRCUMFERENCE * (1 - (isCharging ? Math.max(0.03, powerClamped) : 0));
  const isPeakPower = isCharging && powerClamped >= 0.85;

  const handleSwingPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore pointer capture errors on unsupported synthetic events
    }
    actions.startCharge();
  };

  const handleSwingPointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    }
    actions.releaseCharge();
  };

  const handleSwingPointerCancel = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    actions.cancelCharge();
  };

  const outcomeVisual = lastOutcome ? getOutcomeVisual(lastOutcome.type) : null;
  const OutcomeIcon = outcomeVisual?.icon ?? Flag;
  const hideResultDistance =
    lastOutcome?.type === 'hole-in-one' ||
    lastOutcome?.type === 'birdie-or-in' ||
    lastOutcome?.type === 'coffee-cup';

  const secretToastButton = newlyDiscoveredSecret ? (
    <button
      type="button"
      className="club-pill secret-toast hud-interactive"
      onClick={() => {
        setSecretsOpen(true);
        actions.clearNewSecret();
      }}
      aria-live="polite"
    >
      <TreasureChestIcon size={16} strokeWidth={2.3} />
      <span>Secret Found: {SECRET_BY_ID[newlyDiscoveredSecret].title}!</span>
    </button>
  ) : null;

  return (
    <div className="hud-layer">
      {/* Top Bar */}
      <div className="hud-top-bar">
        {/* Top-Left Identity & Earned Counters */}
        <div className="island-badge hud-interactive">
          <button
            type="button"
            className="island-name-btn"
            onClick={() => actions.openLaptop()}
            aria-label={`${PROFILE.name} — Open portfolio and socials`}
            title="Open portfolio & socials"
          >
            {PROFILE.name}
          </button>

          <div className="island-counters">
            {isGolfMode && mode !== 'golf-flight' && strokes > 0 && (
              <span className="stat-chip stat-chip-stroke" title="Current strokes">
                <Flag size={13} strokeWidth={2.4} />
                <span>{strokes === 1 ? 'Stroke 1' : `Strokes ${strokes}`}</span>
              </span>
            )}
            {bestScore !== null && (
              <span className="stat-chip stat-chip-best" title="Best hole score">
                <Trophy size={13} strokeWidth={2.4} />
                <span>Best {bestScore}</span>
              </span>
            )}
            {coffeeMakes > 0 && (
              <span className="stat-chip stat-chip-coffee" title="Golf balls landed in the coffee mug">
                <Coffee size={13} strokeWidth={2.4} />
                <span>{coffeeMakes}</span>
              </span>
            )}
            {holesMade > 0 && (
              <span className="stat-chip stat-chip-flag" title="Holes made">
                <Flag size={13} strokeWidth={2.4} />
                <span>{holesMade}</span>
              </span>
            )}
            <button
              type="button"
              className="stat-chip stat-chip-secrets"
              onClick={() => setSecretsOpen(true)}
              aria-label={`Island Secrets: ${discoveredSecrets.length} of ${ISLAND_SECRETS.length} discovered`}
              title="View Island Secrets"
            >
              <TreasureChestIcon size={14} strokeWidth={2.3} />
              <span>{discoveredSecrets.length}/{ISLAND_SECRETS.length}</span>
            </button>
          </div>
        </div>

        {/* Top-Right Controls */}
        <div className="hud-top-right hud-interactive">
          {isGolfMode ? (
            <button
              type="button"
              className="club-btn club-btn-cream hud-play-btn"
              onClick={() => actions.exitGolfMode()}
            >
              <Compass size={16} strokeWidth={2.4} />
              <span>Free Look</span>
            </button>
          ) : (
            <button
              type="button"
              className="club-btn club-btn-emerald hud-play-btn"
              onClick={() => actions.enterGolfMode()}
            >
              <Play size={15} fill="currentColor" strokeWidth={2.2} />
              <span>Play Golf</span>
            </button>
          )}

          <button
            type="button"
            className="club-icon-btn"
            onClick={() => actions.toggleTimeOfDay()}
            aria-label={timeOfDay === 'day' ? 'Switch to Golden Hour' : 'Switch to Sunny Day'}
            title={timeOfDay === 'day' ? 'Switch to Golden Hour' : 'Switch to Sunny Day'}
          >
            {timeOfDay === 'day' ? (
              <Sunset size={18} strokeWidth={2.4} />
            ) : (
              <Sun size={18} strokeWidth={2.4} />
            )}
          </button>

          <button
            type="button"
            className="club-icon-btn"
            onClick={() => actions.resetCamera()}
            aria-label="Reset camera view"
            title="Reset view (R)"
          >
            <RotateCcw size={18} strokeWidth={2.4} />
          </button>

          <button
            type="button"
            className="club-icon-btn"
            onClick={() => actions.toggleMute()}
            aria-label={muted ? 'Unmute sound' : 'Mute sound'}
            title={muted ? 'Unmute sound' : 'Mute sound'}
          >
            {muted ? <VolumeX size={18} strokeWidth={2.4} /> : <Volume2 size={18} strokeWidth={2.4} />}
          </button>
        </div>
      </div>

      {/* Top-Center In-Flight Pill & Secret Discovery Toast */}
      {mode === 'golf-flight' && (
        <div className="hud-top-center">
          <div className="club-pill flight-pill" role="status" aria-live="polite">
            <span className="flight-dot" aria-hidden="true" />
            <span>Watch it fly…</span>
            {strokes > 0 && <span className="stat-chip stat-chip-stroke">Stroke {strokes}</span>}
          </div>
          {secretToastButton && (
            <div className="hud-secret-toast-anchor">{secretToastButton}</div>
          )}
        </div>
      )}
      {mode !== 'golf-flight' && secretToastButton && (
        <div className="hud-top-center">{secretToastButton}</div>
      )}

      {/* Bottom Anchor */}
      <div className="hud-bottom-anchor">
        {/* Desktop Hover Landmark Pill */}
        {mode === 'explore' && state.hoveredLandmark && (
          <div className="club-pill hover-landmark-pill" aria-live="polite">
            {HOVER_LABELS[state.hoveredLandmark]}
          </div>
        )}
        {/* Explore Mode Hint Pill */}
        {mode === 'explore' && !state.hintDismissed && (
          <div className="club-pill hint-pill hud-interactive" role="note">
            <span>
              {isTouchDevice
                ? 'Drag island to look · Tap any landmark'
                : 'Drag to look around · Click me to chip · Explore laptop, coffee & surfboard'}
            </span>
            <button
              type="button"
              className="hint-pill-dismiss"
              onClick={() => actions.dismissHint()}
              aria-label="Dismiss hint"
            >
              <X size={14} strokeWidth={2.6} />
            </button>
          </div>
        )}

        {/* Mobile Quick-Jump Explore Dock (hidden on desktop via CSS) */}
        {mode === 'explore' && (
          <nav className="club-pill mobile-explore-dock hud-interactive" aria-label="Quick explore">
            <button
              type="button"
              className="mobile-explore-chip mobile-explore-chip-primary"
              onClick={() => actions.enterGolfMode()}
            >
              <Play size={14} fill="currentColor" strokeWidth={2.2} aria-hidden="true" />
              <span>Golf</span>
            </button>
            <button
              type="button"
              className="mobile-explore-chip"
              onClick={() => actions.openLandmark('laptop')}
            >
              <Laptop size={14} strokeWidth={2.3} aria-hidden="true" />
              <span>About</span>
            </button>
            <button
              type="button"
              className="mobile-explore-chip"
              onClick={() => actions.openLandmark('coffee')}
            >
              <Coffee size={14} strokeWidth={2.3} aria-hidden="true" />
              <span>Coffee</span>
            </button>
            <button
              type="button"
              className="mobile-explore-chip"
              onClick={() => actions.openLandmark('surfboard')}
            >
              <Waves size={14} strokeWidth={2.3} aria-hidden="true" />
              <span>Beach</span>
            </button>
          </nav>
        )}

        {mode === 'golf-aim' && !state.hasDraggedAim && (
          <div className="club-pill golf-aim-hint" role="note">
            ↔ Drag screen to aim
          </div>
        )}

        {/* Golf Mode Bottom Control Dock */}
        {showGolfDock && (
          <div className="club-card golf-dock hud-interactive" role="group" aria-label="Golf shot controls">
            <div className="golf-dock-meta">
              <span className="golf-club-name">
                60° <span className="hide-xs">Lob </span>Wedge
              </span>
              <span className="golf-distance-readout">
                {formatGolfDistance(distanceToPin, ballSurface === 'green')} to pin
              </span>
              <button
                type="button"
                className={`wind-chip${
                  wind.level === 'strong' ? ' is-strong' : wind.enabled ? ' is-active' : ''
                }`}
                onClick={() => actions.toggleWind()}
                title="Read the flag for wind direction — click to cycle Calm / Breeze / Strong"
                aria-label="Read the flag for wind direction — click to cycle Calm / Breeze / Strong"
                aria-pressed={wind.enabled}
              >
                <Wind size={12} strokeWidth={2.5} aria-hidden="true" />
                {wind.level === 'strong' ? (
                  <span>Strong · {wind.speedMph} mph</span>
                ) : wind.enabled ? (
                  <span>Breeze · {wind.speedMph} mph</span>
                ) : (
                  <span>Calm</span>
                )}
              </button>
            </div>

            <div className="golf-divider" aria-hidden="true" />

            <div className="golf-mobile-row">
              <div className="golf-targets-group" role="group" aria-label="Quick targets">
                <button
                  type="button"
                  className="target-chip"
                  onClick={() => actions.aimAtLandmark('pin')}
                >
                  <Flag size={13} strokeWidth={2.4} />
                  <span>Pin</span>
                </button>
                <button
                  type="button"
                  className="target-chip"
                  onClick={() => actions.aimAtLandmark('coffee')}
                >
                  <Coffee size={13} strokeWidth={2.4} />
                  <span>Coffee</span>
                </button>
                <button
                  type="button"
                  className="target-chip"
                  onClick={() => actions.aimAtLandmark('beach')}
                >
                  <Waves size={13} strokeWidth={2.4} />
                  <span>Beach</span>
                </button>
              </div>

              <div className="golf-aim-group" role="group" aria-label="Adjust aim">
                <button
                  type="button"
                  className="aim-nudge-btn"
                  aria-label="Aim left"
                  title="Aim left (A / Left Arrow)"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    startAimHold(-1);
                  }}
                  onPointerUp={stopAimHold}
                  onPointerLeave={stopAimHold}
                  onPointerCancel={stopAimHold}
                  onContextMenu={(e) => e.preventDefault()}
                >
                  <ChevronLeft size={20} strokeWidth={2.6} />
                </button>
                <button
                  type="button"
                  className="aim-nudge-btn"
                  aria-label="Aim right"
                  title="Aim right (D / Right Arrow)"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    startAimHold(1);
                  }}
                  onPointerUp={stopAimHold}
                  onPointerLeave={stopAimHold}
                  onPointerCancel={stopAimHold}
                  onContextMenu={(e) => e.preventDefault()}
                >
                  <ChevronRight size={20} strokeWidth={2.6} />
                </button>
              </div>
            </div>

            <div className={`swing-button-wrap${isPeakPower ? ' is-peak' : ''}`}>
              {isCharging && (
                <div
                  className="swing-power-callout"
                  style={{ borderColor: powerColor.deep }}
                  aria-hidden="true"
                >
                  <span className="swing-power-callout-pct" style={{ color: powerColor.deep }}>
                    {Math.round(powerClamped * 100)}%
                  </span>
                  <span className="swing-power-callout-bar">
                    <span
                      className="swing-power-callout-fill"
                      style={{ width: `${Math.round(powerClamped * 100)}%`, background: powerColor.main }}
                    />
                  </span>
                </div>
              )}
              <svg
                className="stamina-ring"
                viewBox="0 0 112 112"
                aria-hidden="true"
              >
                <circle className="stamina-ring-outer" cx="56" cy="56" r={RING_RADIUS} />
                <circle className="stamina-ring-track" cx="56" cy="56" r={RING_RADIUS} />
                <circle
                  className="stamina-ring-arc"
                  cx="56"
                  cy="56"
                  r={RING_RADIUS}
                  stroke={isCharging ? powerColor.main : '#49B555'}
                  strokeDasharray={RING_CIRCUMFERENCE}
                  strokeDashoffset={ringOffset}
                />
              </svg>

              <button
                type="button"
                className={`swing-button${isCharging ? ' is-charging' : ''}`}
                style={{
                  touchAction: 'none',
                  background: isCharging
                    ? powerColor.main
                    : 'linear-gradient(180deg, #59C866 0%, #49B555 100%)',
                  borderColor: isCharging ? powerColor.deep : '#328C3D',
                  boxShadow: isCharging
                    ? `0 2px 0 ${powerColor.deep}, 0 6px 16px rgba(24, 52, 46, 0.25)`
                    : '0 5px 0 #328C3D, 0 10px 20px rgba(24, 52, 46, 0.25)',
                  color: isCharging && powerClamped > 0.35 && powerClamped < 0.72 ? '#342107' : '#FFFDF8',
                }}
                onPointerDown={handleSwingPointerDown}
                onPointerUp={handleSwingPointerUp}
                onPointerCancel={handleSwingPointerCancel}
                onContextMenu={(e) => e.preventDefault()}
                aria-label={isCharging ? 'Release to swing' : 'Hold to swing'}
              >
                {isCharging ? (
                  <>
                    <span className="swing-button-power">{Math.round(powerClamped * 100)}%</span>
                    <span className="swing-button-sub">Release!</span>
                  </>
                ) : (
                  <span>Hold to Swing</span>
                )}
              </button>
            </div>
          </div>
        )}

        {/* Shot Result Celebration Card */}
        {mode === 'golf-result' && lastOutcome && outcomeVisual && (
          <div
            className={`club-card result-card hud-interactive ${outcomeVisual.cardClass}`}
            role="status"
            aria-live="polite"
          >
            {outcomeVisual.confetti && (
              <div className="result-confetti" aria-hidden="true">
                {CONFETTI_PIECES.map((piece, idx) => (
                  <span
                    key={idx}
                    style={{
                      left: piece.left,
                      background: piece.color,
                      animationDelay: piece.delay,
                    }}
                  />
                ))}
              </div>
            )}

            <div className="result-header">
              <div
                className="result-icon-badge"
                style={{ background: outcomeVisual.bg, color: outcomeVisual.color }}
                aria-hidden="true"
              >
                <OutcomeIcon size={24} strokeWidth={2.4} />
              </div>
              <div className="result-copy">
                <h2 className="result-title">{lastOutcome.title}</h2>
                <p className="result-subtitle">{lastOutcome.subtitle}</p>
              </div>
            </div>

            <div className="result-metrics">
              <span className="result-metric-pill">
                <Flag size={13} strokeWidth={2.4} />
                <span>
                  {lastOutcome.strokes === 1 ? '1 stroke' : `${lastOutcome.strokes} strokes`}
                </span>
              </span>
              {!hideResultDistance && (
                <span className="result-metric-pill">
                  <span>{formatGolfDistance(lastOutcome.distanceToPin, lastOutcome.surface === 'green')} from pin</span>
                </span>
              )}
            </div>

            <div className="result-actions">
              {lastOutcome.canChipFromLie && (
                <button
                  type="button"
                  className="club-btn club-btn-emerald"
                  onClick={() => actions.chipFromLie()}
                >
                  Chip From Here
                </button>
              )}
              <button
                type="button"
                className={`club-btn ${lastOutcome.canChipFromLie ? 'club-btn-sun' : 'club-btn-emerald'}`}
                onClick={() => actions.teeUpAgain()}
              >
                Tee Up Again
              </button>
              <button
                type="button"
                className="club-btn club-btn-cream"
                onClick={() => actions.exitGolfMode()}
              >
                Free Look
              </button>
            </div>
          </div>
        )}
      </div>

      <SecretsDrawer
        open={secretsOpen}
        onClose={() => setSecretsOpen(false)}
        discovered={discoveredSecrets}
      />
    </div>
  );
}
