// Scripts are plain text files ending in .hand, kept in ~/.local/share/hand.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function scriptsDir() {
  const base = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
  const dir = process.env.HAND_HOME || path.join(base, 'hand');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export const STARTER = `# A hand script: one step per line. "#" starts a note.
# Press ? (terminal) or the Help button (window) for every step.

browser
open example.com
wait h1
move h1
double
copy
click a
wait 1000
`;

export function resolveScript(name) {
  if (!name) return path.join(scriptsDir(), 'first.hand');
  if (name.includes('/') || name.endsWith('.hand')) return path.resolve(name.endsWith('.hand') ? name : name + '.hand');
  return path.join(scriptsDir(), name + '.hand');
}

export function loadScript(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') return STARTER;
    throw e;
  }
}

export function saveScript(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, text.endsWith('\n') ? text : text + '\n');
  fs.renameSync(tmp, file);
}

export function listScripts() {
  return fs
    .readdirSync(scriptsDir())
    .filter((f) => f.endsWith('.hand'))
    .sort()
    .map((f) => path.join(scriptsDir(), f));
}
