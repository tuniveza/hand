import test from 'node:test';
import assert from 'node:assert/strict';
import { parse, parseCombo, check } from '../src/script.js';

test('steps parse', () => {
  const s = parse('# note\nmove 10 20\nclick right #save\ndrag 1 2 to 3 4\nscroll down 3\ntype Hi  there\nkey ctrl+shift+t enter\npaste\nrepeat 2\n  click\nend\nopen example.com');
  assert.deepEqual(s[0].at, { x: 10, y: 20 });
  assert.equal(s[1].button, 'right');
  assert.deepEqual(s[1].at, { css: '#save' });
  assert.deepEqual([s[2].from, s[2].to], [{ x: 1, y: 2 }, { x: 3, y: 4 }]);
  assert.equal(s[3].n, 3);
  assert.equal(s[4].text, 'Hi  there');
  assert.deepEqual(s[5].keys, [{ mods: ['ctrl', 'shift'], key: 't' }, { mods: [], key: 'enter' }]);
  assert.equal(s[6].text, undefined);
  assert.equal(s[7].steps.length, 1);
  assert.equal(s[8].url, 'https://example.com');
});

test('combos', () => {
  assert.deepEqual(parseCombo('ctrl++'), { mods: ['ctrl'], key: '+' });
  assert.deepEqual(parseCombo('shift'), { mods: [], key: 'shift' });
  assert.deepEqual(parseCombo('alt+F4'), { mods: ['alt'], key: 'f4' });
});

test('mistakes name the line', () => {
  assert.match(check('move 1 2\nmove 5').message, /^Line 2: /);
  assert.match(check('jump').message, /not a step/);
  assert.match(check('repeat 2\nclick').message, /Line 1: .*no “end”/);
  assert.match(check('end').message, /no “repeat”/);
  assert.equal(check('click\n\n# x'), null);
});
