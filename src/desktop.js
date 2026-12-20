// The desktop: the real mouse and keyboard.
//   Hyprland: hyprctl moves the pointer, a uinput device (helper/mouse.py)
//   clicks and scrolls, wtype types (it brings its own keymap, so any
//   keyboard layout works).
//   X11: xdotool does it all.
// HAND_DESKTOP=hyprland|x11 picks one; otherwise it is found from the session.
import { spawn, execFile } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { readClip, writeClip } from './clipboard.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const MOUSE_HELPER = path.join(here, '..', 'helper', 'mouse.py');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: 15000 }, (err, out, errOut) => {
      if (err) {
        if (err.code === 'ENOENT') reject(new Error(`${cmd} is not installed.`));
        else reject(new Error(`${cmd} failed: ${(errOut || err.message).trim()}`));
      } else resolve(out);
    });
  });
}

export function desktopKind() {
  const want = process.env.HAND_DESKTOP;
  if (want === 'hyprland' || want === 'x11') return want;
  if (process.env.HYPRLAND_INSTANCE_SIGNATURE) return 'hyprland';
  if (process.env.DISPLAY) return 'x11';
  return null;
}

// Key names people write → X keysym names (used by both wtype and xdotool).
const KEYSYM = {
  enter: 'Return', return: 'Return', esc: 'Escape', escape: 'Escape', tab: 'Tab',
  backspace: 'BackSpace', delete: 'Delete', del: 'Delete', insert: 'Insert', ins: 'Insert',
  up: 'Up', down: 'Down', left: 'Left', right: 'Right', home: 'Home', end: 'End',
  pageup: 'Prior', pgup: 'Prior', pagedown: 'Next', pgdn: 'Next', space: 'space',
  menu: 'Menu', print: 'Print', capslock: 'Caps_Lock',
  '+': 'plus', '-': 'minus', '=': 'equal', ',': 'comma', '.': 'period', '/': 'slash',
  '\\': 'backslash', ';': 'semicolon', "'": 'apostrophe', '[': 'bracketleft', ']': 'bracketright',
  '`': 'grave', ' ': 'space',
};
export function keysym(key) {
  if (KEYSYM[key] !== undefined) return KEYSYM[key];
  if (/^f([1-9]|1[0-9]|2[0-4])$/.test(key)) return key.toUpperCase();
  return key;
}
const XMOD = { ctrl: 'ctrl', shift: 'shift', alt: 'alt', super: 'super' };
const WMOD = { ctrl: 'ctrl', shift: 'shift', alt: 'alt', super: 'logo' };
const XBUTTON = { left: 1, middle: 2, right: 3 };

export class Desktop {
  constructor({ kind = desktopKind(), log = () => {} } = {}) {
    if (!kind) throw new Error('No desktop found: hand needs Hyprland or an X11 display.');
    this.kind = kind;
    this.log = log;
    this.mouse = null;
  }

  // ready starts the virtual mouse (Hyprland) and returns its device path.
  async ready() {
    if (this.kind !== 'hyprland') return null;
    if (this.mouse) return this.mouse.ready;
    const p = spawn('python3', [MOUSE_HELPER], { stdio: ['pipe', 'pipe', 'pipe'] });
    const lines = createInterface({ input: p.stdout });
    const waiting = [];
    let errText = '';
    p.stderr.on('data', (d) => (errText += d));
    const mouse = { p, waiting, events: [] };
    mouse.ready = new Promise((resolve, reject) => {
      mouse.fail = reject;
      lines.on('line', (l) => {
        if (l.startsWith('ready ')) return resolve(l.slice(6));
        if (l.startsWith('event ')) return mouse.events.push(l.slice(6)); // dry run (tests)
        const w = waiting.shift();
        if (!w) return;
        if (l.startsWith('error')) w.reject(new Error('The virtual mouse: ' + l.slice(6)));
        else w.resolve();
      });
      p.on('error', reject);
      p.on('close', () => {
        const why = new Error(
          /Permission denied|PermissionError/.test(errText)
            ? 'hand cannot use /dev/uinput (no permission), so it cannot click.'
            : /No module named/.test(errText)
              ? 'python-evdev is missing (pacman -S python-evdev).'
              : 'The virtual mouse stopped: ' + errText.trim().split('\n').pop(),
        );
        reject(why);
        for (const w of waiting.splice(0)) w.reject(why);
        this.mouse = null;
      });
    });
    this.mouse = mouse;
    return mouse.ready;
  }

