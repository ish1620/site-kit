// pager.js: the page numbers a pager shows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pagerItems } from '../src/pager.js';

const row = (count, current) => pagerItems(count, current).map((item) => (item === 'gap' ? '…' : item)).join(' ');

test('the first and last pages, the current one with a neighbour on each side, gaps between', () => {
  for (const [count, current, expected] of [
    [150, 1, '1 2 3 … 150'], [150, 3, '1 2 3 4 … 150'], [150, 4, '1 2 3 4 5 … 150'], [150, 5, '1 … 4 5 6 … 150'],
    [150, 148, '1 … 147 148 149 150'], [150, 150, '1 … 148 149 150'], [5, 3, '1 2 3 4 5'], [2, 1, '1 2'], [1, 1, '1'],
  ]) assert.equal(row(count, current), expected, `${count} pages, page ${current}`);
});

test('for every count and page: at most seven items, rising from 1 to the last, a gap hiding two pages or more', () => {
  for (const count of [...Array.from({ length: 30 }, (_, i) => i + 1), 150, 1500]) {
    for (let current = 1; current <= count; current++) {
      const items = pagerItems(count, current);
      const where = `${count} pages, page ${current}: ${row(count, current)}`;
      assert.ok(items.length <= 7 && items[0] === 1 && items.at(-1) === count && items.includes(current), where);
      const numbers = items.filter((item) => item !== 'gap');
      assert.ok(numbers.every((n, i) => i === 0 || n > numbers[i - 1]), where);
      items.forEach((item, i) => {
        if (item === 'gap') assert.ok(items[i + 1] - items[i - 1] >= 3, where);
      });
    }
  }
});
