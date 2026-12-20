// The desktop side, checked without touching your screen:
//  - X11: a hidden Xvfb display with Chromium on it, driven by xdotool.
//  - Hyprland: the virtual mouse is grabbed away from the desktop by the test,
//    and hyprctl / wtype are stand-ins that write down what they were asked.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { Runner, Desktop, findChromium } from '../src/index.js';

process.env.HAND_CLIPBOARD = 'memory';
const have = (c) => { try { execFileSync('which', [c], { stdio: 'ignore' }); return true; } catch { return false; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('X11: real clicks, typing, keys and a drag on a hidden screen', async (t) => {
  if (!have('Xvfb') || !have('xdotool') || !findChromium()) return t.skip('needs Xvfb, xdotool, Chromium');
  const display = ':' + (90 + Math.floor(Math.random() * 9));
  const x = spawn('Xvfb', [display, '-screen', '0', '1000x700x24', '-nolisten', 'tcp'], { stdio: 'ignore' });
  const saved = { DISPLAY: process.env.DISPLAY, WAYLAND_DISPLAY: process.env.WAYLAND_DISPLAY };
  await sleep(600);
  let browser;
  try {
    browser = await puppeteer.launch({
      executablePath: findChromium(), headless: false, defaultViewport: null,
      ignoreDefaultArgs: ['--enable-automation'],
      env: { ...process.env, DISPLAY: display, WAYLAND_DISPLAY: '' },
      args: ['--ozone-platform=x11', '--kiosk', '--window-position=0,0', '--window-size=1000,700', '--no-first-run', '--password-store=basic'],
    });
    const page = (await browser.pages())[0];
    await page.setContent(`<body style="margin:0">
<input id="a" style="position:absolute;left:50px;top:50px;width:200px" value="moved text">
<input id="b" style="position:absolute;left:50px;top:120px;width:200px">
<div id="box" style="position:absolute;left:400px;top:300px;width:60px;height:60px;background:red"></div>
<script>window.log=[]; onmousedown=e=>log.push('down'+e.button); ondblclick=()=>log.push('dbl'); oncontextmenu=e=>{e.preventDefault();log.push('ctx')};
let d=false; box.onmousedown=()=>d=true; onmousemove=e=>{if(d){box.style.left=(e.clientX-30)+'px';box.style.top=(e.clientY-30)+'px'}}; onmouseup=()=>d=false;</script>`);
    await sleep(500);
    process.env.DISPLAY = display;
    delete process.env.WAYLAND_DISPLAY;
    const desk = new Desktop({ kind: 'x11' });
    const run = new Runner({ desktop: desk, pace: 60 });
    await run.run(`click 150 60
key ctrl+a ctrl+c
click 150 130
key ctrl+v
type  + typed
click right 600 600
double 700 600
drag 430 330 to 630 230`);
    await sleep(300);
        assert.equal(await page.$eval("#b", (e) => e.value), "moved text + typed");
    const log = await page.evaluate(() => log);
    assert.deepEqual(log.slice(0, 5), ['down0', 'down0', 'down2', 'ctx', 'down0']);
    assert.ok(log.includes('dbl'), 'double-click seen: ' + log);
    assert.deepEqual(await page.$eval('#box', (e) => [e.style.left, e.style.top]), ['600px', '200px']);
    assert.deepEqual(await desk.where(), { x: 630, y: 230 });
  } finally {
    Object.assign(process.env, saved);
    if (saved.WAYLAND_DISPLAY === undefined) delete process.env.WAYLAND_DISPLAY;
    await browser?.close();
    x.kill();
  }
});

test('Hyprland: mouse events, hyprctl and wtype calls (dry run: nothing reaches your screen)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hand-'));
  const calls = path.join(dir, 'calls');
  for (const name of ['hyprctl', 'wtype']) {
    fs.writeFileSync(path.join(dir, name), `#!/bin/sh\necho "${name} $*" >> ${calls}\n[ "$1" = cursorpos ] && echo "12.4, 34"\ncase "$2" in hl.dsp.*) echo "error: old Hyprland"; exit 7;; esac\n[ "$1" = dispatch ] && echo ok\nexit 0\n`, { mode: 0o755 });
  }
  const saved = { PATH: process.env.PATH, HAND_MOUSE_DRY: process.env.HAND_MOUSE_DRY };
  process.env.PATH = dir + ':' + saved.PATH;
  process.env.HAND_MOUSE_DRY = '1';
  const desk = new Desktop({ kind: 'hyprland' });
  try {
    assert.equal(await desk.ready(), 'dry');
    const run = new Runner({ desktop: desk, pace: 0 });
    await run.run('move 100 200\nclick\nclick right 5 6\ndouble\ndown middle\nup middle\nscroll down 2\nscroll right 1\ntype Héllo wörld\nkey ctrl+shift+t super+enter\npaste hi\ndrag 0 0 to 12 24');
    assert.deepEqual(await desk.where(), { x: 12, y: 34 });
    assert.deepEqual(desk.mouse.events, [
      'BTN_LEFT 1', 'BTN_LEFT 0', 'BTN_RIGHT 1', 'BTN_RIGHT 0',
      'BTN_LEFT 1', 'BTN_LEFT 0', 'BTN_LEFT 1', 'BTN_LEFT 0',
      'BTN_MIDDLE 1', 'BTN_MIDDLE 0',
      'REL_WHEEL -1', 'REL_WHEEL -1', 'REL_HWHEEL 1',
      'BTN_LEFT 1', 'BTN_LEFT 0',
    ]);
    const all = fs.readFileSync(calls, 'utf8').trim().split('\n');
    // New Lua form first; this stand-in is an old Hyprland, so hand falls back and remembers.
    assert.equal(all[0], 'hyprctl dispatch hl.dsp.cursor.move({ x = 100, y = 200 })');
    assert.equal(all.filter((l) => l.includes('hl.dsp')).length, 1);
    const c = all.slice(1);
    assert.deepEqual(c.slice(0, 6), [
      'hyprctl dispatch movecursor 100 200',
      'hyprctl dispatch movecursor 5 6',
      'wtype -- Héllo wörld',
      'wtype -M ctrl -M shift -k t -m shift -m ctrl',
      'wtype -M logo -k Return -m logo',
      'wtype -M ctrl -k v -m ctrl',
    ]);
    assert.equal(c.filter((l) => l.startsWith('hyprctl dispatch movecursor')).length, 2 + 13);
    assert.equal(c.at(-2), 'hyprctl dispatch movecursor 12 24');
  } finally {
    Object.assign(process.env, saved);
    if (saved.HAND_MOUSE_DRY === undefined) delete process.env.HAND_MOUSE_DRY;
    await desk.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Hyprland: the virtual mouse appears as a real device (no clicks sent)', async (t) => {
  if (!process.env.HYPRLAND_INSTANCE_SIGNATURE || !have('hyprctl')) return t.skip('not in Hyprland');
  try { fs.accessSync('/dev/uinput', fs.constants.W_OK); } catch { return t.skip('no uinput permission'); }
  const desk = new Desktop({ kind: 'hyprland' });
  try {
    await desk.ready();
    const devices = JSON.parse(execFileSync('hyprctl', ['devices', '-j']).toString());
    assert.ok(devices.mice.some((m) => m.name === 'hand-virtual-mouse'), 'Hyprland lists hand-virtual-mouse');
  } finally {
    await desk.close();
  }
});
