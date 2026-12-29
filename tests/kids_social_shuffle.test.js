const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const page = fs.readFileSync(path.join(__dirname, '..', 'kids-public', 'learn.html'), 'utf8');

test('Social questions are shuffled before they are shown', () => {
  assert.ok(page.includes("if(subject==='social')return shuf(base.social).map(mix)"));
});
