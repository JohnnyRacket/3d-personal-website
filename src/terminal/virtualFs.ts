import { PROFILE } from '../config/profile';
import { ISLAND_SECRETS } from '../config/secrets';
import type { GameStateSnapshot, LaptopTab, TerminalLineItem } from '../types/game';

export const HOME_DIR = '/home/john';

export interface FsContext {
  state: GameStateSnapshot;
}

export interface VirtualFile {
  type: 'file';
  content: string | ((ctx: FsContext) => string);
  executable?: boolean;
  hidden?: boolean;
  openUrl?: string;
  openTab?: LaptopTab;
  mtime: string;
}

export interface VirtualDir {
  type: 'dir';
  children: Record<string, VirtualNode>;
  hidden?: boolean;
  openTab?: LaptopTab;
  mtime: string;
}

export type VirtualNode = VirtualFile | VirtualDir;

function cardinalFromDeg(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return dirs[idx];
}

function buildProjectMarkdown(index: number): string {
  const p = PROFILE.projects[index];
  if (!p) return '# Not found\n';
  return [
    `# ${p.name}`,
    `${p.year}  ·  ${p.role}  ·  ${p.highlight}`,
    '',
    p.summary,
    '',
    `Stack: ${p.stack.join(', ')}`,
    `Link:  ${p.link}`,
    `Tip:   run "open ${p.id === 'bongocat' ? 'bongocat-buddy.md' : `${p.id}.md`}" to launch it.`,
  ].join('\n');
}

function buildAboutMarkdown(): string {
  const socials = PROFILE.socials.map((s) => `  - ${s.label}: ${s.handle} (${s.url})`).join('\n');
  return [
    `# ${PROFILE.name} — ${PROFILE.role}`,
    `Location: ${PROFILE.location}`,
    '',
    PROFILE.tagline,
    '',
    PROFILE.bio[0],
    '',
    PROFILE.bio[1],
    '',
    'Socials:',
    socials,
  ].join('\n');
}

function buildBagTxt(): string {
  const rows = PROFILE.golfClubs.map((c) => `  ${c.slot.padEnd(12, ' ')} ${c.club}`);
  return [
    '# What\'s In The Bag (WITB)',
    `Handicap: ${PROFILE.handicap}`,
    '',
    ...rows,
    '',
    'On Par 3 Island: rocking the 60° lob wedge exclusively.',
  ].join('\n');
}

function buildCoffeeRecipe(): string {
  return [
    `# ${PROFILE.coffeeOrder}`,
    '',
    'Recipe:',
    '  - Dose:   18g light-roast Ethiopian beans',
    '  - Water:  300g filtered @ 93°C',
    '  - Milk:   velvety steamed oat microfoam',
    '  - Rule:   zero meetings before the first sip',
    '',
    'Bonus: lob a golf ball into the giant mug on the west patio.',
  ].join('\n');
}

function buildHobbiesJson(): string {
  return JSON.stringify(
    {
      golf: 'obsessed',
      coffee: 'giant-mug',
      beach: 'always',
      cat: 'zuko',
      editor: 'vscode + bongo-cat',
    },
    null,
    2
  );
}

function buildStackJson(): string {
  const record: Record<string, string[]> = {};
  for (const grp of PROFILE.stack) {
    record[grp.group] = grp.items;
  }
  return JSON.stringify(record, null, 2);
}

function buildSecretsLog(ctx: FsContext): string {
  const discovered = new Set(ctx.state.discoveredSecrets);
  const lines = [
    `# Island Secrets Log (${discovered.size}/${ISLAND_SECRETS.length} discovered)`,
    '',
  ];
  for (const s of ISLAND_SECRETS) {
    if (discovered.has(s.id)) {
      lines.push(`[x] ${s.title} — ${s.unlockedDesc}`);
    } else {
      lines.push(`[?] ${s.title} — hint: ${s.hint}`);
    }
  }
  return lines.join('\n');
}

function buildWeatherLog(ctx: FsContext): string {
  const { timeOfDay, wind } = ctx.state;
  const sky = timeOfDay === 'golden' ? 'Golden Hour' : 'Sunny Day';
  const tier =
    wind.level === 'strong'
      ? 'STRONG WIND'
      : wind.level === 'breeze'
        ? 'Coastal Breeze'
        : 'Calm Air';
  const windLine = wind.enabled
    ? `${tier} · ${wind.speedMph} mph (check the flag & wisps!)`
    : 'Calm Air · 0 mph (pin straight, zero drift)';
  const condition =
    wind.level === 'strong'
      ? 'Flag snapping taut! Aim upwind and trust your swing.'
      : wind.level === 'breeze'
        ? 'Light draw/fade in play — glance at the pennant.'
        : 'Scoring conditions. Pure dart-throwing weather.';

  return [
    '# Par 3 Island Weather Station',
    `Sky:        ${sky}`,
    `Wind:       ${windLine}`,
    `Bearing:    ${wind.enabled ? `blowing ${cardinalFromDeg(wind.directionDeg)} (visually read the flag!)` : 'n/a'}`,
    `Condition:  ${condition}`,
    '',
    'Commands: "wind breeze", "wind strong", "wind calm", "sunset", "day"',
  ].join('\n');
}

