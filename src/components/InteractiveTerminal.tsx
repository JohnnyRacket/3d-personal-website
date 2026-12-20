import { useEffect, useRef, useState } from 'react';
import { PROFILE } from '../config/profile';
import { ISLAND_SECRETS } from '../config/secrets';
import {
  HOME_DIR,
  buildTreeLines,
  completePath,
  getNode,
  listDirectory,
  readFileContent,
  resolvePath,
  toAbsolutePath,
  walkFiles,
} from '../terminal/virtualFs';
import type {
  GameStateSnapshot,
  TerminalLineItem,
  TerminalLineKind,
  WindLevel,
  WorldActions,
} from '../types/game';

interface InteractiveTerminalProps {
  state: GameStateSnapshot;
  actions: WorldActions;
}

const KNOWN_COMMANDS = [
  'help',
  'ls',
  'cd',
  'pwd',
  'cat',
  'head',
  'tail',
  'tree',
  'grep',
  'find',
  'open',
  'neofetch',
  'fastfetch',
  'echo',
  'env',
  'history',
  'date',
  'uptime',
  'git',
  'catsay',
  'cowsay',
  'man',
  'whoami',
  'about',
  'bag',
  'witb',
  'hobbies',
  'projects',
  'stack',
  'secrets',
  'golf',
  'coffee',
  'beach',
  'surf',
  'zuko',
  'totoro',
  'sunset',
  'golden',
  'day',
  'wind',
  'clear',
  'exit',
  'quit',
  './golf.sh',
  '/help',
  '/bag',
  '/witb',
  '/whoami',
  '/about',
  '/ls',
  '/hobbies',
  '/projects',
  '/stack',
  '/secrets',
  '/golf',
  '/coffee',
  '/beach',
  '/surf',
  '/zuko',
  '/totoro',
  '/sunset',
  '/golden',
  '/day',
  '/wind',
] as const;

const MAN_PAGES: Record<string, string[]> = {
  cd: ['cd [dir] — change directory', 'Supports ~, .., -, and nested paths (e.g. "cd projects").'],
  ls: ['ls [-a] [-l] [path] — list directory contents', 'Use -a to reveal dotfiles (.zshrc, .secret_swing_tips.txt).'],
  cat: ['cat <file...> — print file contents', 'Try: cat about.md, cat projects/bongocat-buddy.md, cat island/weather.log'],
  head: ['head [-n N] <file> — show first N lines of a file (default 6)'],
  tail: ['tail [-n N] <file> — show last N lines of a file (default 6)'],
  tree: ['tree [dir] — display island directory hierarchy'],
  grep: ['grep <pattern> [file] — case-insensitive search in file or recursively'],
  find: ['find [query] — list matching paths under current directory'],
  open: ['open <file|github|linkedin> — open project URL or switch laptop tab'],
  wind: ['wind [calm|breeze|strong|reroll|status]', 'Cycle or set coastal wind. Read the 3D flag & wisps!'],
  golf: ['golf — tee up Hole 1 with your 60° lob wedge'],
  zuko: ['zuko — visit the brown tabby cave behind Hole 1'],
  neofetch: ['neofetch — display coastal-os system & island stats'],
  catsay: ['catsay [msg] — let Zuko speak your wisdom'],
};

const PROMPT_USER = `${PROFILE.shortName.toLowerCase()}@par3-island`;

function formatPrompt(cwd: string): string {
  return `${PROMPT_USER}:${cwd}$`;
}

function createInitialLines(): TerminalLineItem[] {
  const greeting: TerminalLineItem[] = PROFILE.terminalGreeting.map((text) => {
    const kind: TerminalLineKind = text.startsWith('$')
      ? 'cmd'
      : text.startsWith('✓')
        ? 'ok'
        : 'out';
    return { kind, text };
  });

  greeting.push({
    kind: 'muted',
    text: 'Type "help" or "ls" — try "cd projects", "cat about.md", or "neofetch".',
  });

  return greeting;
}

// Persist terminal session across tab switches & Free Look trips
let savedTerminalLines: TerminalLineItem[] = createInitialLines();
let savedTerminalHistory: string[] = [];
let savedTerminalCwd = '~';
let savedPrevCwd = '~';
const SESSION_START_MS = Date.now();

function tokenize(raw: string): string[] {
  const tokens: string[] = [];
  let cur = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        cur += ch;
      }
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (/\s/.test(ch)) {
      if (cur.length > 0) {
        tokens.push(cur);
        cur = '';
      }
      continue;
    }
    cur += ch;
  }
  if (cur.length > 0) tokens.push(cur);
  return tokens;
}

function longestCommonPrefix(values: string[]): string {
  if (values.length === 0) return '';
  let prefix = values[0];
  for (let i = 1; i < values.length; i += 1) {
    const current = values[i];
    let j = 0;
    while (j < prefix.length && j < current.length && prefix[j] === current[j]) {
      j += 1;
    }
    prefix = prefix.slice(0, j);
    if (prefix.length === 0) return '';
  }
  return prefix;
}

function isCoarsePointer(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(pointer: coarse)').matches)
  );
}

