import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const doc = readFileSync('docs/PRODUCTION_KIDS_LAUNCH.md', 'utf8');
const script = readFileSync('scripts/prepare_v95_worker.mjs', 'utf8');

test('Production kids doc matches the build script contract', () => {
  assert.ok(doc.includes('node scripts/prepare_v95_worker.mjs prod-kids'));
  assert.ok(doc.includes('npx wrangler deploy --config wrangler.prod.kids.generated.jsonc'));
  assert.ok(doc.includes('NELUUN_PROD_D1_ID'));
  assert.match(script, /OUT_KIDS=PROD\?'wrangler\.prod\.kids\.generated\.jsonc'/);
  assert.match(script, /KIDS\?'neluun-kids'/);
  assert.match(script, /PROD\?'production'/);
  assert.match(script, /PROD\?'neluun-prod'/);
});

test('Production kids doc holds no real identifier or secret', () => {
  assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(doc));
  assert.ok(!/re_[A-Za-z0-9]{16,}/.test(doc));
});

test('Child origin derivation in family.html still matches the doc decision A', () => {
  const family = readFileSync('public/family.html', 'utf8');
  assert.ok(family.includes("h==='app.neluun.app')return 'https://kids.neluun.app'"));
  assert.ok(doc.includes('app.neluun.app') && doc.includes('kids.neluun.app'));
});

test('Doc migration range equals the migrations folder', () => {
  const nums = readdirSync('migrations').filter(f => f.endsWith('.sql')).map(f => f.slice(0, 4)).sort();
  assert.equal(`${nums[0]}-${nums[nums.length - 1]}`, '0001-0009');
  assert.ok(doc.includes('0001-0006') && doc.includes('0007') && doc.includes('0008') && doc.includes('0009'));
  assert.equal(nums.length, 9);
});