function buildScorecardTxt(ctx: FsContext): string {
  const { bestScore, holesMade, coffeeMakes, discoveredSecrets } = ctx.state;
  return [
    '# Par 3 Island — Hole 1 Scorecard',
    'Course:       Par 3 Island (38 yds · 60° Lob Wedge)',
    `Best Score:   ${bestScore !== null ? bestScore : '—'}`,
    `Holes Made:   ${holesMade}`,
    `Coffee Sinks: ${coffeeMakes}`,
    `Secrets:      ${discoveredSecrets.length}/${ISLAND_SECRETS.length}`,
    '',
    'Tip: run "golf" or "./golf.sh" to tee up!',
  ].join('\n');
}

const PROJECTS_README = [
  '# ~/projects — Open-Source Builds & Web Apps',
  '',
  ...PROFILE.projects.map((p) => {
    const file = p.id === 'bongocat' ? 'bongocat-buddy.md' : `${p.id}.md`;
    return `  ▸ ${file.padEnd(20, ' ')} ${p.name} — ${p.highlight}`;
  }),
  '',
  'Try: "cat bongocat-buddy.md" or "open happygolf.md"',
].join('\n');

const ZUKO_TXT = [
  '  /\\_/\\   ZUKO — Cave Guardian & Brown Tabby',
  ' ( o.o )  Eyes: bright emerald green',
  '  > ^ <   Hobby: stealing overshot golf balls',
  '',
  'Lives in the rocky mountain cave straight behind Hole 1.',
  'Overcook a lob wedge into his clearing and watch him sprint.',
  'Try "zuko" to peek at his cave!',
].join('\n');

const TOTORO_TXT = [
  '# Field Note: Ancient Sea Guardian',
  '',
  'Spin 180° behind the tee box and squint out across the south sea.',
  'A mossy stone spirit watches silently over Hole 1.',
  'Legends say a full-send wedge shot awakens a beam of luck.',
  '',
  'Try "totoro" to pay your respects.',
].join('\n');

const GOLF_SCRIPT = [
  '#!/usr/bin/env bash',
  '# Launches Hole 1 on Par 3 Island with your 60° lob wedge.',
  'echo "Checking flag tension & wind wisps..."',
  'echo "Club selected: 60° Lob Wedge (pure vibes)"',
  'exec /golf --hole=1 --par=3 --club=60-lob',
].join('\n');

const ZSHRC_CONTENT = [
  '# ~/.zshrc — Par 3 Island coastal-os',
  'export USER="john"',
  'export SHELL="/bin/zsh"',
  'export EDITOR="code --wait"',
  '',
  'alias swing="./golf.sh"',
  'alias coffee="curl -s island/latte"',
  'alias catz="cat ~/island/zuko.txt"',
  "PROMPT='%F{green}john@par3-island%f:%~%# '",
].join('\n');

const SECRET_TIPS = [
  '# .secret_swing_tips.txt (you found the dotfiles!)',
  '',
  '1. Bank Shot:   Aim left off the giant MacBook screen to glitch it.',
  '2. Latte Dunk:  High soft lob (~45%) lands right in the west mug.',
  '3. Zuko Heist:  Full wedge past the green into the north cave.',
  '4. Sea Spirit:  Turn 180° south of the tee & blast toward Totoro.',
  '5. Shark Snack: Send one into the east surf or off the umbrella.',
  '6. Shai-Hulud:  Dump a ball into the greenside sand bunker.',
].join('\n');

