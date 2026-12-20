// hand: automated mouse and keyboard, for the desktop and for Puppeteer.
//
//   import { Runner, Browser, Desktop } from 'hand';
//
//   // On a page you made with Puppeteer:
//   const run = new Runner({ browser: new Browser({ page }), target: 'browser' });
//   await run.run('click #name\ntype Ada\nkey ctrl+a\ncopy\nclick #other\npaste');
//
//   // Or step by step:
//   const b = new Browser({ page });
//   await b.click('left', 1, { css: 'button.save' });
//
//   // The real desktop:
//   const d = new Desktop();
//   await d.move({ x: 400, y: 300 });
//   await d.click();
export { Runner, short } from './runner.js';
export { Browser, findChromium } from './browser.js';
export { Desktop, desktopKind } from './desktop.js';
export { parse, parseLine, parseCombo, check, HELP, ScriptError } from './script.js';
export { readClip, writeClip, clipboardKind } from './clipboard.js';
export { scriptsDir, loadScript, saveScript, listScripts } from './files.js';
