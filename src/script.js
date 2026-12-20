// The step language. One step per line; "#" starts a note.
//
//   desktop | browser          which one the next steps drive
//   open <address>             browser: go to a page
//   move <x> <y> | move <css>  put the pointer there
//   click [left|right|middle] [<x> <y> | <css>]
//   double [<x> <y> | <css>]   double-click
//   down [button] / up [button]
//   drag <x> <y> to <x> <y>    (browser: drag <css> to <css> works too)
//   scroll up|down|left|right [n]
//   type <text>
//   key <keys>                 e.g. ctrl+shift+t, enter, alt+tab
//   copy | cut                 selection → clipboard
//   paste [text]               clipboard (or the text) → where the cursor is
//   clip <text>                put text on the clipboard
//   wait <ms> | wait <css>
//   repeat <n> … end

export const BUTTONS = ['left', 'right', 'middle'];

export const HELP = [
  ['desktop', 'the next steps drive the real mouse and keyboard'],
  ['browser', 'the next steps drive the Puppeteer browser'],
  ['open https://…', 'browser: go to a page'],
  ['move 400 300', 'put the pointer at x 400, y 300'],
  ['move #search', 'browser: put the pointer on an element'],
  ['click', 'left-click where the pointer is'],
  ['click right 400 300', 'right-click at a spot'],
  ['click button.save', 'browser: click an element'],
  ['double 400 300', 'double-click'],
  ['down / up', 'press / let go of a mouse button'],
  ['drag 100 100 to 300 200', 'press, move, let go'],
  ['scroll down 3', 'turn the wheel 3 notches'],
  ['type Hello there', 'type text'],
  ['key ctrl+a', 'press keys together'],
  ['copy', 'copy the selection'],
  ['cut', 'cut the selection'],
  ['paste', 'paste the clipboard'],
  ['paste some text', 'paste this text'],
  ['clip some text', 'put text on the clipboard'],
  ['wait 500', 'wait half a second'],
  ['wait #done', 'browser: wait for an element'],
  ['repeat 3 … end', 'do the lines between 3 times'],
];

// A step is {line, verb, args, raw}. Errors carry the line number.
export class ScriptError extends Error {
  constructor(line, message) {
    super(`Line ${line}: ${message}`);
    this.line = line;
  }
}

const isNum = (s) => /^-?\d+(\.\d+)?$/.test(s);
const num = (s) => Number(s);

function split(rest) {
  return rest.trim() === '' ? [] : rest.trim().split(/\s+/);
}

// where reads "<x> <y>" or "<css>" or nothing.
function where(words, line, verb) {
  if (words.length === 0) return null;
  if (words.length === 2 && isNum(words[0]) && isNum(words[1])) {
    return { x: num(words[0]), y: num(words[1]) };
  }
  if (isNum(words[0])) throw new ScriptError(line, `“${verb}” needs two numbers (x and y).`);
  return { css: words.join(' ') };
}

