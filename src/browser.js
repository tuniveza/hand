// The browser: a Puppeteer page. hand can drive a page you made with
// Puppeteer yourself (new Browser({page})) or start its own Chromium.
import { existsSync } from 'node:fs';
import { readClip, writeClip } from './clipboard.js';

const PKEY = {
  enter: 'Enter', return: 'Enter', esc: 'Escape', escape: 'Escape', tab: 'Tab',
  backspace: 'Backspace', delete: 'Delete', del: 'Delete', insert: 'Insert', ins: 'Insert',
  up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight',
  home: 'Home', end: 'End', pageup: 'PageUp', pgup: 'PageUp', pagedown: 'PageDown', pgdn: 'PageDown',
  space: ' ', menu: 'ContextMenu', capslock: 'CapsLock',
};
const PMOD = { ctrl: 'Control', shift: 'Shift', alt: 'Alt', super: 'Meta' };
// Editing shortcuts Chromium only runs when told to.
const COMMAND = { a: 'SelectAll', c: 'Copy', x: 'Cut', v: 'Paste', z: 'Undo', y: 'Redo' };

export function puppeteerKey(key) {
  if (PKEY[key]) return PKEY[key];
  if (/^f([1-9]|1[0-9]|2[0-4])$/.test(key)) return key.toUpperCase();
  return key;
}

export function findChromium() {
  const list = [process.env.HAND_CHROMIUM, '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome-stable', '/usr/bin/google-chrome'];
  return list.find((p) => p && existsSync(p)) || null;
}

const SELECTION = () => {
  const el = document.activeElement;
  if (el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && typeof el.selectionStart === 'number'))) {
    return el.value.slice(el.selectionStart, el.selectionEnd);
  }
  return String(getSelection());
};

export class Browser {
  // page: your own Puppeteer page. headless: for hand's own Chromium.
  constructor({ page = null, headless, log = () => {} } = {}) {
    this.page = page;
    this.own = null;
    this.headless = headless ?? (process.env.HAND_HEADLESS === '1' || !(process.env.DISPLAY || process.env.WAYLAND_DISPLAY));
    this.log = log;
    this.pos = { x: 0, y: 0 };
  }

  async ready() {
    if (this.page && !this.page.isClosed()) {
      // A tab in the background gets no input events: bring it forward once.
      if (this.fronted !== this.page) {
        this.fronted = this.page;
        await this.page.bringToFront().catch(() => {});
      }
      return this.page;
    }
    const exe = findChromium();
    if (!exe) throw new Error('No Chromium found. Set HAND_CHROMIUM to a Chrome or Chromium program.');
    const puppeteer = (await import('puppeteer-core')).default;
    this.own = await puppeteer.launch({
      executablePath: exe,
      headless: this.headless,
      defaultViewport: this.headless ? { width: 1280, height: 800 } : null,
      ignoreDefaultArgs: ['--enable-automation'],
      args: ['--no-first-run', '--no-default-browser-check'],
    });
    const pages = await this.own.pages();
    this.page = pages[0] || (await this.own.newPage());
    this.fronted = this.page;
    return this.page;
  }

  // at turns {x,y} or {css} into a point on the page.
  async at(spot) {
    const page = await this.ready();
    if (!spot) return this.pos;
    if (spot.css === undefined) return spot;
    const el = await page.$(spot.css);
    if (!el) throw new Error(`No element matches “${spot.css}” on this page.`);
    await el.scrollIntoView().catch(() => {});
    const box = await el.boundingBox();
    if (!box) throw new Error(`“${spot.css}” is on the page but cannot be seen.`);
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }

  async open(url) {
    const page = await this.ready();
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
  }

  async move(spot) {
    const page = await this.ready();
    const p = await this.at(spot);
    await page.mouse.move(p.x, p.y, { steps: 5 });
    this.pos = p;
  }

  async click(button = 'left', count = 1, spot = null) {
    const page = await this.ready();
    if (spot) await this.move(spot);
    const { x, y } = this.pos;
    await page.mouse.move(x, y);
    for (let i = 1; i <= count; i++) {
      await page.mouse.down({ button, clickCount: i });
      await page.mouse.up({ button, clickCount: i });
    }
  }

  async press(button = 'left', down = true) {
    const page = await this.ready();
    if (down) await page.mouse.down({ button });
    else await page.mouse.up({ button });
  }

  async drag(from, to) {
    const page = await this.ready();
    const a = await this.at(from);
    const b = await this.at(to);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 12 });
    await page.mouse.up();
    this.pos = b;
  }

  async scroll(dir, n = 1) {
    const page = await this.ready();
    const d = 100 * n;
    const delta = { up: [0, -d], down: [0, d], left: [-d, 0], right: [d, 0] }[dir];
    await page.mouse.move(this.pos.x, this.pos.y);
    await page.mouse.wheel({ deltaX: delta[0], deltaY: delta[1] });
    await new Promise((r) => setTimeout(r, 120));
  }

  async type(text) {
    const page = await this.ready();
    await page.keyboard.type(text, { delay: 8 });
  }

  async key({ mods, key }) {
    const page = await this.ready();
    const k = key.length === 1 ? key : key.toLowerCase();
    if (mods.length === 1 && mods[0] === 'ctrl' && 'cxv'.includes(k) && k.length === 1) {
      // The real clipboard is outside the page: do it the way a person expects.
      if (k === 'v') return this.paste();
      return this.copy(k === 'x');
    }
    for (const m of mods) await page.keyboard.down(PMOD[m]);
    const opts = mods.includes('ctrl') && COMMAND[k] ? { commands: [COMMAND[k]] } : {};
    try {
      await page.keyboard.press(puppeteerKey(key), opts);
    } finally {
      for (const m of [...mods].reverse()) await page.keyboard.up(PMOD[m]);
    }
  }

  async copy(cut = false) {
    const page = await this.ready();
    const text = await page.evaluate(SELECTION);
    await writeClip(text);
    if (cut && text) await page.keyboard.press('Delete');
    return text;
  }

  async paste(text) {
    const page = await this.ready();
    const t = text ?? (await readClip());
    if (t) await page.keyboard.sendCharacter(t);
  }

  async waitFor(css, signal) {
    const page = await this.ready();
    await page.waitForSelector(css, { timeout: 30000, signal });
  }

  async close() {
    if (this.own) await this.own.close().catch(() => {});
    this.own = null;
    this.page = null;
  }
}
