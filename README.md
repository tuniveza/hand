# hand

Automated mouse and keyboard, for your desktop and for Puppeteer.
It has a terminal screen (`hand tui`) and a window (`hand gui`).
The look is Emberistal.

## Start

```
hand                 the window
hand tui [script]    the terminal screen
hand run <script>    play a script, printing each step
hand do "move 400 300; click; type hi"
hand where           where the pointer is
hand steps           every step you can write
```

Scripts are plain text files ending in `.hand`, kept in `~/.local/share/hand`.

## Steps (one per line)

| Step | Does |
|---|---|
| `desktop` / `browser` | the next steps drive the real mouse and keyboard / the Puppeteer browser |
| `open example.com` | browser: go to a page (switches to the browser) |
| `move 400 300` · `move #search` | put the pointer at a spot or on an element |
| `click` · `click right 400 300` · `click button.save` | click |
| `double` | double-click |
| `down` / `up` | press / let go of a button |
| `drag 100 100 to 300 200` | press, move, let go (browser: elements work too) |
| `scroll down 3` | turn the wheel |
| `type Hello` | type text |
| `key ctrl+a` · `key enter` | press keys together |
| `copy` · `cut` · `paste` · `paste some text` | the clipboard |
| `clip some text` | put text on the clipboard |
| `wait 500` · `wait #done` | wait (milliseconds, or for an element) |
| `repeat 3` … `end` | do the lines between 3 times |

`#` starts a note. A mistake names its line.

## Keys

**Terminal screen:** A add · E edit · D delete · Shift+↑↓ move a line · Enter run the line ·
R run all · Esc stop · P pick a spot (3-second countdown, adds `move x y`) ·
C / V copy / paste a line · ? help · Q quit. Changes save at once.

**Window:** Ctrl+Enter run all · Alt+Enter run this line · Esc stop · Alt+P pick a spot ·
Ctrl+S save · Alt+H help. The "Add a step" buttons put a step below the cursor.

## With Puppeteer

```js
import puppeteer from 'puppeteer';
import { Runner, Browser } from 'hand';

const page = await (await puppeteer.launch()).newPage();
const hand = new Runner({ browser: new Browser({ page }), target: 'browser' });
await hand.run(`
open example.com
click h1
key ctrl+a
copy
`);
```

`Browser`, `Desktop` and `Runner` can also be used step by step
(`await new Desktop().click('left')`). In the browser, copy and paste use the
same clipboard as your desktop, so text can go from a page to any app.

## How it works

- **Hyprland:** `hyprctl` moves the pointer. A virtual mouse made through
  `/dev/uinput` (`helper/mouse.py`, needs python-evdev) clicks and scrolls.
  `wtype` types and presses keys; it brings its own keymap, so any keyboard layout works.
- **X11:** `xdotool` does it all.
- **Browser:** Puppeteer (puppeteer-core with the system Chromium; set
  `HAND_CHROMIUM` for another one). `HAND_HEADLESS=1` hides hand's own Chromium.
- **Clipboard:** `wl-copy` / `wl-paste`. `HAND_CLIPBOARD=memory` keeps it inside hand.
- The window is a local page in a Chromium app window. It listens on 127.0.0.1
  only and needs a secret token, so web pages cannot use it.

## Tests

`npm test`. They never touch your screen, mouse or clipboard: the desktop part
runs on a hidden Xvfb screen, and the Hyprland mouse runs dry.
