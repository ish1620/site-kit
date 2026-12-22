// random.js, the script on the bare Random page: it jumps to one of the listed addresses, never the
// page the visitor came from. It runs in node:vm on a stand-in page whose jump is recorded.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createContext, runInContext } from 'node:vm';

const SCRIPT = readFileSync(new URL('../src/random.js', import.meta.url), 'utf8');
const ORIGIN = 'https://example.com';

function runRandom({ addresses = [], referrer = '', home = '/', random = () => 0 } = {}) {
  const jumps = [];
  const meta = { content: JSON.stringify(addresses), dataset: { home } };
  const context = createContext({
    URL,
    random,
    document: { referrer, querySelector: (selector) => (selector === 'meta[name="random-addresses"]' ? meta : null) },
    location: { origin: ORIGIN, replace: (address) => jumps.push(address) },
  });
  runInContext('Math.random = random;', context);
  runInContext(SCRIPT, context);
  assert.equal(jumps.length, 1, 'the script jumps once');
  return { jump: jumps[0], randomAddress: context.randomAddress, referrerAddress: context.referrerAddress };
}
const { randomAddress, referrerAddress } = runRandom();

test('referrerAddress: only a same-site page right under home names an address to skip', () => {
  for (const [referrer, home, address] of [
    [`${ORIGIN}/a%C3%B1o/`, '/', 'a%C3%B1o'],
    [`${ORIGIN}/a%C3%B1o/?x=1#y`, '/', 'a%C3%B1o'],
    [`${ORIGIN}/es/a%C3%B1o/`, '/es/', 'a%C3%B1o'],
    [`${ORIGIN}/ja/a%C3%B1o/`, '/es/', ''],
    ['', '/', ''],
    ['https://example.org/a%C3%B1o/', '/', ''],
    ['http://example.com/a%C3%B1o/', '/', ''],
    [`${ORIGIN}/`, '/', ''],
    [`${ORIGIN}/a%C3%B1o`, '/', ''],
    [`${ORIGIN}/a1/page/2/`, '/', ''],
  ]) assert.equal(referrerAddress(referrer, ORIGIN, home), address, `${referrer} under ${home}`);
});

test('randomAddress: equal odds over the other addresses, an address the same however it is encoded or composed', () => {
  const decomposed = 'an\u0303o';
  for (const [addresses, from, random, expected] of [
    [[], '', 0, null],
    [['año'], 'a%C3%B1o', 0, null],
    [['año'], '', 0, 'año'],
    [['año', 'té', 'sí'], 'a%C3%B1o', 0, 'té'],
    [['año', 'té', 'sí'], 'a%C3%B1o', 0.999999, 'sí'],
    [['año', 'té', 'sí'], '', 0.5, 'té'],
    [['año', 'té'], encodeURIComponent(decomposed), 0, 'té'],
    [[decomposed, 'té'], 'a%C3%B1o', 0, 'té'],
    [['año', 'té'], '%broken', 0, 'año'],
  ]) assert.equal(randomAddress(addresses, from, () => random), expected, JSON.stringify([addresses, from, random]));
});

test('the jump: to a listed address under home, never the referring page, or home when none is left', () => {
  for (const [options, jump] of [
    [{ addresses: ['año', 'té'], referrer: `${ORIGIN}/a%C3%B1o/` }, '/t%C3%A9/'],
    [{ addresses: ['año', 'té'], referrer: `${ORIGIN}/a1/`, random: () => 0.999999 }, '/t%C3%A9/'],
    [{ addresses: ['001', '002'], home: '/ja/', referrer: `${ORIGIN}/ja/001/` }, '/ja/002/'],
    [{ addresses: ['001'], home: '/ja/', referrer: `${ORIGIN}/ja/001/` }, '/ja/'],
  ]) assert.equal(runRandom(options).jump, jump, JSON.stringify(options));
});
