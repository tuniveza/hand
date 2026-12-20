// hand in the terminal: a step list, a log, and keys for everything.
import React, { useState, useEffect, useRef } from 'react';
import { render, Box, Text, useInput, useApp, useWindowSize } from 'ink';
import { Runner, short } from './runner.js';
import { parseLine, check, HELP, ScriptError } from './script.js';
import { Desktop, desktopKind } from './desktop.js';
import { readClip } from './clipboard.js';
import { loadScript, saveScript } from './files.js';
import path from 'node:path';

const h = React.createElement;
export const C = {
  text: '#ff4518', accent: '#ffb400', ember: '#ff6600', dim: '#8e3c1a', glow: '#fff0d6',
  error: '#ff1f4b', sel: '#5a2214', status: '#ffa66b', line: '#2e150c',
};

const KEYS = [
  ['a', 'add'], ['e', 'edit'], ['d', 'delete'], ['⇧↑↓', 'move'], ['⏎', 'run line'], ['r', 'run all'],
  ['p', 'pick spot'], ['c', 'copy line'], ['v', 'paste line'], ['?', 'help'], ['q', 'quit'],
];

// LineInput: a one-line text box with a cursor.
function useLineInput() {
  const [s, set] = useState(null); // {label, text, pos, done}
  const key = (input, k) => {
    if (!s) return false;
    const { text, pos } = s;
    if (k.escape) set(null);
    else if (k.return) s.done(text);
    else if (k.leftArrow) set({ ...s, pos: Math.max(0, pos - 1) });
    else if (k.rightArrow) set({ ...s, pos: Math.min(text.length, pos + 1) });
    else if (k.home || (k.ctrl && input === 'a')) set({ ...s, pos: 0 });
    else if (k.end || (k.ctrl && input === 'e')) set({ ...s, pos: text.length });
    else if (k.ctrl && input === 'u') set({ ...s, text: text.slice(pos), pos: 0 });
    else if (k.backspace || (k.delete && !k.meta)) {
      // Most terminals send Backspace as "delete" (DEL); both remove leftwards.
      if (pos > 0) set({ ...s, text: text.slice(0, pos - 1) + text.slice(pos), pos: pos - 1 });
    } else if (input && !k.ctrl && !k.meta) {
      set({ ...s, text: text.slice(0, pos) + input + text.slice(pos), pos: pos + input.length });
    }
    return true;
  };
  return [s, set, key];
}

