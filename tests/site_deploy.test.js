import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

test('Public site build outputs every page the deploy doc promises', () => {
  execFileSync('node', ['scripts/prepare_v95_worker.mjs', 'site'], { stdio: 'pipe' });
  for (const f of ['index', 'privacy', 'terms', 'support', 'kids-privacy']) assert.ok(existsSync(`v95-site/${f}.html`), f);
  assert.ok(existsSync('v95-site/site.css'));
  const support = readFileSync('v95-site/support.html', 'utf8');
  assert.match(support, /support@neluun\.app/);
  assert.match(support, /無法使用驗證器/);
});

test('Deploy doc matches the build script and the site config', () => {
  const doc = readFileSync('docs/PUBLIC_SITE_DEPLOY.md', 'utf8');
  const script = readFileSync('scripts/prepare_v95_worker.mjs', 'utf8');
  assert.ok(doc.includes('node scripts/prepare_v95_worker.mjs site'));
  assert.ok(doc.includes('npx wrangler deploy -c wrangler.v95.site.generated.jsonc'));
  assert.ok(doc.includes('neluun-v9-5-safety'));
  assert.match(script, /BRANCH=PROD\?'production':'neluun-v9-5-safety'/);
  const config = JSON.parse(readFileSync('wrangler.v95.site.generated.jsonc', 'utf8'));
  assert.equal(config.name, 'neluun-site');
  assert.equal(config.assets.directory, './v95-site');
});

test('Site build refuses a wrong Git branch in Workers Builds', () => {
  assert.throws(() => execFileSync('node', ['scripts/prepare_v95_worker.mjs', 'site'],
    { stdio: 'pipe', env: { ...process.env, WORKERS_CI: '1', WORKERS_CI_BRANCH: 'main' } }));
});