  async mouseCmd(cmd) {
    await this.ready();
    const m = this.mouse;
    if (!m) throw new Error('The virtual mouse is not running.');
    return new Promise((resolve, reject) => {
      m.waiting.push({ resolve, reject });
      m.p.stdin.write(cmd + '\n');
    });
  }

  async where() {
    if (this.kind === 'hyprland') {
      const [x, y] = (await run('hyprctl', ['cursorpos'])).split(',').map((s) => Math.round(Number(s)));
      return { x, y };
    }
    const out = await run('xdotool', ['getmouselocation', '--shell']);
    const x = Number(/X=(\d+)/.exec(out)[1]);
    const y = Number(/Y=(\d+)/.exec(out)[1]);
    return { x, y };
  }

  async move({ x, y }) {
    if (this.kind === 'hyprland') {
      const X = Math.round(x), Y = Math.round(y);
      // Hyprland 0.55+ takes Lua (hl.dsp.cursor.move); older ones "movecursor x y".
      const forms = [['dispatch', `hl.dsp.cursor.move({ x = ${X}, y = ${Y} })`], ['dispatch', 'movecursor', String(X), String(Y)]];
      if (this.oldHyprland) forms.reverse();
      let why = '';
      for (const args of forms) {
        const out = await run('hyprctl', args).catch((e) => 'error ' + e.message);
        if (out.trim() === 'ok' || out.trim() === '') {
          this.oldHyprland = args[1] === 'movecursor';
          return;
        }
        why = why || out.trim().split('\n')[0];
      }
      throw new Error('hyprctl could not move the pointer: ' + why);
    } else await run('xdotool', ['mousemove', '--sync', String(x), String(y)]);
  }

  async click(button = 'left', count = 1) {
    if (this.kind === 'hyprland') await this.mouseCmd(`click ${button} ${count}`);
    else await run('xdotool', ['click', '--repeat', String(count), '--delay', '60', String(XBUTTON[button])]);
  }

  async press(button = 'left', down = true) {
    if (this.kind === 'hyprland') await this.mouseCmd(`${down ? 'down' : 'up'} ${button}`);
    else await run('xdotool', [down ? 'mousedown' : 'mouseup', String(XBUTTON[button])]);
  }

  async drag(from, to) {
    await this.move(from);
    await sleep(50);
    await this.press('left', true);
    const steps = 12;
    for (let i = 1; i <= steps; i++) {
      await this.move({ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps });
      await sleep(15);
    }
    await this.press('left', false);
  }

  async scroll(dir, n = 1) {
    if (this.kind === 'hyprland') {
      const v = { up: ['v', n], down: ['v', -n], left: ['h', -n], right: ['h', n] }[dir];
      await this.mouseCmd(`wheel ${v[0]} ${v[1]}`);
    } else {
      const b = { up: 4, down: 5, left: 6, right: 7 }[dir];
      await run('xdotool', ['click', '--repeat', String(n), '--delay', '30', String(b)]);
    }
  }

  async type(text) {
    if (this.kind === 'hyprland') await run('wtype', ['--', text]);
    else await run('xdotool', ['type', '--delay', '12', '--', text]);
  }

  async key({ mods, key }) {
    const sym = keysym(key);
    if (this.kind === 'hyprland') {
      const args = [];
      for (const m of mods) args.push('-M', WMOD[m]);
      args.push('-k', sym);
      for (const m of [...mods].reverse()) args.push('-m', WMOD[m]);
      await run('wtype', args);
    } else await run('xdotool', ['key', '--clearmodifiers', [...mods.map((m) => XMOD[m]), sym].join('+')]);
  }

  async copy(cut = false) {
    await this.key({ mods: ['ctrl'], key: cut ? 'x' : 'c' });
    await sleep(200);
    return readClip();
  }

  async paste(text) {
    if (text !== undefined) await writeClip(text);
    await sleep(50);
    await this.key({ mods: ['ctrl'], key: 'v' });
  }

  async close() {
    if (this.mouse) {
      this.mouse.p.stdin.end();
      this.mouse = null;
    }
  }
}
