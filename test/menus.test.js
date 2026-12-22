// menus.js: which open menus a press, a click or Escape closes, and the listeners that close them,
// once per document however many bundles import it (and none outside a browser, as here).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { INTERACTIVE, toCloseOnClick, toCloseOnEscape, toCloseOnPress } from '../src/menus.js';

class El {
  constructor(tag, attrs = {}, ...children) {
    Object.assign(this, { tag, attrs, children, parent: null, open: false });
    for (const child of children) child.parent = this;
  }
  contains(node) { for (let n = node; n; n = n.parent) if (n === this) return true; return false; }
  *descendants() { for (const child of this.children) { yield child; yield* child.descendants(); } }
  // Only the selectors the module uses: a tag or tag[attribute], or a list of them.
  matches(selector) {
    return selector.split(',').some((one) => {
      const [, tag, attr] = one.trim().match(/^([a-z]+)(?:\[([a-z-]+)\])?$/);
      return this.tag === tag && (!attr || attr in this.attrs);
    });
  }
  closest(selector) { for (let n = this; n; n = n.parent) if (n.matches(selector)) return n; return null; }
  querySelector(selector) { return [...this.descendants()].find((d) => d.matches(selector)) ?? null; }
}

function page() {
  const el = (tag, attrs, ...children) => new El(tag, attrs, ...children);
  const body = el('body', {},
    el('details', { id: 'langMenu', 'data-kit-menu': '' }, el('summary'), el('nav', {}, el('a', { id: 'langLink', href: '/es/' }))),
    el('details', { id: 'picker', 'data-kit-menu': '' }, el('summary', { id: 'pickerSummary' }),
      el('nav', { id: 'pickerNav' }, el('a', { id: 'laneLink', href: '/a/' }),
        el('details', { id: 'notes', 'data-kit-menu': '' }, el('summary', { id: 'notesSummary' }), el('a', { id: 'noteLink', href: '/note/' })))),
    el('details', { id: 'plain' }, el('summary')),
    el('p', { id: 'text' }),
    el('a', { id: 'linkBelow', href: '/below/' }, el('span', { id: 'wordInLink' })),
    el('button', { id: 'button' }),
    el('a', { id: 'anchorWithoutHref' }),
  );
  return { body, ...Object.fromEntries([...body.descendants()].filter((d) => d.attrs.id).map((d) => [d.attrs.id, d])) };
}
const p = page();
const els = (ids) => ids.split(' ').filter(Boolean).map((id) => p[id]);

test('a press closes the open menus that do not hold it, unless it is on something that acts on a click', () => {
  assert.equal(INTERACTIVE, 'a[href], button, summary, input, select, textarea, label');
  for (const [open, target, closed] of [
    ['langMenu', 'text', 'langMenu'],
    ['langMenu', 'anchorWithoutHref', 'langMenu'],
    ['langMenu', null, 'langMenu'],
    ['langMenu', 'langLink', ''],
    ['picker notes', 'pickerNav', 'notes'],
    ['picker notes', 'text', 'picker notes'],
    ['picker langMenu', 'wordInLink', ''],
    ['picker langMenu', 'button', ''],
    ['picker langMenu', 'pickerSummary', ''],
  ]) assert.deepEqual(toCloseOnPress(els(open), p[target] ?? null), els(closed), `${open}, a press on ${target}`);
});

test('a click closes the open menus that do not hold it, and those that hold the link it chooses', () => {
  for (const [open, target, closed] of [
    ['picker', 'linkBelow', 'picker'],
    ['picker notes', 'noteLink', 'picker notes'],
    ['picker notes', 'laneLink', 'picker notes'],
    ['picker notes', 'notesSummary', ''],
    ['picker notes', 'pickerNav', 'notes'],
  ]) assert.deepEqual(toCloseOnClick(els(open), p[target]), els(closed), `${open}, a click on ${target}`);
});

test('Escape closes the innermost open menus, whatever their order', () => {
  for (const [open, closed] of [['picker notes', 'notes'], ['notes picker', 'notes'], ['langMenu picker notes', 'langMenu notes']]) {
    assert.deepEqual(toCloseOnEscape(els(open)), els(closed), open);
  }
});

test('in a browser: one set of listeners from two copies, closing the menus on a press, a click and Escape', async () => {
  const w = page();
  const listeners = {};
  const doc = {
    activeElement: w.body,
    addEventListener: (type, fn) => (listeners[type] ??= []).push(fn),
    querySelectorAll: (selector) => [...w.body.descendants()].filter((d) => d.matches(selector)),
  };
  for (const d of w.body.descendants()) d.focus = () => { doc.activeElement = d; };
  globalThis.document = doc;
  try {
    await import('../src/menus.js?copy=1');
    await import('../src/menus.js?copy=2');
  } finally {
    delete globalThis.document;
  }
  assert.deepEqual(Object.fromEntries(Object.entries(listeners).map(([type, fns]) => [type, fns.length])), { pointerdown: 1, click: 1, keydown: 1 });
  const menus = [w.langMenu, w.picker, w.notes, w.plain];
  const open = (ids) => { for (const menu of menus) menu.open = ids.split(' ').includes(menu.attrs.id); };
  const stillOpen = (type, event) => {
    listeners[type][0](event);
    return menus.filter((menu) => menu.open).map((menu) => menu.attrs.id).join(' ');
  };

  open('langMenu picker notes plain');
  assert.equal(stillOpen('pointerdown', { target: w.pickerNav }), 'picker plain', 'a press in the picker');
  assert.equal(stillOpen('pointerdown', { target: w.linkBelow }), 'picker plain', 'a press on a link below');
  assert.equal(stillOpen('click', { target: w.linkBelow }), 'plain', 'its click');
  open('picker notes');
  doc.activeElement = w.noteLink;
  assert.equal(stillOpen('keydown', { key: 'Enter' }), 'picker notes', 'another key');
  assert.equal(stillOpen('keydown', { key: 'Escape' }), 'picker', 'Escape');
  assert.equal(doc.activeElement, w.notesSummary, 'the focus was inside: back on the summary');
  assert.equal(stillOpen('keydown', { key: 'Escape' }), '', 'Escape again');
  assert.equal(doc.activeElement, w.pickerSummary);
  open('langMenu');
  doc.activeElement = w.text;
  assert.equal(stillOpen('keydown', { key: 'Escape' }), '');
  assert.equal(doc.activeElement, w.text, 'the focus was elsewhere: it stays');
});
