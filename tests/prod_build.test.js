// The build script keeps production and test strictly apart (Workers, D1, Git branch).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';

const ROOT = new URL('..', import.meta.url).pathname;
const PROD_ID = '11111111-2222-4333-8444-555555555555';
const TEST_ID = '66666666-7777-4888-8999-aaaaaaaaaaaa';
const CLEAN = ['wrangler.prod.adult.generated.jsonc', 'wrangler.prod.kids.generated.jsonc',
  'wrangler.v95.generated.jsonc', 'wrangler.v95.kids.generated.jsonc', 'v95-kids', 'v95-preview'];
function run(target, env = {}) {
  const clean = { PATH: process.env.PATH, HOME: process.env.HOME, ...env };
  const r = spawnSync(process.execPath, ['scripts/prepare_v95_worker.mjs', ...(target ? [target] : [])],
    { cwd: ROOT, env: clean, encoding: 'utf8' });
  return r;
}
const cfg = f => JSON.parse(readFileSync(ROOT + f, 'utf8'));
const cleanup = () => CLEAN.forEach(f => rmSync(ROOT + f, { recursive: true, force: true }));

test('prod-kids builds the production child Worker on the production D1', () => {
  cleanup();
  const r = run('prod-kids', { NELUUN_PROD_D1_ID: PROD_ID, WORKERS_CI: '1', WORKERS_CI_BRANCH: 'production' });
  assert.equal(r.status, 0, r.stderr);
  const c = cfg('wrangler.prod.kids.generated.jsonc');
  assert.equal(c.name, 'neluun-kids');
  assert.equal(c.d1_databases[0].database_name, 'neluun-prod');
  assert.equal(c.d1_databases[0].database_id, PROD_ID);
  assert.equal(c.vars.AI_ENABLED, 'false');
  assert.ok(!existsSync(ROOT + 'wrangler.v95.kids.generated.jsonc'));
  cleanup();
});

test('prod-adult builds the production adult Worker; step-up switch comes from the build variable', () => {
  cleanup();
  const r = run('prod-adult', { NELUUN_PROD_D1_ID: PROD_ID, NELUUN_V95_PARENT_STEP_UP: 'true',
    WORKERS_CI: '1', WORKERS_CI_BRANCH: 'production' });
  assert.equal(r.status, 0, r.stderr);
  const c = cfg('wrangler.prod.adult.generated.jsonc');
  assert.equal(c.name, 'neluun-adult');
  assert.equal(c.d1_databases[0].database_name, 'neluun-prod');
  assert.equal(c.vars.PARENT_STEP_UP_ENABLED, 'true');
  assert.equal(c.vars.AI_ENABLED, 'false');
  assert.equal(c.vars.GLOBAL_AI_DAILY_LIMIT, '0');
  cleanup();
});

test('Production build refuses any branch except production, and a missing or reused D1', () => {
  cleanup();
  const base = { NELUUN_PROD_D1_ID: PROD_ID, WORKERS_CI: '1' };
  assert.notEqual(run('prod-kids', { ...base, WORKERS_CI_BRANCH: 'neluun-v9-5-safety' }).status, 0);
  assert.notEqual(run('prod-adult', { ...base, WORKERS_CI_BRANCH: 'main' }).status, 0);
  assert.notEqual(run('prod-kids', { WORKERS_CI: '1', WORKERS_CI_BRANCH: 'production' }).status, 0);
  assert.notEqual(run('prod-kids', { NELUUN_PROD_D1_ID: 'not-a-uuid', WORKERS_CI: '1', WORKERS_CI_BRANCH: 'production' }).status, 0);
  const same = run('prod-kids', { NELUUN_PROD_D1_ID: PROD_ID, NELUUN_V95_TEST_D1_ID: PROD_ID,
    WORKERS_CI: '1', WORKERS_CI_BRANCH: 'production' });
  assert.notEqual(same.status, 0);
  assert.match(same.stderr, /different D1/);
  assert.notEqual(run('prod-site', base).status, 0);
  assert.ok(!existsSync(ROOT + 'wrangler.prod.kids.generated.jsonc'));
  cleanup();
});

test('Test build is unchanged and refuses the production branch', () => {
  cleanup();
  const ok = run('kids', { NELUUN_V95_TEST_D1_ID: TEST_ID, WORKERS_CI: '1', WORKERS_CI_BRANCH: 'neluun-v9-5-safety' });
  assert.equal(ok.status, 0, ok.stderr);
  const c = cfg('wrangler.v95.kids.generated.jsonc');
  assert.equal(c.name, 'neluun-v95-kids-test');
  assert.equal(c.d1_databases[0].database_name, 'neluun-v95-auth-isolated-test');
  assert.notEqual(run('kids', { NELUUN_V95_TEST_D1_ID: TEST_ID, WORKERS_CI: '1', WORKERS_CI_BRANCH: 'production' }).status, 0);
  assert.notEqual(run('adult', { NELUUN_V95_TEST_D1_ID: TEST_ID, WORKERS_CI: '1', WORKERS_CI_BRANCH: 'production' }).status, 0);
  cleanup();
});
