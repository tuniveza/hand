// hand in a window: a small local server, shown in a Chromium app window
// that Puppeteer opens. Only this window can talk to it (a secret token, and
// it listens on 127.0.0.1 only).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Runner } from './runner.js';
import { check, HELP } from './script.js';
import { Desktop, desktopKind } from './desktop.js';
import { readClip } from './clipboard.js';
import { loadScript, saveScript, listScripts, resolveScript } from './files.js';
import { findChromium } from './browser.js';

const here = path.dirname(fileURLToPath(import.meta.url));

export function makeServer(firstFile, { runner = new Runner() } = {}) {
  const token = crypto.randomBytes(18).toString('hex');
  let file = firstFile;
  let busy = null;
  const listeners = new Set();
  const send = (type, data) => {
    const msg = `data: ${JSON.stringify({ type, ...data })}\n\n`;
    for (const res of listeners) res.write(msg);
  };
  runner.log = (text, kind) => send('log', { text, kind, target: runner.target });
  const desk = desktopKind() ? new Desktop() : null;

  const state = async () => ({
    file,
    name: path.basename(file),
    text: loadScript(file),
    target: runner.target,
    clip: await readClip(),
    busy: !!busy,
    desktop: desktopKind(),
    help: HELP,
    scripts: listScripts().map((f) => path.basename(f, '.hand')),
  });

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const json = (code, obj) => {
      res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(obj));
    };
    const { port } = server.address();
    if (req.headers.host !== `127.0.0.1:${port}`) return json(403, { error: 'Wrong host.' });
    if (url.pathname === '/') {
      if (url.searchParams.get('t') !== token) return json(403, { error: 'No.' });
      const page = fs.readFileSync(path.join(here, 'gui.html'), 'utf8').replace('__TOKEN__', token);
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(page);
    }
    const t = req.headers['x-hand-token'] || url.searchParams.get('t');
    if (t !== token) return json(403, { error: 'No.' });

    let body = {};
    if (req.method === 'POST') {
      let raw = '';
      for await (const c of req) raw += c;
      try {
        body = JSON.parse(raw || '{}');
      } catch {
        return json(400, { error: 'Bad request.' });
      }
    }
    try {
      switch (url.pathname) {
        case '/api/events':
          res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
          res.write(': hi\n\n');
          listeners.add(res);
          req.on('close', () => listeners.delete(res));
          return;
        case '/api/state':
          return json(200, await state());
        case '/api/save': {
          saveScript(file, String(body.text ?? ''));
          const bad = check(String(body.text ?? ''));
          return json(200, { problem: bad ? { line: bad.line, message: bad.message } : null });
        }
        case '/api/open':
          file = resolveScript(String(body.name || 'first'));
          return json(200, await state());
        case '/api/run': {
          if (busy) return json(409, { error: 'Already running. Stop it first.' });
          const text = String(body.text ?? '');
          const bad = check(text);
          if (bad) return json(200, { problem: { line: bad.line, message: bad.message } });
          busy = new AbortController();
          json(200, { started: true });
          send('busy', { busy: true });
          try {
            await runner.run(text, { signal: busy.signal });
          } catch (e) {
            send('log', { text: '✗ ' + e.message, kind: e.stopped ? 'note' : 'error' });
          } finally {
            busy = null;
            send('busy', { busy: false, clip: await readClip(), target: runner.target });
          }
          return;
        }
        case '/api/stop':
          busy?.abort();
          return json(200, { ok: true });
        case '/api/pointer':
          if (!desk) return json(200, { error: 'No desktop to read the pointer from.' });
          return json(200, await desk.where());
        case '/api/clip':
          return json(200, { clip: await readClip() });
      }
      json(404, { error: 'Not found.' });
    } catch (e) {
      json(500, { error: e.message });
    }
  });
  return { server, token, runner, close: async () => (busy?.abort(), await runner.close()) };
}

export async function startGui(file, { open = true } = {}) {
  const app = makeServer(file);
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const { port } = app.server.address();
  const url = `http://127.0.0.1:${port}/?t=${app.token}`;
  if (!open) return { ...app, url };

  const exe = findChromium();
  if (!exe) throw new Error('The window needs Chromium. Use “hand tui” for the terminal screen.');
  const puppeteer = (await import('puppeteer-core')).default;
  const win = await puppeteer.launch({
    executablePath: exe,
    headless: false,
    defaultViewport: null,
    ignoreDefaultArgs: ['--enable-automation'],
    args: [`--app=${url}`, '--window-size=1180,780', '--class=hand', '--no-first-run', '--no-default-browser-check'],
  });
  console.log('hand: the window is open. Close it to quit.');
  await new Promise((r) => win.on('disconnected', r));
  await app.close();
  app.server.close();
}
