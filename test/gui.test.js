// The window, loaded in a headless Chromium: edit, add steps, run, log.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { makeServer } from '../src/gui.js';
import { Runner, Browser, findChromium } from '../src/index.js';

process.env.HAND_CLIPBOARD = 'memory';

test('the window: edit, add a step, run on a Puppeteer page, see the log', async (t) => {
  const exe = findChromium();
  if (!exe) return t.skip('no Chromium');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'hand-gui-'));
  process.env.HAND_HOME = home;
  const file = path.join(home, 'test.hand');
  fs.writeFileSync(file, 'browser\n');
  const chrome = await puppeteer.launch({ executablePath: exe, headless: true });
  const chrome2 = await puppeteer.launch({ executablePath: exe, headless: true });
  const target = (await chrome2.pages())[0];
  await target.setContent('<input id="a" value="from the page"><input id="b">');
  const app = makeServer(file, { runner: new Runner({ browser: new Browser({ page: target }), pace: 0 }) });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  try {
    // No token, no entry.
    assert.equal((await fetch(base + '/api/state')).status, 403);
    assert.equal((await fetch(base + '/')).status, 403);

    const ui = await chrome.newPage();
    await ui.setViewport({ width: 1180, height: 780 });
    await ui.goto(`${base}/?t=${app.token}`);
    await ui.waitForFunction(() => document.getElementById('ed').value === 'browser');
    await ui.click('#ed');
    await ui.keyboard.press('End');
    await ui.keyboard.type('\nclick #a\nkey ctrl+a\n');
    await ui.evaluate(() => [...document.querySelectorAll('#parts button')].find((b) => b.textContent === 'Copy').click());
    await ui.keyboard.type('\nclick #b\npaste\njump');
    await ui.waitForFunction(() => document.getElementById('problem').textContent.includes('Line 7'));
    for (let i = 0; i < 4; i++) await ui.keyboard.press('Backspace');
    await ui.waitForFunction(() => document.getElementById('saved').textContent === 'saved' && document.getElementById('problem').className.includes('ok'));
    assert.equal(fs.readFileSync(file, 'utf8'), 'browser\nclick #a\nkey ctrl+a\ncopy\nclick #b\npaste\n');
    await ui.keyboard.down('Control');
    await ui.keyboard.press('Enter');
    await ui.keyboard.up('Control');
    await ui.waitForFunction(() => document.getElementById('log').textContent.includes('Done: 6 steps'), { timeout: 15000 }).catch(async (e) => { console.log('LOG', await ui.$eval('#log', (l) => l.innerText), await ui.$eval('#problem', (l) => l.innerText)); throw e; });
    assert.equal(await target.$eval('#b', (e) => e.value), 'from the page');
    await ui.waitForFunction(() => document.getElementById('clip').textContent === 'from the page');
    await ui.screenshot({ path: process.env.HAND_SHOT || path.join(home, 'gui.png') });
  } finally {
    await app.close();
    app.server.close();
    await chrome.close();
    await chrome2.close();
    fs.rmSync(home, { recursive: true, force: true });
  }
});
