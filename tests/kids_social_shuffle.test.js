import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const page = fs.readFileSync('kids-public/learn.html', 'utf8');

test('Social questions are shuffled before they are shown', () => {
  assert.ok(page.includes("if(subject==='social')return shuf(base.social).map(mix)"));
});