export function parseLine(raw, line) {
  const text = raw.replace(/^\s+/, '');
  if (text === '' || text.startsWith('#')) return null;
  const m = /^(\S+)\s?(.*)$/.exec(text);
  const verb = m[1].toLowerCase();
  const rest = m[2] ?? '';
  const words = split(rest);
  const step = { line, verb, raw: text };
  switch (verb) {
    case 'desktop':
    case 'browser':
    case 'copy':
    case 'cut':
    case 'end':
      if (words.length) throw new ScriptError(line, `“${verb}” takes nothing after it.`);
      return step;
    case 'open':
      if (!words.length) throw new ScriptError(line, '“open” needs an address.');
      step.url = /^[a-z]+:/i.test(rest.trim()) ? rest.trim() : 'https://' + rest.trim();
      return step;
    case 'move': {
      const at = where(words, line, verb);
      if (!at) throw new ScriptError(line, '“move” needs x and y, or an element.');
      step.at = at;
      return step;
    }
    case 'click':
    case 'double':
    case 'down':
    case 'up': {
      step.button = 'left';
      if (words.length && BUTTONS.includes(words[0].toLowerCase())) step.button = words.shift().toLowerCase();
      step.at = where(words, line, verb);
      if (step.at && (verb === 'down' || verb === 'up')) throw new ScriptError(line, `“${verb}” takes only a button name.`);
      return step;
    }
    case 'drag': {
      const i = words.findIndex((w) => w.toLowerCase() === 'to');
      if (i < 1 || i === words.length - 1) throw new ScriptError(line, '“drag” is written: drag 100 100 to 300 200');
      step.from = where(words.slice(0, i), line, verb);
      step.to = where(words.slice(i + 1), line, verb);
      return step;
    }
    case 'scroll': {
      const dir = (words[0] || '').toLowerCase();
      if (!['up', 'down', 'left', 'right'].includes(dir)) throw new ScriptError(line, '“scroll” needs up, down, left or right.');
      const n = words[1] ?? '1';
      if (!/^\d+$/.test(n) || words.length > 2) throw new ScriptError(line, '“scroll” takes a direction and a count, e.g. scroll down 3');
      step.dir = dir;
      step.n = Number(n);
      return step;
    }
    case 'type':
      if (rest === '') throw new ScriptError(line, '“type” needs some text.');
      step.text = rest;
      return step;
    case 'key':
      if (!words.length) throw new ScriptError(line, '“key” needs keys, e.g. key ctrl+c');
      step.keys = words.map(parseCombo);
      return step;
    case 'paste':
      if (rest !== '') step.text = rest;
      return step;
    case 'clip':
      step.text = rest;
      return step;
    case 'wait':
      if (!words.length) throw new ScriptError(line, '“wait” needs milliseconds or an element.');
      if (isNum(words[0]) && words.length === 1) step.ms = num(words[0]);
      else step.css = rest.trim();
      return step;
    case 'repeat':
      if (words.length !== 1 || !/^\d+$/.test(words[0])) throw new ScriptError(line, '“repeat” needs a count, e.g. repeat 3');
      step.n = Number(words[0]);
      return step;
    default:
      throw new ScriptError(line, `“${m[1]}” is not a step. Steps: ${HELP.map((h) => h[0].split(' ')[0]).filter((v, i, a) => a.indexOf(v) === i).join(', ')}.`);
  }
}

const MODS = { ctrl: 'ctrl', control: 'ctrl', shift: 'shift', alt: 'alt', super: 'super', meta: 'super', win: 'super', cmd: 'super' };

// parseCombo("ctrl+shift+t") → {mods:['ctrl','shift'], key:'t'}
export function parseCombo(s) {
  const parts = s.split('+').filter(Boolean);
  if (s.endsWith('++')) parts.push('+');
  const mods = [];
  let key = null;
  for (const p of parts) {
    const low = p.toLowerCase();
    if (MODS[low] && key === null && p !== parts[parts.length - 1]) mods.push(MODS[low]);
    else key = p.length === 1 ? p : low;
  }
  if (key === null) {
    key = mods.pop();
  }
  return { mods, key };
}

// parse turns a whole script into a tree: repeat blocks hold their steps.
export function parse(text) {
  const root = [];
  const stack = [root];
  const opens = [];
  text.split('\n').forEach((raw, i) => {
    const step = parseLine(raw, i + 1);
    if (!step) return;
    const top = stack[stack.length - 1];
    if (step.verb === 'repeat') {
      step.steps = [];
      top.push(step);
      stack.push(step.steps);
      opens.push(step);
    } else if (step.verb === 'end') {
      if (stack.length === 1) throw new ScriptError(step.line, '“end” has no “repeat” above it.');
      stack.pop();
      opens.pop();
    } else top.push(step);
  });
  if (opens.length) throw new ScriptError(opens[opens.length - 1].line, '“repeat” has no “end” below it.');
  return root;
}

// check returns the first problem in a script, or null.
export function check(text) {
  try {
    parse(text);
    return null;
  } catch (e) {
    if (e instanceof ScriptError) return e;
    throw e;
  }
}
