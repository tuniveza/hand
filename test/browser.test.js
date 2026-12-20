// Drives a real headless Chromium through Puppeteer, on a page made here.
import test from 'node:test';
import assert from 'node:assert/strict';
import puppeteer from 'puppeteer-core';
import { Runner, Browser, findChromium, readClip, writeClip } from '../src/index.js';

process.env.HAND_CLIPBOARD = 'memory';

const PAGE = `<!doctype html><body style="margin:0;height:3000px">
<input id="a" style="position:absolute;left:20px;top:20px;width:200px" value="Copy me please">
<input id="b" style="position:absolute;left:20px;top:80px;width:200px">
<textarea id="t" style="position:absolute;left:300px;top:20px"></textarea>
<button id="go" style="position:absolute;left:20px;top:140px">Go</button>
<div id="box" style="position:absolute;left:400px;top:200px;width:50px;height:50px;background:red"></div>
<script>
  window.log = [];
  go.onclick = () => log.push('click');
  go.oncontextmenu = (e) => { e.preventDefault(); log.push('right'); };
  go.ondblclick = () => log.push('double');
  let dragging = false;
  box.onmousedown = () => dragging = true;
  onmousemove = (e) => { if (dragging) { box.style.left = (e.clientX - 25) + 'px'; box.style.top = (e.clientY - 25) + 'px'; } };
  onmouseup = () => dragging = false;
</script>`;

test('a Puppeteer page: click, type, keys, copy, paste, drag, scroll', async (t) => {
  const exe = findChromium();
  if (!exe) return t.skip('no Chromium');
  const browser = await puppeteer.launch({ executablePath: exe, headless: true });
  try {
    const page = await browser.newPage();
    await page.setContent(PAGE);
    const logs = [];
    const run = new Runner({ browser: new Browser({ page }), target: 'browser', pace: 0, log: (l) => logs.push(l) });
    await run.run(`
click #a
key ctrl+a
copy
click #b
paste
type !
key enter
click #go
click right #go
double #go
drag #box to 600 400
clip from the clipboard
click #t
paste
type  and typed
key ctrl+a ctrl+x
`);
    assert.equal(await page.$eval('#b', (e) => e.value), 'Copy me please!');
    assert.deepEqual(await page.evaluate(() => log), ['click', 'right', 'click', 'click', 'double']);
    const box = await page.$eval('#box', (e) => [e.style.left, e.style.top]);
    assert.deepEqual(box, ['575px', '375px']);
    assert.equal(await readClip(), 'from the clipboard and typed');
    assert.equal(await page.$eval('#t', (e) => e.value), '');
    assert.match(logs.at(-1), /Done: 16 steps/);
    await run.run('move 300 300\nscroll down 5');
    assert.equal(await page.evaluate(() => scrollY), 500);

    await writeClip('x');
    await assert.rejects(run.run('click #nope'), /No element matches “#nope”/);
    await assert.rejects(new Runner({ target: 'desktop' }).run('click #go'), /browser only/);
  } finally {
    await browser.close();
  }
});

test('stop in the middle', async (t) => {
  const exe = findChromium();
  if (!exe) return t.skip('no Chromium');
  const run = new Runner({ pace: 0 });
  const ac = new AbortController();
  setTimeout(() => ac.abort(), 100);
  await assert.rejects(run.run('wait 5000\nwait 5000', { signal: ac.signal }), /Stopped/);
});