function formatWindStatus(state: GameStateSnapshot): string {
  const { wind } = state;
  if (!wind.enabled || wind.level === 'calm') {
    return 'Calm (0 mph) — flag slack, dart weather.';
  }
  const label = wind.level === 'strong' ? 'STRONG WIND' : 'Breeze';
  return `${label} · ${wind.speedMph} mph — read the flag & wisps!`;
}

function formatUptime(): string {
  const sec = Math.max(0, Math.floor((Date.now() - SESSION_START_MS) / 1000));
  const mins = Math.floor(sec / 60);
  const remSec = sec % 60;
  return mins > 0 ? `${mins}m ${remSec}s` : `${remSec}s`;
}

function styleFileLine(line: string): TerminalLineItem {
  if (line.startsWith('# ')) {
    return { kind: 'accent', text: line };
  }
  if (line.startsWith('[x] ')) {
    return { kind: 'ok', text: line };
  }
  if (line.startsWith('[?] ')) {
    return { kind: 'muted', text: line };
  }
  return { kind: 'out', text: line };
}

function expandEnvVars(text: string, cwd: string, state: GameStateSnapshot): string {
  const sky = state.timeOfDay === 'golden' ? 'golden' : 'day';
  const windStr = state.wind.enabled ? `${state.wind.level}:${state.wind.speedMph}mph` : 'calm';
  return text
    .replace(/\$USER\b/g, PROFILE.shortName.toLowerCase())
    .replace(/\$HOME\b/g, HOME_DIR)
    .replace(/\$PWD\b/g, toAbsolutePath(cwd))
    .replace(/\$SHELL\b/g, '/bin/zsh')
    .replace(/\$WIND\b/g, windStr)
    .replace(/\$SKY\b/g, sky);
}

function buildCatSay(msg: string): TerminalLineItem[] {
  const text = (msg.trim() || 'meow. hit it past the green, I dare you.').slice(0, 56);
  const bar = '-'.repeat(text.length + 2);
  return [
    { kind: 'accent', text: ` ${bar}` },
    { kind: 'out', text: `< ${text} >` },
    { kind: 'accent', text: ` ${bar}` },
    { kind: 'ok', text: '        \\   /\\_/\\' },
    { kind: 'ok', text: '         \\ ( o.o )' },
    { kind: 'ok', text: '            > ^ <' },
  ];
}

function buildNeofetch(state: GameStateSnapshot): TerminalLineItem[] {
  const sky = state.timeOfDay === 'golden' ? 'Golden Hour' : 'Sunny Day';
  const wind = state.wind.enabled
    ? `${state.wind.level === 'strong' ? 'Strong' : 'Breeze'} (${state.wind.speedMph} mph)`
    : 'Calm (0 mph)';
  const best = state.bestScore !== null ? String(state.bestScore) : '—';
  const secrets = `${state.discoveredSecrets.length}/${ISLAND_SECRETS.length}`;
  const art = [
    '      \\   /      ',
    '    .-"---"-.    ',
    '   /  Par 3  \\   ',
    '  ~ ~ ~|~ ~ ~ ~  ',
    '      /|\\  [|]   ',
    '    _/___\\_      ',
    '  ~~~~~~~~~~~    ',
  ];
  const info = [
    `${PROFILE.shortName.toLowerCase()}@par3-island`,
    '-------------------------',
    'OS:      coastal-os 3.0',
    'Host:    Par 3 Island',
    'Shell:   zsh 5.9',
    `Sky:     ${sky}`,
    `Wind:    ${wind}`,
    `Best:    ${best}  |  Secrets: ${secrets}`,
  ];

  const rows: TerminalLineItem[] = [];
  for (let i = 0; i < info.length; i += 1) {
    const left = art[i] ?? '                 ';
    const right = info[i];
    rows.push({
      kind: i === 0 ? 'accent' : i === 1 ? 'muted' : 'ok',
      text: `${left}  ${right}`,
    });
  }
  return rows;
}

/**
 * Pure headless keyboard bridge for the 3D MacBook screen terminal.
 * All terminal output, prompt rendering, and quick-command chips live
 * directly on the 3D laptop glass in `createLaptop.ts`.
 */