function App({ file, runner }) {
  const { exit } = useApp();
  const { columns, rows } = useWindowSize();
  const [lines, setLines] = useState(() => loadScript(file).replace(/\n$/, '').split('\n'));
  const [cur, setCur] = useState(0);
  const [log, setLog] = useState([{ t: `Opened ${file}`, k: 'note' }]);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(null); // AbortController while running
  const [help, setHelp] = useState(false);
  const [clip, setClip] = useState('');
  const [ptr, setPtr] = useState(null);
  const [target, setTarget] = useState(runner.target);
  const [held, setHeld] = useState(null); // a copied line
  const [input, setInput, inputKey] = useLineInput();
  const countdown = useRef(null);

  const addLog = (t, k = 'note') => setLog((l) => [...l.slice(-300), { t, k }]);
  runner.log = (t, k) => {
    addLog(t, k);
    setTarget(runner.target);
  };

  const save = (next) => {
    setLines(next);
    saveScript(file, next.join('\n'));
    const bad = check(next.join('\n'));
    setMsg(bad ? bad.message : 'Saved.');
  };

  useEffect(() => {
    if (!desktopKind()) return;
    const d = new Desktop();
    const tick = () => d.where().then(setPtr, () => {});
    tick();
    const t = setInterval(tick, 700);
    readClip().then(setClip);
    return () => clearInterval(t);
  }, []);

  const go = async (text, what) => {
    const ac = new AbortController();
    setBusy(ac);
    setMsg(`Running ${what}… Esc stops.`);
    try {
      await runner.run(text, { signal: ac.signal });
      setMsg(`Ran ${what}.`);
    } catch (e) {
      addLog('✗ ' + e.message, 'error');
      setMsg(e.stopped ? 'Stopped.' : e.message);
    } finally {
      setBusy(null);
      setTarget(runner.target);
      readClip().then(setClip);
    }
  };

  const ask = (label, text, done) => setInput({ label, text, pos: text.length, done });
  const checked = (text, at, then) => {
    try {
      parseLine(text, at + 1);
      then();
      setInput(null);
    } catch (e) {
      if (!(e instanceof ScriptError)) throw e;
      setMsg(e.message.replace(/^Line \d+: /, ''));
    }
  };

  useInput((ch, k) => {
    if (busy) {
      if (k.escape || (k.ctrl && ch === 'c')) busy.abort();
      return;
    }
    if (countdown.current) {
      if (k.escape) {
        clearInterval(countdown.current);
        countdown.current = null;
        setMsg('Picking cancelled.');
      }
      return;
    }
    if (inputKey(ch, k)) return;
    if (help) {
      setHelp(false);
      return;
    }
    const n = lines.length;
    if (ch === 'q' || (k.ctrl && ch === 'c')) return exit();
    if (ch === '?') return setHelp(true);
    if (k.upArrow && k.shift && cur > 0) {
      const next = [...lines];
      [next[cur - 1], next[cur]] = [next[cur], next[cur - 1]];
      save(next);
      return setCur(cur - 1);
    }
    if (k.downArrow && k.shift && cur < n - 1) {
      const next = [...lines];
      [next[cur + 1], next[cur]] = [next[cur], next[cur + 1]];
      save(next);
      return setCur(cur + 1);
    }
    if (k.upArrow) return setCur(Math.max(0, cur - 1));
    if (k.downArrow) return setCur(Math.min(n - 1, cur + 1));
    if (k.pageUp) return setCur(Math.max(0, cur - 10));
    if (k.pageDown) return setCur(Math.min(n - 1, cur + 10));
    if (k.home || ch === 'g') return setCur(0);
    if (k.end || ch === 'G') return setCur(n - 1);
    if (ch === 'a' || ch === 'o')
      return ask('New step (Enter adds, Esc cancels):', '', (t) =>
        checked(t, cur + 1, () => {
          const next = [...lines];
          next.splice(cur + 1, 0, t);
          save(next);
          setCur(cur + 1);
        }),
      );
    if (ch === 'e')
      return ask('Change step (Enter keeps, Esc cancels):', lines[cur] ?? '', (t) =>
        checked(t, cur, () => {
          const next = [...lines];
          next[cur] = t;
          save(next);
        }),
      );
    if (ch === 'd') {
      if (n === 0) return;
      const next = lines.filter((_, i) => i !== cur);
      save(next.length ? next : ['']);
      return setCur(Math.min(cur, Math.max(0, next.length - 1)));
    }
    if (ch === 'c') {
      setHeld(lines[cur]);
      return setMsg('Copied the line. V pastes it below.');
    }
    if (ch === 'v' && held !== null) {
      const next = [...lines];
      next.splice(cur + 1, 0, held);
      save(next);
      return setCur(cur + 1);
    }
    if (ch === 'r') {
      const bad = check(lines.join('\n'));
      if (bad) return setMsg(bad.message);
      return go(lines.join('\n'), 'every step');
    }
    if (k.return) {
      const t = (lines[cur] ?? '').trim();
      if (!t || t.startsWith('#')) return setMsg('That line is a note, not a step.');
      if (/^(repeat|end)\b/.test(t)) return setMsg('“repeat” and “end” only run with R (run all).');
      try {
        parseLine(t, cur + 1);
      } catch (e) {
        return setMsg(e.message);
      }
      return go(t, `line ${cur + 1}`);
    }
    if (ch === 'p') {
      if (!desktopKind()) return setMsg('Picking a spot needs a desktop (Hyprland or X11).');
      let left = 3;
      setMsg(`Put the pointer on the spot: ${left}…  (Esc cancels)`);
      countdown.current = setInterval(async () => {
        left--;
        if (left > 0) return setMsg(`Put the pointer on the spot: ${left}…  (Esc cancels)`);
        clearInterval(countdown.current);
        countdown.current = null;
        try {
          const p = await new Desktop().where();
          const next = [...lines];
          next.splice(cur + 1, 0, `move ${p.x} ${p.y}`);
          save(next);
          setCur(cur + 1);
          setMsg(`Added “move ${p.x} ${p.y}”.`);
        } catch (e) {
          setMsg(e.message);
        }
      }, 1000);
    }
  });

  // Layout.
  const w = columns || 80;
  const hgt = Math.max(10, (rows || 24) - 1);
  const logW = Math.max(24, Math.floor(w * 0.38));
  const listH = hgt - 6;
  const top = Math.max(0, Math.min(cur - Math.floor(listH / 2), lines.length - listH));
  const shown = lines.slice(top, top + listH);
  const numW = String(lines.length).length;

  const title = h(
    Box,
    { justifyContent: 'space-between', width: w },
    h(Text, null, h(Text, { color: C.ember, bold: true }, ' ✋ hand '), h(Text, { color: C.dim }, '· '), h(Text, { color: C.status }, path.basename(file))),
    h(
      Text,
      null,
      h(Text, { color: C.dim }, 'drives the '),
      h(Text, { color: C.accent, bold: true }, target),
      h(Text, { color: C.dim }, ptr ? `  ·  pointer ${ptr.x}, ${ptr.y} ` : ' '),
    ),
  );

  const stepRows = shown.map((l, i) => {
    const at = top + i;
    const on = at === cur;
    const note = l.trim().startsWith('#');
    let bad = false;
    try {
      parseLine(l, at + 1);
    } catch {
      bad = !/^\s*end\s*$/.test(l);
    }
    return h(
      Text,
      { key: at, backgroundColor: on ? C.sel : undefined, wrap: 'truncate' },
      h(Text, { color: on ? C.accent : C.dim }, (on ? '›' : ' ') + String(at + 1).padStart(numW) + '  '),
      h(Text, { color: bad ? C.error : note ? C.dim : on ? C.glow : C.text, italic: note }, l || ' '),
    );
  });

  const steps = h(
    Box,
    { flexDirection: 'column', borderStyle: 'round', borderColor: C.ember, width: w - logW, height: listH + 2, paddingX: 1 },
    ...stepRows,
  );
  const logRows = log.slice(-listH).map((e, i) =>
    h(Text, { key: i, wrap: 'truncate', color: e.k === 'error' ? C.error : e.k === 'done' ? C.accent : e.k === 'step' ? C.text : C.dim }, e.t),
  );
  const logBox = h(
    Box,
    { flexDirection: 'column', borderStyle: 'round', borderColor: C.dim, width: logW, height: listH + 2, paddingX: 1 },
    ...logRows,
  );

  const helpBox = h(
    Box,
    { flexDirection: 'column', borderStyle: 'double', borderColor: C.accent, paddingX: 2, width: w, height: listH + 2 },
    h(Text, { color: C.accent, bold: true }, 'Steps you can write (one per line)'),
    ...HELP.slice(0, listH - 2).map(([a, b], i) =>
      h(Text, { key: i, wrap: 'truncate' }, h(Text, { color: C.glow }, a.padEnd(26)), h(Text, { color: C.status }, b)),
    ),
    h(Text, { color: C.dim }, 'Any key closes this.'),
  );

  const status = h(
    Box,
    { width: w, justifyContent: 'space-between' },
    h(Box, { flexShrink: 1, flexGrow: 1, overflow: 'hidden' },
      h(Text, { color: msg.startsWith('Line') || /cannot|No |not /.test(msg) ? C.error : C.status, wrap: 'truncate' }, ' ' + (msg || 'Ready.'))),
    h(Box, { flexShrink: 0, marginLeft: 2 }, h(Text, { color: C.dim, wrap: 'truncate' }, `clipboard “${short(clip, 24)}” `)),
  );

  const bottom = input
    ? h(
        Box,
        { flexDirection: 'column', width: w },
        h(Text, { color: C.accent }, ' ' + input.label),
        h(
          Text,
          null,
          h(Text, { color: C.ember }, ' › '),
          h(Text, { color: C.glow }, input.text.slice(0, input.pos)),
          h(Text, { backgroundColor: C.accent, color: '#161616' }, input.text[input.pos] ?? ' '),
          h(Text, { color: C.glow }, input.text.slice(input.pos + 1)),
        ),
      )
    : h(
        Box,
        { flexDirection: 'column', width: w },
        h(
          Text,
          { wrap: 'truncate' },
          ' ',
          ...(busy ? [['Esc', 'stop']] : KEYS).flatMap(([a, b], i) => [
            h(Text, { key: 'k' + i, color: C.accent, bold: true }, a),
            h(Text, { key: 'd' + i, color: C.dim }, ' ' + b + '   '),
          ]),
        ),
        h(Text, null, ' '),
      );

  return h(
    Box,
    { flexDirection: 'column', width: w, height: hgt },
    title,
    help ? helpBox : h(Box, null, steps, logBox),
    status,
    bottom,
  );
}

export async function startTui(file) {
  if (!process.stdin.isTTY) throw new Error('The terminal screen needs a real terminal. Use “hand run” for pipes.');
  const runner = new Runner();
  process.stdout.write('\x1b[?1049h\x1b[H');
  const app = render(h(App, { file, runner }), { exitOnCtrlC: false });
  await app.waitUntilExit();
  process.stdout.write('\x1b[?1049l');
  await runner.close();
}
