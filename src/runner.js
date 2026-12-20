// The runner: plays steps on the desktop or the browser.
import { parse } from './script.js';
import { Desktop } from './desktop.js';
import { Browser } from './browser.js';
import { writeClip } from './clipboard.js';

const sleep = (ms, signal) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(stopped());
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => (clearTimeout(t), reject(stopped())), { once: true });
  });

function stopped() {
  const e = new Error('Stopped.');
  e.stopped = true;
  return e;
}

const BROWSER_ONLY = (step) => `Line ${step.line}: “${step.raw}” names an element, which works in the browser only. Put a “browser” line above it.`;

export class Runner {
  // desktop / browser: ready-made ones (e.g. new Browser({page}) for your own
  // Puppeteer page). log(text, kind) hears every step. pace: ms between steps.
  constructor({ desktop = null, browser = null, log = () => {}, pace = 80, target = 'desktop' } = {}) {
    this.desktop = desktop;
    this.browser = browser;
    this.log = log;
    this.pace = pace;
    this.target = target;
    this.clip = '';
  }

  getDesktop() {
    if (!this.desktop) this.desktop = new Desktop({ log: this.log });
    return this.desktop;
  }

  getBrowser() {
    if (!this.browser) this.browser = new Browser({ log: this.log });
    return this.browser;
  }

  // run plays a script (text) or parsed steps. Stops when signal aborts.
  async run(script, { signal } = {}) {
    const steps = typeof script === 'string' ? parse(script) : script;
    const t0 = Date.now();
    let count = 0;
    const play = async (list) => {
      for (const step of list) {
        if (signal?.aborted) throw stopped();
        if (step.verb === 'repeat') {
          for (let i = 1; i <= step.n; i++) {
            this.log(`↻ line ${step.line}: round ${i} of ${step.n}`, 'step');
            await play(step.steps);
          }
          continue;
        }
        this.log(`▶ line ${step.line}: ${step.raw}`, 'step');
        await this.step(step, signal);
        count++;
        if (this.pace) await sleep(this.pace, signal);
      }
    };
    await play(steps);
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    this.log(`✓ Done: ${count} step${count === 1 ? '' : 's'} in ${secs} s.`, 'done');
    return count;
  }

  async step(step, signal) {
    const v = step.verb;
    if (v === 'desktop' || v === 'browser') {
      this.target = v;
      return;
    }
    if (v === 'open') {
      if (this.target !== 'browser') this.log('  (open switches to the browser)', 'note');
      this.target = 'browser';
      return this.getBrowser().open(step.url);
    }
    if (v === 'clip') {
      this.clip = step.text;
      return writeClip(step.text);
    }
    if (v === 'wait' && step.ms !== undefined) return sleep(step.ms, signal);

    const onBrowser = this.target === 'browser';
    const usesCss = [step.at, step.from, step.to].some((s) => s && s.css !== undefined) || (v === 'wait' && step.css);
    if (!onBrowser && usesCss) throw new Error(BROWSER_ONLY(step));
    const d = onBrowser ? this.getBrowser() : this.getDesktop();

    switch (v) {
      case 'move':
        return d.move(step.at);
      case 'click':
      case 'double': {
        const count = v === 'double' ? 2 : 1;
        if (onBrowser) return d.click(step.button, count, step.at);
        if (step.at) await d.move(step.at);
        return d.click(step.button, count);
      }
      case 'down':
      case 'up':
        return d.press(step.button, v === 'down');
      case 'drag':
        return d.drag(step.from, step.to);
      case 'scroll':
        return d.scroll(step.dir, step.n);
      case 'type':
        return d.type(step.text);
      case 'key':
        for (const k of step.keys) await d.key(k);
        return;
      case 'copy':
      case 'cut': {
        const text = await d.copy(v === 'cut');
        this.clip = text;
        this.log(`  clipboard: “${short(text)}”`, 'note');
        return;
      }
      case 'paste':
        return d.paste(step.text);
      case 'wait':
        return d.waitFor(step.css, signal);
    }
    throw new Error(`Line ${step.line}: hand cannot do “${v}”.`);
  }

  async close() {
    await this.desktop?.close();
    await this.browser?.close();
  }
}

export function short(text, n = 40) {
  const one = String(text).replace(/\s+/g, ' ');
  return one.length > n ? one.slice(0, n - 1) + '…' : one;
}
