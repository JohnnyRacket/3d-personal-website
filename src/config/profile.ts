// Edit this file to personalize your Par 3 Island in 30 seconds.
export interface ProjectItem {
  id: string;
  name: string;
  summary: string;
  role: string;
  year: string;
  stack: string[];
  link: string;
  highlight: string;
}

export interface ProfileConfig {
  name: string;
  shortName: string;
  role: string;
  location: string;
  tagline: string;
  bio: string[];
  courseName: string;
  holeLabel: string;
  golfBag: string;
  golfClubs: {
    slot: string;
    club: string;
  }[];
  handicap: string;
  coffeeOrder: string;
  coffeeTrivia: string;
  surfBreak: string;
  surfTrivia: string;
  stack: {
    group: string;
    items: string[];
  }[];
  projects: ProjectItem[];
  socials: {
    label: string;
    handle: string;
    url: string;
  }[];
  terminalGreeting: string[];
}

export const PROFILE: ProfileConfig = {
  name: 'John Harrison',
  shortName: 'John',
  role: 'Fullstack Developer',
  location: 'The Woodlands, Texas',
  tagline: 'Shipping fullstack web apps and playful dev tools by day, chasing birdies and waves after five.',
  bio: [
    'I build fast, tactile web applications and open-source developer tools with TypeScript, React, Vue, and Node.js — including Bongo Cat Buddy, a VS Code companion with 66k+ installs that taps along as you code.',
    'Away from the editor, I spend my time swinging golf clubs, dreaming of the beach, and spending time with family.',
    'This little cel-shaded island brings my favorite corners of life together. Tap my golfer to hit a wedge shot, sink one in the giant coffee mug, or open the laptop to inspect what I build.',
  ],
  courseName: 'Par 3 Island',
  holeLabel: 'Hole 1 · Par 3 · 38 yds',
  golfBag: 'Type /bag in terminal',
  golfClubs: [
    { slot: 'Driver', club: 'Ping G430 Max' },
    { slot: 'Mini Driver', club: 'TaylorMade BRNR' },
    { slot: '5W', club: 'Callaway UW Apex Pro 19°' },
    { slot: '2i', club: 'Ping iCrossover' },
    { slot: '4i–GW', club: 'Maltby TS3' },
    { slot: '52°', club: 'Mizuno T3' },
    { slot: '58°', club: 'Mizuno T3' },
    { slot: 'Putter', club: 'TaylorMade Spider Tour X' },
  ],
  handicap: 'Mostly vibes',
  coffeeOrder: 'Single-Origin Ethiopian Espresso Latte',
  coffeeTrivia:
    'Current morning ritual: 18g light-roast Ethiopian beans, 300g water at 93°C, zero meetings before the first sip. Bonus points if you can lob a golf ball right into the latte art.',
  surfBreak: 'Dawn Patrol Longboard',
  surfTrivia:
    'Nothing clears a stubborn TypeScript bug faster than cold saltwater, a sunny striped umbrella, and a forgiving single-fin longboard. Tap the board to call in a wave — just watch out for the local shark!',
  stack: [
    {
      group: 'AI & Agents',
      items: ['Claude Code', 'Antigravity', 'GitHub Copilot', 'OpenCode', 'MCP', 'AI SDK', 'Prompt Eng'],
    },
    {
      group: 'Frontend & 3D',
      items: ['TypeScript', 'React', 'Vue', 'Next.js', 'Three.js', 'Tailwind CSS', 'Vite'],
    },
    {
      group: 'Backend & Data',
      items: ['Node.js', 'PostgreSQL', 'GraphQL', 'REST APIs', 'Redis', 'Prisma'],
    },
    {
      group: 'Shipping & Ops',
      items: ['Docker', 'AWS', 'CI/CD', 'Playwright', 'GitHub Actions', 'Vercel'],
    },
  ],
  projects: [
    {
      id: 'bongocat',
      name: 'Bongo Cat Buddy',
      summary:
        'A playful VS Code extension that puts an animated Bongo Cat companion in your editor, tapping along in real time as you write code.',
      role: 'Creator',
      year: 'VS Code',
      stack: ['TypeScript', 'VS Code API', 'Webview', 'JavaScript'],
      link: 'https://marketplace.visualstudio.com/items?itemName=JohnHarrison.bongocat-buddy',
      highlight: '66k+ VS Code Marketplace installs',
    },
    {
      id: 'happygolf',
      name: 'HappyGolf',
      summary:
        'A vibe-based golf scoring web app built for casual rounds where good swings and good company matter more than stiff tournament cards.',
      role: 'Creator',
      year: 'Web App',
      stack: ['Vue', 'TypeScript', 'Frontend'],
      link: 'https://happygolf.gloopert.com',
      highlight: 'Vibe-based round scoring',
    },
    {
      id: 'async-recipes',
      name: 'async-recipes',
      summary:
        'A recipe-sharing platform for engineers that maps out parallel cooking steps so timing a multi-dish meal reads like an async pipeline.',
      role: 'Creator',
      year: 'Web App',
      stack: ['TypeScript', 'Web App', 'Task Graph'],
      link: 'https://github.com/JohnnyRacket/async-recipes',
      highlight: 'Parallel cooking visualizer',
    },
    {
      id: 'simple-caddy-ui',
      name: 'Simple-Caddy-UI',
      summary:
        'A minimal, no-nonsense management interface for inspecting and working with Caddyfiles without fighting bloated server dashboards.',
      role: 'Creator',
      year: 'Tooling',
      stack: ['TypeScript', 'Caddy', 'Self-Hosted'],
      link: 'https://github.com/JohnnyRacket/Simple-Caddy-UI',
      highlight: 'Lightweight Caddyfile UI',
    },
  ],
  socials: [
    { label: 'GitHub', handle: '@JohnnyRacket', url: 'https://github.com/JohnnyRacket' },
    {
      label: 'LinkedIn',
      handle: 'in/johnrandolphharrison',
      url: 'https://www.linkedin.com/in/johnrandolphharrison/',
    },
  ],
  terminalGreeting: [
    '$ whoami',
    'john-harrison // fullstack dev, bongo-cat wrangler & short-game optimist',
    '$ ls',
    'about.md  bag.txt  hobbies.json  stack.json  secrets.log  golf.sh  projects/  island/',
  ],
};