export const VIRTUAL_FS: VirtualDir = {
  type: 'dir',
  mtime: 'Dec 19 09:00',
  children: {
    'about.md': {
      type: 'file',
      content: buildAboutMarkdown(),
      openTab: 'about',
      mtime: 'Dec 19 08:42',
    },
    'bag.txt': {
      type: 'file',
      content: buildBagTxt(),
      mtime: 'Dec 18 17:15',
    },
    'coffee.recipe': {
      type: 'file',
      content: buildCoffeeRecipe(),
      mtime: 'Dec 19 07:30',
    },
    'hobbies.json': {
      type: 'file',
      content: buildHobbiesJson(),
      mtime: 'Dec 17 14:20',
    },
    'stack.json': {
      type: 'file',
      content: buildStackJson(),
      openTab: 'stack',
      mtime: 'Dec 19 08:10',
    },
    'secrets.log': {
      type: 'file',
      content: buildSecretsLog,
      mtime: 'Dec 19 22:40',
    },
    'golf.sh': {
      type: 'file',
      content: GOLF_SCRIPT,
      executable: true,
      mtime: 'Dec 19 06:55',
    },
    '.zshrc': {
      type: 'file',
      content: ZSHRC_CONTENT,
      hidden: true,
      mtime: 'Dec 10 11:04',
    },
    '.secret_swing_tips.txt': {
      type: 'file',
      content: SECRET_TIPS,
      hidden: true,
      mtime: 'Dec 15 23:12',
    },
    projects: {
      type: 'dir',
      openTab: 'projects',
      mtime: 'Dec 19 08:50',
      children: {
        'README.md': {
          type: 'file',
          content: PROJECTS_README,
          openTab: 'projects',
          mtime: 'Dec 19 08:50',
        },
        'bongocat-buddy.md': {
          type: 'file',
          content: buildProjectMarkdown(0),
          openUrl: PROFILE.projects[0]?.link,
          mtime: 'Dec 14 16:08',
        },
        'happygolf.md': {
          type: 'file',
          content: buildProjectMarkdown(1),
          openUrl: PROFILE.projects[1]?.link,
          mtime: 'Dec 12 20:33',
        },
        'async-recipes.md': {
          type: 'file',
          content: buildProjectMarkdown(2),
          openUrl: PROFILE.projects[2]?.link,
          mtime: 'Dec 09 13:45',
        },
        'simple-caddy-ui.md': {
          type: 'file',
          content: buildProjectMarkdown(3),
          openUrl: PROFILE.projects[3]?.link,
          mtime: 'Dec 05 19:21',
        },
      },
    },
    island: {
      type: 'dir',
      mtime: 'Dec 19 22:40',
      children: {
        'weather.log': {
          type: 'file',
          content: buildWeatherLog,
          mtime: 'Dec 19 22:40',
        },
        'scorecard.txt': {
          type: 'file',
          content: buildScorecardTxt,
          mtime: 'Dec 19 22:40',
        },
        'zuko.txt': {
          type: 'file',
          content: ZUKO_TXT,
          mtime: 'Dec 16 15:00',
        },
        'totoro.txt': {
          type: 'file',
          content: TOTORO_TXT,
          mtime: 'Dec 11 06:18',
        },
      },
    },
  },
};

function getSegments(tildePath: string): string[] {
  if (!tildePath || tildePath === '~') return [];
  const trimmed = tildePath.startsWith('~/') ? tildePath.slice(2) : tildePath;
  return trimmed.split('/').filter(Boolean);
}

/**
 * Resolves relative or absolute paths against cwd and normalizes to tilde form
 * (`~`, `~/projects`, `~/island`, etc.).
 */
export function resolvePath(cwd: string, target: string): string {
  const raw = target.trim();
  if (!raw || raw === '~') return '~';

  let baseParts: string[];
  let relPart: string;

  if (raw === HOME_DIR || raw.startsWith(`${HOME_DIR}/`)) {
    baseParts = [];
    relPart = raw.slice(HOME_DIR.length);
  } else if (raw.startsWith('~/')) {
    baseParts = [];
    relPart = raw.slice(2);
  } else if (raw.startsWith('/')) {
    // Allow root-relative shortcuts like `/projects` to map cleanly inside `~`? No —
    // preserve `/...` if outside HOME_DIR so missing absolute paths fail authentically.
    const absParts = raw.split('/').filter(Boolean);
    const out: string[] = [];
    for (const part of absParts) {
      if (part === '.') continue;
      if (part === '..') out.pop();
      else out.push(part);
    }
    const normalizedAbs = `/${out.join('/')}`;
    if (normalizedAbs === HOME_DIR) return '~';
    if (normalizedAbs.startsWith(`${HOME_DIR}/`)) {
      return `~${normalizedAbs.slice(HOME_DIR.length)}`;
    }
    return normalizedAbs || '/';
  } else {
    baseParts = getSegments(cwd);
    relPart = raw;
  }

  const parts = [...baseParts];
  for (const seg of relPart.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      if (parts.length > 0) parts.pop();
    } else {
      parts.push(seg);
    }
  }

  return parts.length === 0 ? '~' : `~/${parts.join('/')}`;
}

