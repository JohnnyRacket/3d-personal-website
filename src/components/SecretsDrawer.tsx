import { useEffect } from 'react';
import {
  Check,
  Coffee,
  Flame,
  Laptop,
  Lock,
  PawPrint,
  Sun,
  Trophy,
  Waves,
  X,
} from 'lucide-react';
import { ISLAND_SECRETS, type SecretIconName } from '../config/secrets';
import type { SecretId } from '../types/game';
import { TreasureChestIcon } from './TreasureChestIcon';

interface SecretsDrawerProps {
  open: boolean;
  onClose: () => void;
  discovered: SecretId[];
}

const SECRET_ICONS: Record<SecretIconName, typeof Trophy> = {
  trophy: Trophy,
  coffee: Coffee,
  laptop: Laptop,
  cat: PawPrint,
  flame: Flame,
  waves: Waves,
  sparkles: Sun,
};

export function SecretsDrawer({ open, onClose, discovered }: SecretsDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [open, onClose]);

  if (!open) return null;

  const discoveredSet = new Set<SecretId>(discovered);
  const totalCount = ISLAND_SECRETS.length;
  const discoveredCount = ISLAND_SECRETS.filter((secret) => discoveredSet.has(secret.id)).length;
  const progressPct = totalCount > 0 ? Math.round((discoveredCount / totalCount) * 100) : 0;

  return (
    <div
      className="secrets-modal-backdrop hud-interactive"
      onClick={onClose}
      role="presentation"
    >
      <div
        className="club-card secrets-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Island Secrets"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="secrets-modal-header">
          <div className="secrets-modal-heading">
            <h2
              className="secrets-modal-title"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}
            >
              <TreasureChestIcon size={20} strokeWidth={2.3} />
              <span>Island Secrets</span>
            </h2>
            <p className="secrets-modal-subtitle">
              {discoveredCount} of {totalCount} discovered
            </p>
          </div>
          <button
            type="button"
            className="landmark-close-btn"
            onClick={onClose}
            aria-label="Close Island Secrets"
            title="Close"
          >
            <X size={18} strokeWidth={2.5} aria-hidden="true" />
          </button>
        </div>

        <div
          className="secrets-progress-track"
          role="progressbar"
          aria-valuenow={discoveredCount}
          aria-valuemin={0}
          aria-valuemax={totalCount}
          aria-label="Island secrets discovered"
        >
          <div
            className="secrets-progress-fill"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <ul className="secrets-list">
          {ISLAND_SECRETS.map((secret) => {
            const isUnlocked = discoveredSet.has(secret.id);
            const Icon = SECRET_ICONS[secret.icon];

            if (isUnlocked) {
              return (
                <li
                  key={secret.id}
                  className="secret-row is-unlocked"
                >
                  <div className={`secret-icon-badge secret-icon-${secret.icon}`} aria-hidden="true">
                    <Icon size={18} strokeWidth={2.3} />
                  </div>
                  <div className="secret-copy">
                    <div className="secret-title-row">
                      <span className="secret-title">{secret.title}</span>
                      <span className="secret-check-badge" aria-label="Discovered">
                        <Check size={12} strokeWidth={3} aria-hidden="true" />
                      </span>
                    </div>
                    <p className="secret-desc">{secret.unlockedDesc}</p>
                  </div>
                </li>
              );
            }

            return (
              <li
                key={secret.id}
                className="secret-row is-locked"
              >
                <div className="secret-icon-badge" aria-hidden="true">
                  <Lock size={16} strokeWidth={2.3} />
                </div>
                <div className="secret-copy">
                  <div className="secret-title-row">
                    <span className="secret-title">???</span>
                  </div>
                  <p className="secret-desc">{secret.hint}</p>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
