// The clipboard. On Wayland it is the system clipboard (wl-copy / wl-paste).
// HAND_CLIPBOARD=memory keeps it inside hand, so tests never touch yours.
import { spawn, execFile } from 'node:child_process';

let memory = '';

export function clipboardKind() {
  const want = process.env.HAND_CLIPBOARD;
  if (want === 'memory') return 'memory';
  if (process.env.WAYLAND_DISPLAY) return 'wayland';
  return 'memory';
}

export async function readClip() {
  if (clipboardKind() === 'memory') return memory;
  return new Promise((resolve) => {
    execFile('wl-paste', ['--no-newline'], { timeout: 3000 }, (err, out) => resolve(err ? '' : out));
  });
}

export async function writeClip(text) {
  memory = text;
  if (clipboardKind() === 'memory') return;
  await new Promise((resolve, reject) => {
    const p = spawn('wl-copy', [], { stdio: ['pipe', 'ignore', 'ignore'] });
    p.on('error', reject);
    p.on('close', resolve);
    p.stdin.end(text);
  });
}
