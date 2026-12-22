// markdown.js, on made-up nodes: line breaks kept, links opened in a new tab, raw HTML and images
// out of place refused, and figures written as the site describes them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { figures, lineBreaks, newTabLinks, noRawHtml } from '../src/markdown.js';

const text = (value) => ({ type: 'text', value });
const br = { type: 'break' };
const FILE = '/site/src/content/posts/en/001.md';
function context(parents = new Map(), set = []) {
  return { fileURL: new URL(`file://${FILE}`), parent: (node) => parents.get(node), setField: (...args) => set.push(args) };
}

test('lineBreaks: a line break in a text becomes a break, the spaces and tabs beside it gone', () => {
  for (const [value, nodes] of [
    ['one line', undefined],
    ['one\rtwo', undefined],
    ['one a\ntwo\tb\nthree', [text('one a'), br, text('two\tb'), br, text('three')]],
    ['one \t\n\t two', [text('one'), br, text('two')]],
    ['one\t \r\n \ttwo', [text('one'), br, text('two')]],
    ['one\n\u3000two', [text('one'), br, text('\u3000two')]],
    ['one\u3000\ntwo', [text('one\u3000'), br, text('two')]],
    ['\none', [br, text('one')]],
    ['one\n', [text('one'), br]],
    ['\n', [br]],
    ['one\rtwo\nthree', [text('one\rtwo'), br, text('three')]],
  ]) {
    const node = text(value);
    const calls = [];
    lineBreaks.text(node, { replaceNode: (...args) => calls.push(args) });
    assert.deepEqual(calls, nodes ? [[node, nodes]] : [], JSON.stringify(value));
    if (nodes) assert.equal(calls[0][0], node, 'the node itself is replaced');
  }
});

function newTab(node) {
  const calls = [];
  newTabLinks.link(node, context(new Map(), calls));
  if (!calls.length) return undefined;
  assert.deepEqual(calls.map(([changed, key]) => [changed, key]), [[node, 'data']]);
  return calls[0][2];
}

test('newTabLinks: a link opens in a new tab, unless it goes to a place on the same page; noopener joins its rel', () => {
  for (const url of ['/022/', 'https://example.com/page', '/022/#part']) {
    assert.deepEqual(newTab({ type: 'link', url }), { hProperties: { target: '_blank', rel: 'noopener' } }, url);
  }
  for (const url of ['#notes', '#']) assert.equal(newTab({ type: 'link', url }), undefined, url);
  assert.deepEqual(newTab({ type: 'link', url: '/022/', data: { hName: 'a', hProperties: { class: 'x', rel: 'next' } } }),
    { hName: 'a', hProperties: { class: 'x', target: '_blank', rel: 'next noopener' } });
  assert.deepEqual(newTab({ type: 'link', url: '/022/', data: { hProperties: { rel: ['me', 'noopener'] } } }),
    { hProperties: { target: '_blank', rel: 'me noopener' } });
});

function imageIn(...path) {
  const image = { type: 'image', url: '/images/001/flow.svg', alt: 'A flow', title: null };
  const parents = new Map();
  let child = image;
  for (const parent of path.reverse()) {
    (parent.children ??= []).push(child);
    parents.set(child, parent);
    child = parent;
  }
  const set = [];
  return { image, set, ctx: context(parents, set) };
}
const root = () => ({ type: 'root' });
const paragraph = (children) => ({ type: 'paragraph', ...(children && { children }) });
const MADE = { class: 'post-figure', src: '/images/001/flow.ja.svg', width: 720, height: 300 };

test('figures: an image alone in a top-level paragraph is the figure the site describes', () => {
  const top = paragraph();
  const { image, set, ctx } = imageIn(root(), top);
  const asked = [];
  figures((found) => { asked.push(found); return MADE; }).image(image, ctx);
  assert.deepEqual(set, [
    [top, 'data', { hName: 'figure', hProperties: { class: 'post-figure' } }],
    [image, 'url', '/images/001/flow.ja.svg'],
    [image, 'data', { hProperties: { width: 720, height: 300, loading: 'lazy', decoding: 'async' } }],
  ]);
  const titled = imageIn(root(), paragraph());
  Object.assign(titled.image, { alt: '', title: 'Flow' });
  figures((found) => { asked.push(found); return MADE; }).image(titled.image, titled.ctx);
  assert.deepEqual(asked, [
    { src: '/images/001/flow.svg', alt: 'A flow', title: null, file: FILE },
    { src: '/images/001/flow.svg', alt: '', title: 'Flow', file: FILE },
  ]);
});

test("figures: any other image, or the site's refusal, stops the build with nothing written", () => {
  for (const [where, path] of [
    ['beside other nodes', [root(), paragraph([text('Before.')])]],
    ['in a link', [root(), paragraph(), { type: 'link' }]],
    ['in a heading', [root(), { type: 'heading' }]],
    ["in a list item's paragraph", [root(), { type: 'list' }, { type: 'listItem' }, paragraph()]],
    ["in a quote's paragraph", [root(), { type: 'blockquote' }, paragraph()]],
    ['in a paragraph of a node not known here', [root(), { type: 'containerDirective' }, paragraph()]],
  ]) {
    const { image, set, ctx } = imageIn(...path);
    assert.throws(() => figures(() => assert.fail('the site is asked')).image(image, ctx), {
      message: `${FILE}: an image stands on a line of its own, with a blank line before and after: /images/001/flow.svg`,
    }, where);
    assert.deepEqual(set, [], where);
  }
  const { image, set, ctx } = imageIn(root(), paragraph());
  assert.throws(() => figures(() => { throw new Error('no alt text'); }).image(image, ctx), { message: 'no alt text' });
  assert.deepEqual(set, []);
});

test('noRawHtml: raw HTML stops the build, naming the file and the start of the tag', () => {
  for (const [value, start] of [
    ['<div class="x">\nText\n</div>', '<div class="x">'],
    ['<!-- a note -->', '<!-- a note -->'],
    ['  <img src="/a.svg"\n  alt="x">', '<img src="/a.svg"'],
    [`<p title="${'x'.repeat(100)}">`, `<p title="${'x'.repeat(70)}`],
  ]) {
    assert.throws(() => noRawHtml.html({ type: 'html', value }, context()), { message: `${FILE}: raw HTML in a text: write it in Markdown (found ${start})` });
  }
});

test('a link or an image written by reference stops the build, naming the file and the reference', () => {
  const ctx = context();
  assert.throws(() => newTabLinks.linkReference({ type: 'linkReference', identifier: 'notes', label: 'Notes', children: [text('the notes')] }, ctx),
    { message: `${FILE}: a link is written with its address, [text](/address), not by reference: [the notes][Notes]` });
  assert.throws(() => figures(() => MADE).imageReference({ type: 'imageReference', alt: 'A flow', label: 'Flow', identifier: 'flow' }, ctx),
    { message: `${FILE}: an image is written with its address, ![alt](/address), not by reference: ![A flow][Flow]` });
});

test('a text with no file stops the build, so that a refusal can name it; one with a file goes on', () => {
  const { image, ctx } = imageIn(root(), paragraph());
  const noFile = { ...ctx, fileURL: null };
  for (const run of [
    () => figures(() => MADE).before(root(), noFile),
    () => figures(() => MADE).image(image, noFile),
    () => noRawHtml.before(root(), noFile),
    () => noRawHtml.html({ type: 'html', value: '<b>' }, noFile),
  ]) assert.throws(run, /^Error: a Markdown text with no file/);
  for (const rule of [figures(() => MADE), noRawHtml]) assert.doesNotThrow(() => rule.before(root(), ctx));
});
