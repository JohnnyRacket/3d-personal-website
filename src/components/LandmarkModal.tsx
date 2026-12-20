import {
  Coffee,
  Flag,
  Play,
  Sparkles,
  Waves,
  X,
} from 'lucide-react';
import { PROFILE } from '../config/profile';
import type { GameStateSnapshot, WorldActions } from '../types/game';
import { InteractiveTerminal } from './InteractiveTerminal';

interface LandmarkModalProps {
  state: GameStateSnapshot;
  actions: WorldActions;
}

export function LandmarkModal({ state, actions }: LandmarkModalProps) {
  if (state.mode !== 'focus-landmark') {
    return null;
  }

  const { activeLandmark, laptopTab, coffeeMakes } = state;

  if (
    activeLandmark !== 'laptop' &&
    activeLandmark !== 'coffee' &&
    activeLandmark !== 'surfboard' &&
    activeLandmark !== 'totoro' &&
    activeLandmark !== 'zuko'
  ) {
    return null;
  }

  if (activeLandmark === 'laptop') {
    return laptopTab === 'terminal' ? (
      <InteractiveTerminal state={state} actions={actions} />
    ) : null;
  }

  if (activeLandmark === 'coffee') {
    return (
      <div className="landmark-overlay">
        <section
          className="club-card landmark-panel landmark-panel-compact"
          role="dialog"
          aria-label="Giant coffee cup"
        >
          <div className="compact-landmark-top">
            <div className="compact-landmark-title-wrap">
              <div
                className="compact-landmark-icon"
                style={{ background: '#EFE2D6', color: '#4A2C20' }}
                aria-hidden="true"
              >
                <Coffee size={23} strokeWidth={2.4} />
              </div>
              <div className="landmark-heading-group">
                <h2 className="landmark-title">{PROFILE.coffeeOrder}</h2>
                <p className="landmark-subtitle">Island espresso landmark</p>
              </div>
            </div>
            <button
              type="button"
              className="landmark-close-btn"
              onClick={() => actions.closeLandmark()}
              aria-label="Close coffee card"
            >
              <X size={17} strokeWidth={2.6} />
            </button>
          </div>

          <p className="bio-paragraph">{PROFILE.coffeeTrivia}</p>

          <div className="result-metrics">
            <span className="stat-chip stat-chip-coffee">
              <Coffee size={13} strokeWidth={2.4} />
              <span>
                {coffeeMakes === 1 ? '1 mug sink' : `${coffeeMakes} mug sinks`}
              </span>
            </span>
          </div>

          <div className="compact-landmark-actions">
            <button
              type="button"
              className="club-btn club-btn-espresso"
              onClick={() => actions.triggerLandmarkAnimation('coffee')}
            >
              <Coffee size={15} strokeWidth={2.4} />
              <span>Steaming Hop</span>
            </button>
            <button
              type="button"
              className="club-btn club-btn-emerald"
              onClick={() => {
                actions.enterGolfMode();
                actions.aimAtLandmark('coffee');
              }}
            >
              <Flag size={15} strokeWidth={2.4} />
              <span>Try Chipping Into It</span>
            </button>
          </div>
        </section>
      </div>
    );
  }

  if (activeLandmark === 'totoro') {
    return (
      <div className="landmark-overlay">
        <section
          className="club-card landmark-panel landmark-panel-compact"
          role="dialog"
          aria-label="Giant stone guardian statue"
        >
          <div className="compact-landmark-top">
            <div className="compact-landmark-title-wrap">
              <div
                className="compact-landmark-icon"
                style={{ background: '#DFEFE4', color: '#2F6B4F' }}
                aria-hidden="true"
              >
                <Sparkles size={23} strokeWidth={2.4} />
              </div>
              <div className="landmark-heading-group">
                <h2 className="landmark-title">Ancient Sea Guardian</h2>
                <p className="landmark-subtitle">Secret easter egg found</p>
              </div>
            </div>
            <button
              type="button"
              className="landmark-close-btn"
              onClick={() => actions.closeLandmark()}
              aria-label="Close guardian card"
            >
              <X size={17} strokeWidth={2.6} />
            </button>
          </div>

          <p className="bio-paragraph">
            You spun all the way around and spotted the moss-covered forest spirit watching over the
            tee box. Give him a tap whenever you need a little luck on your lob wedge.
          </p>

          <div className="compact-landmark-actions">
            <button
              type="button"
              className="club-btn club-btn-emerald"
              onClick={() => actions.triggerLandmarkAnimation('totoro')}
            >
              <Sparkles size={15} strokeWidth={2.4} />
              <span>Awaken Spirit Glow</span>
            </button>
            <button
              type="button"
              className="club-btn club-btn-sun"
              onClick={() => actions.closeLandmark()}
            >
              <Flag size={15} strokeWidth={2.4} />
              <span>Back to Course</span>
            </button>
          </div>
        </section>
      </div>
    );
  }

  if (activeLandmark === 'zuko') {
    return (
      <div className="landmark-overlay">
        <section
          className="club-card landmark-panel landmark-panel-compact"
          role="dialog"
          aria-label="Zuko's cave"
        >
          <div className="compact-landmark-top">
            <div className="compact-landmark-title-wrap">
              <div
                className="compact-landmark-icon"
                style={{ background: '#DCF7E2', color: '#20633A' }}
                aria-hidden="true"
              >
                <Sparkles size={23} strokeWidth={2.4} />
              </div>
              <div className="landmark-heading-group">
                <h2 className="landmark-title">Zuko&apos;s Cave</h2>
                <p className="landmark-subtitle">Brown tabby · Green eyes</p>
              </div>
            </div>
            <button
              type="button"
              className="landmark-close-btn"
              onClick={() => actions.closeLandmark()}
              aria-label="Close Zuko's cave card"
            >
              <X size={17} strokeWidth={2.6} />
            </button>
          </div>

          <p className="bio-paragraph">
            John&apos;s mischievous brown tabby keeps watch behind the green with glowing green eyes.
            Hit a chip past the pin into his clearing and he&apos;ll sprint out, steal your golf
            ball, and bolt right back inside!
          </p>

          <div className="compact-landmark-actions">
            <button
              type="button"
              className="club-btn club-btn-emerald"
              onClick={() => actions.triggerLandmarkAnimation('zuko')}
            >
              <Sparkles size={15} strokeWidth={2.4} />
              <span>Call Zuko Out</span>
            </button>
            <button
              type="button"
              className="club-btn club-btn-sun"
              onClick={() => actions.closeLandmark()}
            >
              <Flag size={15} strokeWidth={2.4} />
              <span>Back to Course</span>
            </button>
          </div>
        </section>
      </div>
    );
  }

  // activeLandmark === 'surfboard'
  return (
    <div className="landmark-overlay">
      <section
        className="club-card landmark-panel landmark-panel-compact"
        role="dialog"
        aria-label="Beach surfboard"
      >
        <div className="compact-landmark-top">
          <div className="compact-landmark-title-wrap">
            <div
              className="compact-landmark-icon"
              style={{ background: '#DFF5FA', color: '#1A839E' }}
              aria-hidden="true"
            >
              <Waves size={23} strokeWidth={2.4} />
            </div>
            <div className="landmark-heading-group">
              <h2 className="landmark-title">{PROFILE.surfBreak}</h2>
              <p className="landmark-subtitle">Sunny beach hangout</p>
            </div>
          </div>
          <button
            type="button"
            className="landmark-close-btn"
            onClick={() => actions.closeLandmark()}
            aria-label="Close surfboard card"
          >
            <X size={17} strokeWidth={2.6} />
          </button>
        </div>

        <p className="bio-paragraph">{PROFILE.surfTrivia}</p>

        <div className="compact-landmark-actions">
          <button
            type="button"
            className="club-btn club-btn-sky"
            onClick={() => actions.triggerLandmarkAnimation('surfboard')}
          >
            <Waves size={15} strokeWidth={2.4} />
            <span>Call in a Wave</span>
          </button>
          <button
            type="button"
            className="club-btn club-btn-sun"
            onClick={() => {
              actions.enterGolfMode();
              actions.aimAtLandmark('beach');
            }}
          >
            <Play size={14} fill="currentColor" strokeWidth={2.2} />
            <span>Chip to the Beach</span>
          </button>
        </div>
      </section>
    </div>
  );
}
