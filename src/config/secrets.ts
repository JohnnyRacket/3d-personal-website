import type { SecretId, TimeOfDay } from '../types/game';

export type SecretIconName =
  | 'trophy'
  | 'coffee'
  | 'laptop'
  | 'cat'
  | 'flame'
  | 'waves'
  | 'sparkles';

export interface IslandSecretDef {
  id: SecretId;
  title: string;
  hint: string;
  unlockedDesc: string;
  icon: SecretIconName;
}

export const ISLAND_SECRETS: readonly IslandSecretDef[] = [
  {
    id: 'hole-in-one',
    title: 'Hole-in-One',
    hint: 'Dial in the 60° lob wedge and drain it straight from the tee.',
    unlockedDesc: 'Aced Hole 1 in a single wedge shot!',
    icon: 'trophy',
  },
  {
    id: 'coffee-cup',
    title: 'Hole-in-Latte',
    hint: 'Lob a high wedge shot into the giant morning coffee mug.',
    unlockedDesc: 'Triggered the pressurized oat-cortado volcano!',
    icon: 'coffee',
  },
  {
    id: 'bank-shot',
    title: 'MacBook Bank Shot',
    hint: 'Ricochet a wedge shot off the giant MacBook screen or keyboard.',
    unlockedDesc: 'Glitched the portfolio MacBook with a golf ball!',
    icon: 'laptop',
  },
  {
    id: 'zuko-stole',
    title: "Zuko's Heist",
    hint: 'Overcook a wedge shot past the green into the dark cave clearing.',
    unlockedDesc: 'Zuko sprinted out of his cave and swiped your ball!',
    icon: 'cat',
  },
  {
    id: 'sandworm',
    title: 'Shai-Hulud',
    hint: 'Land a shot in the deep greenside sand bunker.',
    unlockedDesc: 'Walked with rhythm — the bunker sandworm claimed your ball!',
    icon: 'flame',
  },
  {
    id: 'shark-caught',
    title: 'Shark Snack',
    hint: 'Send a ball toward the beach umbrella or out over the east surf.',
    unlockedDesc: 'A coastal shark leaped out of the waves and snatched it mid-air!',
    icon: 'waves',
  },
  {
    id: 'totoro-blessed',
    title: "Totoro's Blessing",
    hint: 'Turn 180° behind the tee box and lob one toward the distant sea guardian.',
    unlockedDesc: 'Awakened a beam of ancient heavenly light from the stone guardian!',
    icon: 'sparkles',
  },
] as const;

export const SECRET_BY_ID: Record<SecretId, IslandSecretDef> = ISLAND_SECRETS.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<SecretId, IslandSecretDef>
);

const VALID_SECRET_IDS = new Set<string>(ISLAND_SECRETS.map((s) => s.id));
const STORAGE_KEY = 'par3_island_progress_v1';

export interface PersistedProgress {
  bestScore: number | null;
  coffeeMakes: number;
  holesMade: number;
  muted: boolean;
  discoveredSecrets: SecretId[];
  timeOfDay: TimeOfDay;
}

const DEFAULT_PROGRESS: PersistedProgress = {
  bestScore: null,
  coffeeMakes: 0,
  holesMade: 0,
  muted: false,
  discoveredSecrets: [],
  timeOfDay: 'day',
};

function isFiniteNonNegInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && Number.isInteger(value);
}

export function loadPersistedProgress(): PersistedProgress {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_PROGRESS, discoveredSecrets: [] };
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_PROGRESS, discoveredSecrets: [] };
    }
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return { ...DEFAULT_PROGRESS, discoveredSecrets: [] };
    }
    const obj = parsed as Record<string, unknown>;

    const bestScore =
      obj.bestScore === null || obj.bestScore === undefined
        ? null
        : isFiniteNonNegInt(obj.bestScore) && obj.bestScore >= 1
          ? obj.bestScore
          : null;

    const coffeeMakes = isFiniteNonNegInt(obj.coffeeMakes) ? obj.coffeeMakes : 0;
    const holesMade = isFiniteNonNegInt(obj.holesMade) ? obj.holesMade : 0;
    const muted = typeof obj.muted === 'boolean' ? obj.muted : false;
    const timeOfDay: TimeOfDay = obj.timeOfDay === 'golden' ? 'golden' : 'day';

    const discoveredSecrets: SecretId[] = [];
    if (Array.isArray(obj.discoveredSecrets)) {
      const seen = new Set<SecretId>();
      for (const item of obj.discoveredSecrets) {
        if (typeof item === 'string' && VALID_SECRET_IDS.has(item)) {
          const id = item as SecretId;
          if (!seen.has(id)) {
            seen.add(id);
            discoveredSecrets.push(id);
          }
        }
      }
    }

    return {
      bestScore,
      coffeeMakes,
      holesMade,
      muted,
      discoveredSecrets,
      timeOfDay,
    };
  } catch {
    return { ...DEFAULT_PROGRESS, discoveredSecrets: [] };
  }
}

export function savePersistedProgress(data: PersistedProgress): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}
