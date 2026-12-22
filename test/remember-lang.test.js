// remember-lang.js: which click chooses a language, and the listener that saves it in the browser,
// once per document however many bundles import it (and none outside a browser, as here).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chosenLanguage } from '../src/remember-lang.js';

function link(attrs, inLanguageLinks = true) {
  const element = {
    getAttribute: (name) => attrs[name] ?? null,
    closest: (selector) => {
      assert.equal(selector, ':is(.kit-langs, .kit-langmenu) a[data-lang]');
      return inLanguageLinks && 'data-lang' in attrs ? element : null;
    },
  };
  return element;
}
const es = link({ 'data-lang': 'es' });

test('only a plain click on a language link chooses its language', () => {
  assert.equal(chosenLanguage({ target: es, button: 0 }), 'es');
  for (const [why, event] of [
    ...['metaKey', 'ctrlKey', 'altKey', 'shiftKey'].map((key) => [key, { target: es, [key]: true }]),
    ['middle button', { target: es, button: 1 }],
    ['another link', { target: link({ href: '/a/' }) }],
    ['outside the language links', { target: link({ 'data-lang': 'es' }, false) }],
    ['not an element', { target: { nodeType: 3 } }],
    ['no target', { target: null }],
  ]) assert.equal(chosenLanguage({ button: 0, ...event }), undefined, why);
});

test('in a browser: one listener from two copies; it saves the choice of a plain click, and a blocked storage breaks nothing', async (t) => {
  const listeners = [];
  globalThis.document = { addEventListener: (type, fn) => listeners.push([type, fn]) };
  try {
    await import('../src/remember-lang.js?copy=1');
    await import('../src/remember-lang.js?copy=2');
  } finally {
    delete globalThis.document;
  }
  assert.deepEqual(listeners.map(([type]) => type), ['click']);
  const click = (target, keys = {}) => listeners[0][1]({ target, button: 0, ...keys });
  const saved = {};
  t.after(() => delete globalThis.localStorage);
  globalThis.localStorage = { setItem: (key, value) => { saved[key] = value; } };
  click(link({ href: '/a/' }));
  click(link({ 'data-lang': 'ja' }), { metaKey: true });
  assert.deepEqual(saved, {});
  click(link({ 'data-lang': 'ja' }));
  assert.deepEqual(saved, { lang: 'ja' });
  globalThis.localStorage = { setItem() { throw new Error('blocked'); } };
  assert.doesNotThrow(() => click(es));
});
