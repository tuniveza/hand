#!/usr/bin/env node
// hand: automated mouse and keyboard, for the desktop and for Puppeteer.
import { resolveScript, loadScript, listScripts } from '../src/files.js';
import { Runner } from '../src/runner.js';
import { check, HELP } from '../src/script.js';
import { Desktop } from '../src/desktop.js';

const USAGE = `hand: automated mouse and keyboard (desktop and Puppeteer)

  hand                      the window (a proper GUI)
  hand gui [script]         the window
  hand tui [script]         the terminal screen
  hand run <script>         play a script, printing each step
  hand do <step> [; step]   play steps written right here, e.g.
                            hand do "move 400 300; click; type hi"
  hand where                print where the pointer is
  hand list                 list your scripts
  hand steps                list every step you can write

A script is a name (kept in ~/.local/share/hand) or a path to a .hand file.
Options: --browser   start on the browser instead of the desktop
         --headless  hand's own Chromium runs without a window
         --pace <ms> time between steps (default 80)`;

const args = process.argv.slice(2);
const flag = (f) => {
  const i = args.indexOf(f);
  if (i < 0) return false;
  args.splice(i, 1);
  return true;
};
const value = (f) => {
  const i = args.indexOf(f);
  if (i < 0) return null;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
};
const startBrowser = flag('--browser');
const headless = flag('--headless');
const pace = Number(value('--pace') ?? 80);
const [cmd = 'gui', ...rest] = args;

async function play(text) {
  const bad = check(text);
  if (bad) throw bad;
  const runner = new Runner({ pace, target: startBrowser ? 'browser' : 'desktop', log: (t) => console.log(t) });
  if (headless) runner.getBrowser().headless = true;
  const ac = new AbortController();
  process.on('SIGINT', () => ac.abort());
  try {
    await runner.run(text, { signal: ac.signal });
  } finally {
    await runner.close();
  }
}

try {
  switch (cmd) {
    case 'gui': {
      const { startGui } = await import('../src/gui.js');
      await startGui(resolveScript(rest[0]));
      break;
    }
    case 'tui': {
      const { startTui } = await import('../src/tui.js');
      await startTui(resolveScript(rest[0]));
      break;
    }
    case 'run':
      if (!rest[0]) throw new Error('hand run needs a script name or file.');
      await play(loadScript(resolveScript(rest[0])));
      break;
    case 'do':
      await play(rest.join(' ').split(/\s*;\s*/).join('\n'));
      break;
    case 'where': {
      const p = await new Desktop().where();
      console.log(`${p.x} ${p.y}`);
      break;
    }
    case 'list':
      for (const f of listScripts()) console.log(f);
      break;
    case 'steps':
      for (const [a, b] of HELP) console.log(a.padEnd(26) + b);
      break;
    case 'help':
    case '-h':
    case '--help':
      console.log(USAGE);
      break;
    default:
      console.error(`“${cmd}” is not a hand command.\n\n${USAGE}`);
      process.exit(2);
  }
} catch (e) {
  console.error('hand: ' + e.message);
  process.exit(1);
}