export function toAbsolutePath(tildePath: string): string {
  if (!tildePath || tildePath === '~') return HOME_DIR;
  if (tildePath.startsWith('~/')) return `${HOME_DIR}/${tildePath.slice(2)}`;
  return tildePath;
}

export function getNode(tildePath: string): VirtualNode | null {
  if (tildePath === '~' || tildePath === HOME_DIR) return VIRTUAL_FS;
  if (!tildePath.startsWith('~/')) return null;

  const segments = getSegments(tildePath);
  let cur: VirtualNode = VIRTUAL_FS;
  for (const seg of segments) {
    if (cur.type !== 'dir') return null;
    const next: VirtualNode | undefined = cur.children[seg];
    if (!next) return null;
    cur = next;
  }
  return cur;
}

export function listDirectory(
  tildePath: string,
  includeHidden: boolean
): { name: string; node: VirtualNode }[] {
  const node = getNode(tildePath);
  if (!node || node.type !== 'dir') return [];

  const entries = Object.entries(node.children)
    .filter(([, child]) => includeHidden || !child.hidden)
    .map(([name, child]) => ({ name, node: child }));

  // Directories first (or natural alpha? Classic Unix mixes alphabetically, dirs first reads super nicely)
  entries.sort((a, b) => {
    if (a.node.type !== b.node.type) return a.node.type === 'dir' ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  return entries;
}

export function readFileContent(file: VirtualFile, ctx: FsContext): string {
  return typeof file.content === 'function' ? file.content(ctx) : file.content;
}

export function buildTreeLines(tildePath: string): TerminalLineItem[] {
  const root = getNode(tildePath);
  if (!root || root.type !== 'dir') {
    return [{ kind: 'err', text: `${tildePath}: No such directory` }];
  }

  const lines: TerminalLineItem[] = [{ kind: 'dir', text: tildePath === '~' ? '~/' : `${tildePath}/` }];

  const walk = (dir: VirtualDir, prefix: string) => {
    const entries = Object.entries(dir.children)
      .filter(([, child]) => !child.hidden)
      .sort(([aName, aNode], [bName, bNode]) => {
        if (aNode.type !== bNode.type) return aNode.type === 'dir' ? -1 : 1;
        return aName.localeCompare(bName);
      });

    entries.forEach(([name, child], idx) => {
      const isLast = idx === entries.length - 1;
      const branch = isLast ? '└── ' : '├── ';
      const nextPrefix = prefix + (isLast ? '    ' : '│   ');
      if (child.type === 'dir') {
        lines.push({ kind: 'dir', text: `${prefix}${branch}${name}/` });
        walk(child, nextPrefix);
      } else {
        lines.push({
          kind: child.executable ? 'ok' : 'out',
          text: `${prefix}${branch}${name}${child.executable ? '*' : ''}`,
        });
      }
    });
  };

  walk(root, '');
  return lines;
}

export function completePath(cwd: string, partial: string, dirsOnly: boolean): string[] {
  const slashIdx = partial.lastIndexOf('/');
  const dirPrefix = slashIdx >= 0 ? partial.slice(0, slashIdx + 1) : '';
  const basePartial = slashIdx >= 0 ? partial.slice(slashIdx + 1) : partial;

  const targetDir = dirPrefix ? resolvePath(cwd, dirPrefix) : cwd;
  const dirNode = getNode(targetDir);
  if (!dirNode || dirNode.type !== 'dir') return [];

  const includeHidden = basePartial.startsWith('.');
  const results: string[] = [];

  for (const [name, child] of Object.entries(dirNode.children)) {
    if (child.hidden && !includeHidden) continue;
    if (dirsOnly && child.type !== 'dir') continue;
    if (!name.toLowerCase().startsWith(basePartial.toLowerCase())) continue;
    results.push(`${dirPrefix}${name}${child.type === 'dir' ? '/' : ''}`);
  }

  return results.sort((a, b) => a.localeCompare(b));
}

export function walkFiles(
  tildePath: string,
  includeHidden = false
): { path: string; file: VirtualFile }[] {
  const start = getNode(tildePath);
  if (!start) return [];
  if (start.type === 'file') return [{ path: tildePath, file: start }];

  const out: { path: string; file: VirtualFile }[] = [];
  const visit = (dirPath: string, dir: VirtualDir) => {
    for (const [name, child] of Object.entries(dir.children)) {
      if (child.hidden && !includeHidden) continue;
      const childPath = dirPath === '~' ? `~/${name}` : `${dirPath}/${name}`;
      if (child.type === 'dir') {
        visit(childPath, child);
      } else {
        out.push({ path: childPath, file: child });
      }
    }
  };
  visit(tildePath, start);
  return out;
}
