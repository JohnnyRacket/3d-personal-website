import { useEffect, useMemo, useRef, useState } from 'react';
import { Compass } from 'lucide-react';
import { HudOverlay } from './components/HudOverlay';
import { LandmarkModal } from './components/LandmarkModal';
import { PROFILE } from './config/profile';
import { GolfWorldEngine } from './scene/GolfWorldEngine';
import type { GameStateSnapshot, LaptopTab, WorldActions } from './types/game';

const INITIAL_STATE: GameStateSnapshot = {
  mode: 'explore',
  activeLandmark: null,
  hoveredLandmark: null,
  laptopTab: 'about',
  muted: false,
  strokes: 0,
  bestScore: null,
  coffeeMakes: 0,
  holesMade: 0,
  aimAngleDeg: 0,
  distanceToPin: 36,
  ballSurface: 'tee',
  chargePower: 0,
  lastOutcome: null,
  hintDismissed: false,
  hasDraggedAim: false,
  hitLaptopThisShot: false,
  discoveredSecrets: [],
  newlyDiscoveredSecret: null,
  timeOfDay: 'day',
  wind: { level: 'calm', enabled: false, speedMph: 0, directionDeg: 0, vx: 0, vz: 0 },
  sceneReady: false,
};

const AIM_KEY_RATE_RAD_PER_SEC = 1.6;

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export function App() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const actionsRef = useRef<WorldActions | null>(null);
  const [state, setState] = useState<GameStateSnapshot>(INITIAL_STATE);
  const stateRef = useRef<GameStateSnapshot>(INITIAL_STATE);
  stateRef.current = state;

  const [webglError, setWebglError] = useState<string | null>(null);

  const actions = useMemo<WorldActions>(
    () => ({
      enterGolfMode: () => actionsRef.current?.enterGolfMode(),
      exitGolfMode: () => actionsRef.current?.exitGolfMode(),
      resetCamera: () => actionsRef.current?.resetCamera(),
      toggleMute: () => actionsRef.current?.toggleMute(),
      setAimAngleDelta: (deltaRad: number) => actionsRef.current?.setAimAngleDelta(deltaRad),
      setAimAngle: (rad: number) => actionsRef.current?.setAimAngle(rad),
      aimAtLandmark: (target: 'pin' | 'coffee' | 'beach') =>
        actionsRef.current?.aimAtLandmark(target),
      startCharge: () => actionsRef.current?.startCharge(),
      releaseCharge: () => actionsRef.current?.releaseCharge(),
      cancelCharge: () => actionsRef.current?.cancelCharge(),
      teeUpAgain: () => actionsRef.current?.teeUpAgain(),
      chipFromLie: () => actionsRef.current?.chipFromLie(),
      closeLandmark: () => actionsRef.current?.closeLandmark(),
      openLaptop: () => actionsRef.current?.openLaptop(),
      openLandmark: (id: 'laptop' | 'coffee' | 'surfboard' | 'totoro' | 'zuko') =>
        actionsRef.current?.openLandmark(id),
      setLaptopTab: (tab: LaptopTab) => actionsRef.current?.setLaptopTab(tab),
      setTerminalView: (view) => actionsRef.current?.setTerminalView(view),
      triggerLandmarkAnimation: (id: 'laptop' | 'coffee' | 'surfboard' | 'totoro' | 'zuko') =>
        actionsRef.current?.triggerLandmarkAnimation(id),
      dismissHint: () => actionsRef.current?.dismissHint(),
      toggleTimeOfDay: () => actionsRef.current?.toggleTimeOfDay(),
      toggleWind: () => actionsRef.current?.toggleWind(),
      setWindLevel: (level) => actionsRef.current?.setWindLevel(level),
      rerollWind: () => actionsRef.current?.rerollWind(),
      clearNewSecret: () => actionsRef.current?.clearNewSecret(),
    }),
    [],
  );

  // Mount GolfWorldEngine safely under React 18 StrictMode
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let engine: GolfWorldEngine | null = null;
    try {
      engine = new GolfWorldEngine(container, (snapshot: GameStateSnapshot) => {
        setState(snapshot);
      });
      actionsRef.current = engine.actions;
      setWebglError(null);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unable to start the 3D WebGL scene.';
      setWebglError(message);
    }

    return () => {
      actionsRef.current = null;
      if (engine) {
        engine.dispose();
        engine = null;
      }
    };
  }, []);

  // Global keyboard shortcuts with smooth aim rotation
  useEffect(() => {
    const heldAimKeys = new Set<'left' | 'right'>();
    let aimRafId: number | null = null;
    let lastTs = 0;
    let spaceCharging = false;

    const stopAimLoop = () => {
      if (aimRafId !== null) {
        cancelAnimationFrame(aimRafId);
        aimRafId = null;
      }
    };

    const tickAimLoop = (now: number) => {
      if (heldAimKeys.size === 0 || stateRef.current.mode !== 'golf-aim') {
        stopAimLoop();
        return;
      }
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      const dir = (heldAimKeys.has('right') ? 1 : 0) - (heldAimKeys.has('left') ? 1 : 0);
      if (dir !== 0) {
        actionsRef.current?.setAimAngleDelta(dir * AIM_KEY_RATE_RAD_PER_SEC * dt);
      }
      aimRafId = requestAnimationFrame(tickAimLoop);
    };

    const startAimLoop = () => {
      if (aimRafId !== null) return;
      lastTs = performance.now();
      aimRafId = requestAnimationFrame(tickAimLoop);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;
      const currentMode = stateRef.current.mode;

      if (e.code === 'Space') {
        if (currentMode === 'golf-aim' || currentMode === 'golf-charging') {
          e.preventDefault();
          if (!e.repeat && currentMode === 'golf-aim') {
            spaceCharging = true;
            actionsRef.current?.startCharge();
          }
        }
        return;
      }

      if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        if (currentMode === 'golf-aim') {
          e.preventDefault();
          heldAimKeys.add('left');
          startAimLoop();
        }
        return;
      }

      if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        if (currentMode === 'golf-aim') {
          e.preventDefault();
          heldAimKeys.add('right');
          startAimLoop();
        }
        return;
      }

      if (e.code === 'Escape') {
        if (currentMode === 'focus-landmark') {
          e.preventDefault();
          actionsRef.current?.closeLandmark();
        } else if (currentMode === 'golf-charging') {
          e.preventDefault();
          spaceCharging = false;
          actionsRef.current?.cancelCharge();
        } else if (
          currentMode === 'golf-aim' ||
          currentMode === 'golf-flight' ||
          currentMode === 'golf-result'
        ) {
          e.preventDefault();
          actionsRef.current?.exitGolfMode();
        }
        return;
      }

      if (e.code === 'KeyR' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        actionsRef.current?.resetCamera();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        if (spaceCharging || stateRef.current.mode === 'golf-charging') {
          e.preventDefault();
          spaceCharging = false;
          actionsRef.current?.releaseCharge();
        }
        return;
      }

      if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
        heldAimKeys.delete('left');
        if (heldAimKeys.size === 0) stopAimLoop();
        return;
      }

      if (e.code === 'ArrowRight' || e.code === 'KeyD') {
        heldAimKeys.delete('right');
        if (heldAimKeys.size === 0) stopAimLoop();
      }
    };

    const onWindowBlur = () => {
      heldAimKeys.clear();
      stopAimLoop();
      if (spaceCharging || stateRef.current.mode === 'golf-charging') {
        spaceCharging = false;
        actionsRef.current?.cancelCharge();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);

    return () => {
      stopAimLoop();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
    };
  }, []);

  if (webglError) {
    return (
      <main className="webgl-fallback">
        <div className="club-card webgl-fallback-card">
          <div className="island-badge-crest" style={{ width: 52, height: 52 }} aria-hidden="true">
            <Compass size={26} strokeWidth={2.4} />
          </div>
          <h1 className="landmark-title">{PROFILE.name} — {PROFILE.courseName}</h1>
          <p className="bio-paragraph">
            This interactive 3D coastal island needs WebGL to render. Your browser or device paused
            3D graphics ({webglError}).
          </p>
          <p className="project-summary">{PROFILE.tagline}</p>
          <div className="socials-row" style={{ justifyContent: 'center' }}>
            {PROFILE.socials.map((social) => {
              const isExternal = social.url.startsWith('http');
              return (
                <a
                  key={social.label}
                  className="social-link"
                  href={social.url}
                  target={isExternal ? '_blank' : undefined}
                  rel={isExternal ? 'noopener noreferrer' : undefined}
                >
                  {social.label}
                </a>
              );
            })}
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="app-shell">
      <div
        ref={containerRef}
        className={`world-canvas-container${state.sceneReady ? ' is-ready' : ''}`}
        aria-label="Interactive 3D coastal Par 3 golf island"
      />
      <HudOverlay state={state} actions={actions} />
      <LandmarkModal state={state} actions={actions} />
    </main>
  );
}