export function InteractiveTerminal({ state, actions }: InteractiveTerminalProps) {
  const [lines, setLines] = useState<TerminalLineItem[]>(() => savedTerminalLines);
  const [input, setInput] = useState('');
  const [focused, setFocused] = useState(false);
  const [cwd, setCwd] = useState(() => savedTerminalCwd);
  const [scrollOffset, setScrollOffset] = useState(0);
  const [viewportStyle, setViewportStyle] = useState<{ vvBottom: number | null; kbOpen: boolean }>({
    vvBottom: null,
    kbOpen: false,
  });

  const historyIndexRef = useRef(-1);
  const draftRef = useRef('');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const focusedRef = useRef(false);
  focusedRef.current = focused;
  const updateViewportRef = useRef<() => void>(() => {});
  const settleTimersRef = useRef<number[]>([]);

  const stateRef = useRef(state);
  stateRef.current = state;
  const actionsRef = useRef(actions);
  actionsRef.current = actions;
  const cwdRef = useRef(cwd);
  cwdRef.current = cwd;

  // Push live state straight onto the 3D MacBook screen canvas
  useEffect(() => {
    savedTerminalLines = lines;
    savedTerminalCwd = cwd;
    actions.setTerminalView({ lines, input, focused, cwd, scrollOffset });
  }, [actions, lines, input, focused, cwd, scrollOffset]);

  const appendLines = (entries: TerminalLineItem[]) => {
    if (entries.length === 0) return;
    setScrollOffset(0);
    setLines((prev) => {
      const next = [...prev, ...entries];
      savedTerminalLines = next;
      return next;
    });
  };

  const changeCwd = (nextCwd: string) => {
    savedPrevCwd = cwdRef.current;
    savedTerminalCwd = nextCwd;
    cwdRef.current = nextCwd;
    setCwd(nextCwd);
  };

  const executeCommandRef = useRef<(rawInput: string) => boolean>(() => true);
  executeCommandRef.current = (rawInput: string): boolean => {
    const trimmed = rawInput.trim();
    const activeCwd = cwdRef.current;
    const prompt = formatPrompt(activeCwd);

    if (!trimmed) {
      appendLines([{ kind: 'cmd', text: prompt }]);
      return true;
    }

    if (savedTerminalHistory[savedTerminalHistory.length - 1] !== trimmed) {
      savedTerminalHistory = [...savedTerminalHistory, trimmed];
    }
    historyIndexRef.current = -1;
    draftRef.current = '';
    setScrollOffset(0);

    const tokens = tokenize(trimmed);
    const rawCmd = tokens[0] ?? '';
    const args = tokens.slice(1);
    const cmdLower = rawCmd.toLowerCase();
    const cmd = cmdLower.startsWith('/') ? cmdLower.slice(1) : cmdLower;

    if (cmd === 'clear') {
      savedTerminalLines = [];
      setLines([]);
      setScrollOffset(0);
      return true;
    }

    const currentState = stateRef.current;
    const currentActions = actionsRef.current;
    const fsCtx = { state: currentState };
    const output: TerminalLineItem[] = [
      { kind: 'cmd', text: `${prompt} ${trimmed}` },
    ];

    // Special script execution shortcuts
    if (
      rawCmd === './golf.sh' ||
      rawCmd === '~/golf.sh' ||
      rawCmd === 'golf.sh' ||
      ((cmd === 'sh' || cmd === 'bash' || cmd === 'zsh') &&
        args[0] &&
        resolvePath(activeCwd, args[0]) === '~/golf.sh')
    ) {
      output.push(
        { kind: 'muted', text: 'Checking flag tension & wind wisps...' },
        { kind: 'ok', text: '✓ Teeing up Hole 1 with 60° lob wedge!' }
      );
      appendLines(output);
      currentActions.enterGolfMode();
      return false;
    }

    switch (cmd) {
      case 'help':
        output.push(
          { kind: 'accent', text: 'Files:  ls [-la] · cd <dir> · pwd · cat <file> · tree · grep · find · open' },
          { kind: 'out', text: 'Shell:  neofetch · echo · env · history · date · uptime · git · catsay · man' },
          { kind: 'out', text: 'Island: whoami · about · bag · projects · stack · secrets · golf · coffee' },
          { kind: 'out', text: '        beach · zuko · totoro · sunset · day · wind [calm|breeze|strong]' },
          { kind: 'muted', text: 'Keys: Tab complete · ↑/↓ history · PgUp/PgDn scroll · Ctrl+L clear' }
        );
        break;

      case 'pwd':
        output.push({ kind: 'out', text: toAbsolutePath(activeCwd) });
        break;

      case 'ls': {
        let includeHidden = false;
        let longFmt = false;
        let targetArg: string | undefined;

        for (const a of args) {
          if (a.startsWith('-') && a.length > 1) {
            if (a.includes('a')) includeHidden = true;
            if (a.includes('l')) longFmt = true;
          } else if (!targetArg) {
            targetArg = a;
          }
        }

        const resolved = targetArg ? resolvePath(activeCwd, targetArg) : activeCwd;
        const node = getNode(resolved);
        if (!node) {
          output.push({ kind: 'err', text: `ls: cannot access '${targetArg}': No such file or directory` });
          break;
        }
        if (node.type === 'file') {
          const text = readFileContent(node, fsCtx);
          const name = resolved.split('/').pop() ?? resolved;
          output.push({
            kind: node.executable ? 'ok' : 'out',
            text: longFmt
              ? `${node.executable ? '-rwxr-xr-x' : '-rw-r--r--'}  john  ${String(text.length).padStart(5, ' ')}  ${node.mtime}  ${name}`
              : name,
          });
          break;
        }

        const entries = listDirectory(resolved, includeHidden);
        if (longFmt) {
          for (const { name, node: child } of entries) {
            if (child.type === 'dir') {
              output.push({
                kind: 'dir',
                text: `drwxr-xr-x  john  ${String(Object.keys(child.children).length).padStart(5, ' ')}  ${child.mtime}  ${name}/`,
              });
            } else {
              const size = readFileContent(child, fsCtx).length;
              const perms = child.executable ? '-rwxr-xr-x' : '-rw-r--r--';
              output.push({
                kind: child.executable ? 'ok' : 'out',
                text: `${perms}  john  ${String(size).padStart(5, ' ')}  ${child.mtime}  ${name}${child.executable ? '*' : ''}`,
              });
            }
          }
        } else {
          const names = entries.map(({ name, node: child }) =>
            child.type === 'dir' ? `${name}/` : child.executable ? `${name}*` : name
          );
          if (names.length === 0) {
            output.push({ kind: 'muted', text: '(empty directory)' });
          } else {
            const dirs = entries.filter((e) => e.node.type === 'dir').map((e) => `${e.name}/`);
            const files = entries
              .filter((e) => e.node.type === 'file')
              .map((e) => (e.node.type === 'file' && e.node.executable ? `${e.name}*` : e.name));
            if (files.length > 0) {
              output.push({ kind: 'out', text: files.join('  ') });
            }
            if (dirs.length > 0) {
              output.push({ kind: 'dir', text: dirs.join('  ') });
            }
          }
        }
        break;
      }

      case 'cd': {
        const rawTarget = args[0] ?? '~';
        const nextPath = rawTarget === '-' ? savedPrevCwd : resolvePath(activeCwd, rawTarget);
        const node = getNode(nextPath);
        if (!node) {
          output.push({ kind: 'err', text: `cd: no such file or directory: ${rawTarget}` });
          break;
        }
        if (node.type !== 'dir') {
          output.push({ kind: 'err', text: `cd: not a directory: ${rawTarget}` });
          break;
        }
        changeCwd(nextPath);
        if (rawTarget === '-') {
          output.push({ kind: 'dir', text: toAbsolutePath(nextPath) });
        }
        break;
      }

      case 'cat': {
        if (args.length === 0) {
          output.push({ kind: 'err', text: 'usage: cat <file...>' });
          break;
        }
        for (const target of args) {
          const resolved = resolvePath(activeCwd, target);
          const node = getNode(resolved);
          if (!node) {
            output.push({ kind: 'err', text: `cat: ${target}: No such file or directory` });
            continue;
          }
          if (node.type === 'dir') {
            output.push({ kind: 'err', text: `cat: ${target}: Is a directory` });
            continue;
          }
          const contentLines = readFileContent(node, fsCtx).split('\n');
          for (const ln of contentLines) {
            output.push(styleFileLine(ln));
          }
        }
        break;
      }

      case 'head':
      case 'tail': {
        let count = 6;
        let fileArg: string | undefined;
        for (let i = 0; i < args.length; i += 1) {
          const a = args[i];
          if (a === '-n' && args[i + 1]) {
            const parsed = Number.parseInt(args[i + 1], 10);
            if (Number.isFinite(parsed) && parsed > 0) count = parsed;
            i += 1;
          } else if (a.startsWith('-n') && a.length > 2) {
            const parsed = Number.parseInt(a.slice(2), 10);
            if (Number.isFinite(parsed) && parsed > 0) count = parsed;
          } else if (!fileArg) {
            fileArg = a;
          }
        }
        if (!fileArg) {
          output.push({ kind: 'err', text: `usage: ${cmd} [-n N] <file>` });
          break;
        }
        const resolved = resolvePath(activeCwd, fileArg);
        const node = getNode(resolved);
        if (!node) {
          output.push({ kind: 'err', text: `${cmd}: ${fileArg}: No such file or directory` });
          break;
        }
        if (node.type === 'dir') {
          output.push({ kind: 'err', text: `${cmd}: ${fileArg}: Is a directory` });
          break;
        }
        const allLines = readFileContent(node, fsCtx).split('\n');
        const slice = cmd === 'head' ? allLines.slice(0, count) : allLines.slice(-count);
        for (const ln of slice) {
          output.push(styleFileLine(ln));
        }
        break;
      }

      case 'tree': {
        const target = args[0] ? resolvePath(activeCwd, args[0]) : activeCwd;
        output.push(...buildTreeLines(target));
        break;
      }

      case 'grep': {
        const pattern = args[0];
        if (!pattern) {
          output.push({ kind: 'err', text: 'usage: grep <pattern> [file]' });
          break;
        }
        const lowerPat = pattern.toLowerCase();
        const searchRoot = args[1] ? resolvePath(activeCwd, args[1]) : activeCwd;
        const files = walkFiles(searchRoot, false);
        if (files.length === 0) {
          output.push({ kind: 'err', text: `grep: ${args[1]}: No such file or directory` });
          break;
        }
        let matches = 0;
        for (const { path, file } of files) {
          const fileLines = readFileContent(file, fsCtx).split('\n');
          for (let i = 0; i < fileLines.length; i += 1) {
            if (fileLines[i].toLowerCase().includes(lowerPat)) {
              const label = files.length > 1 ? `${path}:${i + 1}: ` : '';
              output.push({ kind: 'out', text: `${label}${fileLines[i]}` });
              matches += 1;
              if (matches >= 12) break;
            }
          }
          if (matches >= 12) {
            output.push({ kind: 'muted', text: '... (results capped at 12 matches)' });
            break;
          }
        }
        if (matches === 0) {
          output.push({ kind: 'muted', text: `(no matches for "${pattern}")` });
        }
        break;
      }

      case 'find': {
        const query = (args[0] ?? '').toLowerCase();
        const files = walkFiles(activeCwd, false);
        const hits = files
          .map((f) => f.path)
          .filter((p) => !query || p.toLowerCase().includes(query));
        if (hits.length === 0) {
          output.push({ kind: 'muted', text: `(no files matching "${args[0]}")` });
        } else {
          for (const h of hits) {
            output.push({ kind: 'out', text: h });
          }
        }
        break;
      }

      case 'open': {
        const target = args[0];
        if (!target) {
          output.push({ kind: 'err', text: 'usage: open <file|github|linkedin>' });
          break;
        }
        const lower = target.toLowerCase();
        const social = PROFILE.socials.find((s) => s.label.toLowerCase() === lower);
        if (social) {
          window.open(social.url, '_blank', 'noopener,noreferrer');
          output.push({ kind: 'ok', text: `↗ Opening ${social.label} (${social.handle})...` });
          break;
        }
        const resolved = resolvePath(activeCwd, target);
        const node = getNode(resolved);
        if (!node) {
          output.push({ kind: 'err', text: `open: ${target}: No such file or directory` });
          break;
        }
        if (node.type === 'file' && node.openUrl) {
          window.open(node.openUrl, '_blank', 'noopener,noreferrer');
          output.push({ kind: 'ok', text: `↗ Opening ${target} in a new tab...` });
          break;
        }
        if (node.openTab) {
          currentActions.setLaptopTab(node.openTab);
          output.push({ kind: 'ok', text: `✓ Switched laptop tab to ${node.openTab}.` });
          break;
        }
        output.push({ kind: 'muted', text: `No external link for ${target} — try "cat ${target}".` });
        break;
      }

      case 'neofetch':
      case 'fastfetch':
        output.push(...buildNeofetch(currentState));
        break;

      case 'echo':
        output.push({
          kind: 'out',
          text: expandEnvVars(args.join(' '), activeCwd, currentState),
        });
        break;

      case 'env':
        output.push(
          { kind: 'out', text: `USER=${PROFILE.shortName.toLowerCase()}` },
          { kind: 'out', text: `HOME=${HOME_DIR}` },
          { kind: 'out', text: `PWD=${toAbsolutePath(activeCwd)}` },
          { kind: 'out', text: 'SHELL=/bin/zsh' },
          { kind: 'out', text: `SKY=${currentState.timeOfDay}` },
          { kind: 'out', text: `WIND=${currentState.wind.enabled ? `${currentState.wind.level}:${currentState.wind.speedMph}mph` : 'calm'}` }
        );
        break;

      case 'history': {
        const recent = savedTerminalHistory.slice(-12);
        const baseIdx = Math.max(0, savedTerminalHistory.length - recent.length);
        recent.forEach((entry, idx) => {
          output.push({
            kind: 'muted',
            text: `${String(baseIdx + idx + 1).padStart(3, ' ')}  ${entry}`,
          });
        });
        break;
      }

      case 'date':
        output.push({ kind: 'out', text: new Date().toString() });
        break;

      case 'uptime':
        output.push({
          kind: 'out',
          text: `up ${formatUptime()}, 1 golfer, load avg: 0.60, 0.03, 1.00 (pure vibes)`,
        });
        break;

      case 'git': {
        const sub = (args[0] ?? 'status').toLowerCase();
        if (sub === 'status') {
          output.push(
            { kind: 'out', text: 'On branch main' },
            { kind: 'ok', text: 'nothing to commit, green is receptive (watch the flag!)' }
          );
        } else if (sub === 'log') {
          output.push(
            { kind: 'accent', text: 'a1b2c3d (HEAD -> main) feat: stronger wind & flag physics' },
            { kind: 'out', text: 'e4f5g6h feat: zuko cave patrol & sandworm bunker' },
            { kind: 'out', text: '9i0j1k2 init: Par 3 Island coastal-os v3' }
          );
        } else if (sub === 'branch') {
          output.push({ kind: 'ok', text: '* main' }, { kind: 'muted', text: '  golden-hour' });
        } else {
          output.push({ kind: 'muted', text: `git ${sub}: working tree clean on Par 3 Island.` });
        }
        break;
      }

      case 'catsay':
      case 'cowsay':
        output.push(...buildCatSay(args.join(' ')));
        break;

      case 'man': {
        const topic = (args[0] ?? '').toLowerCase().replace(/^\//, '');
        if (!topic) {
          output.push({ kind: 'err', text: 'What manual page do you want? Try: man cat, man wind, man ls' });
          break;
        }
        const entry = MAN_PAGES[topic];
        if (!entry) {
          output.push({ kind: 'err', text: `No manual entry for ${topic}` });
          break;
        }
        entry.forEach((ln, idx) => {
          output.push({ kind: idx === 0 ? 'accent' : 'out', text: ln });
        });
        break;
      }

      case 'sudo':
        output.push({
          kind: 'err',
          text: `${PROFILE.shortName.toLowerCase()} is not in the sudoers file. Nice try, Zuko is watching.`,
        });
        break;

      case 'rm':
        output.push({
          kind: 'err',
          text: 'rm: read-only island filesystem (no deleting the green!)',
        });
        break;

      case 'vim':
      case 'vi':
      case 'nano':
        output.push({
          kind: 'muted',
          text: `${cmd}: you're safe — no one gets trapped in vim on Par 3 Island.`,
        });
        break;

      case 'touch':
      case 'mkdir':
        output.push({
          kind: 'err',
          text: `${cmd}: cannot write on coastal-os (read-only portfolio volume)`,
        });
        break;

      case 'exit':
      case 'quit':
        output.push({ kind: 'muted', text: 'bye!' });
        appendLines(output);
        currentActions.closeLandmark();
        return false;

      case 'bag':
      case 'witb':
        for (const entry of PROFILE.golfClubs) {
          output.push({
            kind: 'out',
            text: `${entry.slot.padEnd(12, ' ')} ${entry.club}`,
          });
        }
        break;

      case 'whoami':
        output.push(
          { kind: 'out', text: 'john-harrison // fullstack dev & short-game optimist' },
          { kind: 'muted', text: `${PROFILE.role} · ${PROFILE.location}` }
        );
        break;

      case 'about':
        output.push(
          { kind: 'out', text: PROFILE.bio[0] },
          { kind: 'muted', text: `Based in ${PROFILE.location}.` }
        );
        break;

      case 'hobbies':
        output.push({
          kind: 'out',
          text: '{ "golf": "obsessed", "coffee": "giant-mug", "beach": "always", "cat": "zuko" }',
        });
        break;

      case 'projects':
        for (const project of PROFILE.projects.slice(0, 4)) {
          output.push({
            kind: 'out',
            text: `▸ ${project.name} — ${project.highlight}`,
          });
        }
        output.push({
          kind: 'muted',
          text: 'Try "cd projects && ls" or click the projects/ tab.',
        });
        break;

      case 'stack':
        for (const group of PROFILE.stack) {
          output.push({
            kind: 'out',
            text: `${group.group}: ${group.items.join(', ')}`,
          });
        }
        break;

      case 'secrets': {
        const discovered = new Set(currentState.discoveredSecrets);
        const unlockedNames = ISLAND_SECRETS.filter((s) => discovered.has(s.id)).map((s) => s.title);
        output.push({
          kind: 'out',
          text: `Discovered: ${discovered.size} / ${ISLAND_SECRETS.length}`,
        });
        if (unlockedNames.length > 0) {
          output.push({
            kind: 'ok',
            text: `✓ ${unlockedNames.join(' · ')}`,
          });
        }
        const nextLocked = ISLAND_SECRETS.find((secret) => !discovered.has(secret.id));
        if (nextLocked) {
          output.push({
            kind: 'muted',
            text: `Hint: ${nextLocked.hint}`,
          });
        } else {
          output.push({
            kind: 'ok',
            text: `★ All ${ISLAND_SECRETS.length}/${ISLAND_SECRETS.length} island secrets found!`,
          });
        }
        break;
      }

      case 'golf':
        output.push({ kind: 'ok', text: '✓ Teeing up on Hole 1...' });
        appendLines(output);
        currentActions.enterGolfMode();
        return false;

      case 'coffee':
        output.push({ kind: 'ok', text: '✓ Brewing single-origin espresso latte...' });
        appendLines(output);
        currentActions.openLandmark('coffee');
        return false;

      case 'beach':
      case 'surf':
        output.push({ kind: 'ok', text: '✓ Heading to the beach...' });
        appendLines(output);
        currentActions.openLandmark('surfboard');
        return false;

      case 'zuko':
        output.push({ kind: 'ok', text: '✓ Calling Zuko out of the cave...' });
        appendLines(output);
        currentActions.openLandmark('zuko');
        return false;

      case 'totoro':
        output.push({ kind: 'ok', text: '✓ Looking behind the tee box...' });
        appendLines(output);
        currentActions.openLandmark('totoro');
        return false;

      case 'sunset':
      case 'golden':
        if (currentState.timeOfDay === 'day') {
          currentActions.toggleTimeOfDay();
          output.push({ kind: 'ok', text: '✓ Switching sky to golden hour...' });
        } else {
          output.push({ kind: 'ok', text: '✓ Already glowing in golden hour.' });
        }
        break;

      case 'day':
        if (currentState.timeOfDay === 'golden') {
          currentActions.toggleTimeOfDay();
          output.push({ kind: 'ok', text: '✓ Switching sky to sunny day...' });
        } else {
          output.push({ kind: 'ok', text: '✓ Already a bright island day.' });
        }
        break;

      case 'wind': {
        const sub = (args[0] ?? '').toLowerCase();
        if (!sub) {
          const prev = currentState.wind.level;
          const nextLevel: WindLevel =
            prev === 'calm' ? 'breeze' : prev === 'breeze' ? 'strong' : 'calm';
          currentActions.toggleWind();
          output.push({
            kind: 'ok',
            text:
              nextLevel === 'calm'
                ? '✓ Calm island air — flag slack, zero drift.'
                : nextLevel === 'breeze'
                  ? '✓ Coastal Breeze enabled — watch the flag!'
                  : '✓ STRONG WIND ripping! Read the flag & wisps!',
          });
        } else if (sub === 'status') {
          output.push({ kind: 'out', text: formatWindStatus(currentState) });
        } else if (sub === 'calm' || sub === 'off') {
          currentActions.setWindLevel('calm');
          output.push({ kind: 'ok', text: '✓ Wind set to Calm (0 mph).' });
        } else if (sub === 'breeze' || sub === 'light' || sub === 'on') {
          currentActions.setWindLevel('breeze');
          output.push({ kind: 'ok', text: '✓ Coastal Breeze rolled — watch the flag!' });
        } else if (sub === 'strong' || sub === 'gale' || sub === 'high') {
          currentActions.setWindLevel('strong');
          output.push({ kind: 'ok', text: '✓ STRONG WIND rolled — aim upwind & trust the flag!' });
        } else if (sub === 'reroll' || sub === 'gust') {
          currentActions.rerollWind();
          output.push({ kind: 'ok', text: '✓ New gust rolled — watch the flag shift!' });
        } else {
          output.push({
            kind: 'err',
            text: `wind: unknown option '${sub}' (try: calm, breeze, strong, reroll, status)`,
          });
        }
        break;
      }

      default:
        output.push({
          kind: 'err',
          text: `zsh: command not found: ${rawCmd} — try "help" or "ls"`,
        });
        break;
    }

    appendLines(output);
    return true;
  };

  const focusInput = () => {
    const el = inputRef.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    const end = el.value.length;
    try {
      el.setSelectionRange(end, end);
    } catch {
      // Ignore selection errors on unsupported input types
    }
  };

  // Auto-focus on desktop & wire 3D-screen focus/chip events + typing safety net
  useEffect(() => {
    if (!isCoarsePointer()) {
      focusInput();
    }

    const onTerminalFocus = () => {
      focusInput();
    };

    const onTerminalCmd = (e: Event) => {
      const cmd = (e as CustomEvent<string>).detail;
      if (typeof cmd === 'string') {
        setInput('');
        if (inputRef.current) inputRef.current.value = '';
        const stayOpen = executeCommandRef.current(cmd);
        if (stayOpen && !isCoarsePointer()) {
          focusInput();
        }
      }
    };

    const onWindowKeyDown = (e: KeyboardEvent) => {
      const el = inputRef.current;
      if (!el || document.activeElement === el) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // Do not intercept Escape so App.tsx cleanly closes the laptop view
      if (e.key === 'Escape') return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      if (e.key.length === 1 || e.key === 'Backspace' || e.key === 'Enter') {
        focusInput();
      }
    };

    window.addEventListener('par3:terminal-focus', onTerminalFocus);
    window.addEventListener('par3:terminal-cmd', onTerminalCmd);
    window.addEventListener('keydown', onWindowKeyDown);

    return () => {
      window.removeEventListener('par3:terminal-focus', onTerminalFocus);
      window.removeEventListener('par3:terminal-cmd', onTerminalCmd);
      window.removeEventListener('keydown', onWindowKeyDown);
    };
  }, []);

  // Track mobile software keyboard top edge via VisualViewport so the input bar sits cleanly above it
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const vv = window.visualViewport;
    let rafScrollId: number | null = null;

    const updateViewport = () => {
      if (!vv) {
        setViewportStyle((prev) =>
          prev.vvBottom === null && !prev.kbOpen ? prev : { vvBottom: null, kbOpen: false }
        );
        return;
      }
      const vvBottom = Math.round(vv.offsetTop + vv.height);
      const layoutH = document.documentElement.clientHeight || window.innerHeight;
      const kbOpen = layoutH - vv.height > 80 || (focusedRef.current && isCoarsePointer());
      setViewportStyle((prev) =>
        prev.vvBottom === vvBottom && prev.kbOpen === kbOpen ? prev : { vvBottom, kbOpen }
      );
      if (focusedRef.current && (vv.offsetTop > 1 || window.scrollY > 0)) {
        if (rafScrollId !== null) cancelAnimationFrame(rafScrollId);
        rafScrollId = requestAnimationFrame(() => {
          rafScrollId = null;
          window.scrollTo(0, 0);
        });
      }
    };

    updateViewportRef.current = updateViewport;
    updateViewport();
    vv?.addEventListener('resize', updateViewport);
    vv?.addEventListener('scroll', updateViewport);
    window.addEventListener('resize', updateViewport);

    return () => {
      if (rafScrollId !== null) cancelAnimationFrame(rafScrollId);
      settleTimersRef.current.forEach((id) => window.clearTimeout(id));
      settleTimersRef.current = [];
      updateViewportRef.current = () => {};
      vv?.removeEventListener('resize', updateViewport);
      vv?.removeEventListener('scroll', updateViewport);
      window.removeEventListener('resize', updateViewport);
    };
  }, []);

  const scheduleViewportSync = () => {
    settleTimersRef.current.forEach((id) => window.clearTimeout(id));
    settleTimersRef.current = [];
    updateViewportRef.current();
    settleTimersRef.current = [120, 320].map((delay) =>
      window.setTimeout(() => {
        updateViewportRef.current();
      }, delay)
    );
  };

  const stepHistory = (direction: -1 | 1) => {
    if (direction === -1) {
      if (savedTerminalHistory.length === 0) return;
      if (historyIndexRef.current === -1) {
        draftRef.current = inputRef.current?.value ?? input;
        historyIndexRef.current = savedTerminalHistory.length - 1;
      } else if (historyIndexRef.current > 0) {
        historyIndexRef.current -= 1;
      }
      setInput(savedTerminalHistory[historyIndexRef.current]);
      return;
    }

    if (historyIndexRef.current === -1) return;
    if (historyIndexRef.current < savedTerminalHistory.length - 1) {
      historyIndexRef.current += 1;
      setInput(savedTerminalHistory[historyIndexRef.current]);
    } else {
      historyIndexRef.current = -1;
      setInput(draftRef.current);
    }
  };

  const runTabComplete = () => {
    const currentInput = inputRef.current?.value ?? input;
    const leading = currentInput.trimStart();
    if (!leading) return;

    const spaceIdx = leading.search(/\s/);
    if (spaceIdx >= 0) {
      // Complete path argument!
      const firstToken = leading.slice(0, spaceIdx).toLowerCase().replace(/^\//, '');
      const lastSpace = currentInput.lastIndexOf(' ');
      const before = currentInput.slice(0, lastSpace + 1);
      const partial = currentInput.slice(lastSpace + 1);
      const dirsOnly = firstToken === 'cd' || firstToken === 'tree';
      const matches = completePath(cwdRef.current, partial, dirsOnly);
      if (matches.length === 1) {
        setInput(before + matches[0]);
      } else if (matches.length > 1) {
        const shared = longestCommonPrefix(matches);
        if (shared.length > partial.length) {
          setInput(before + shared);
        } else {
          appendLines([{ kind: 'muted', text: matches.join('  ') }]);
        }
      }
      return;
    }

    const query = leading.toLowerCase();
    const matches = KNOWN_COMMANDS.filter((cmd) => cmd.startsWith(query));
    if (matches.length === 1) {
      setInput(matches[0]);
    } else if (matches.length > 1) {
      const shared = longestCommonPrefix(matches);
      if (shared.length > query.length) {
        setInput(shared);
      } else {
        appendLines([{ kind: 'muted', text: matches.slice(0, 14).join('  ') }]);
      }
    }
  };

  const submitCurrentInput = () => {
    const el = inputRef.current;
    const command = el?.value ?? input;
    if (el) el.value = '';
    setInput('');
    const stayOpen = executeCommandRef.current(command);
    if (stayOpen) {
      focusInput();
    } else {
      el?.blur();
    }
  };

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    submitCurrentInput();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.blur();
      actionsRef.current.closeLandmark();
      return;
    }

    // Ctrl+L clears terminal screen
    if (e.ctrlKey && e.key.toLowerCase() === 'l') {
      e.preventDefault();
      savedTerminalLines = [];
      setLines([]);
      setScrollOffset(0);
      return;
    }

    // Ctrl+C cancels current input line
    if (e.ctrlKey && e.key.toLowerCase() === 'c') {
      e.preventDefault();
      const cancelled = `${formatPrompt(cwdRef.current)} ${input}^C`;
      setInput('');
      historyIndexRef.current = -1;
      draftRef.current = '';
      appendLines([{ kind: 'muted', text: cancelled }]);
      return;
    }

    // Scrollback with PageUp / PageDown or Shift+Arrow
    if (e.key === 'PageUp' || (e.shiftKey && e.key === 'ArrowUp')) {
      e.preventDefault();
      const delta = e.key === 'PageUp' ? 5 : 1;
      setScrollOffset((prev) => prev + delta);
      return;
    }

    if (e.key === 'PageDown' || (e.shiftKey && e.key === 'ArrowDown')) {
      e.preventDefault();
      const delta = e.key === 'PageDown' ? 5 : 1;
      setScrollOffset((prev) => Math.max(0, prev - delta));
      return;
    }

    if (e.key === 'Enter') {
      if (!e.nativeEvent.isComposing) {
        e.preventDefault();
        submitCurrentInput();
      }
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      stepHistory(-1);
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      stepHistory(1);
      return;
    }

    if (e.key === 'Tab') {
      e.preventDefault();
      runTabComplete();
    }
  };

  const bridgeStyle =
    viewportStyle.vvBottom !== null
      ? ({
          '--vv-bottom': `${viewportStyle.vvBottom}px`,
          '--vv-kb-gap': viewportStyle.kbOpen
            ? '28px'
            : 'calc(20px + var(--safe-bottom))',
        } as React.CSSProperties)
      : undefined;

  return (
    <form
      className="terminal-input-bridge"
      onSubmit={handleSubmit}
      style={bridgeStyle}
    >
      <span className="terminal-bridge-prompt" aria-hidden="true">$</span>
      <input
        ref={inputRef}
        type="text"
        className="terminal-bridge-input"
        value={input}
        onChange={(e) => {
          setInput(e.target.value);
          if (scrollOffset !== 0) setScrollOffset(0);
        }}
        onKeyDown={handleKeyDown}
        onFocus={() => {
          focusedRef.current = true;
          setFocused(true);
          scheduleViewportSync();
        }}
        onBlur={() => {
          focusedRef.current = false;
          setFocused(false);
          scheduleViewportSync();
        }}
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="send"
        placeholder="Type command (help, ls)..."
        aria-label="MacBook terminal input — type a command and press Enter"
      />
      <button
        type="button"
        className="terminal-bridge-key"
        tabIndex={-1}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          runTabComplete();
          focusInput();
        }}
        aria-label="Autocomplete command"
      >
        Tab
      </button>
      <button
        type="button"
        className="terminal-bridge-key"
        tabIndex={-1}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          stepHistory(-1);
          focusInput();
        }}
        aria-label="Previous command"
      >
        ↑
      </button>
      <button
        type="submit"
        className="terminal-bridge-send"
        aria-label="Run command"
      >
        ↵
      </button>
    </form>
  );
}
