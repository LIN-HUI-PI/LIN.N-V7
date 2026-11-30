import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

test('Public site builds as static assets only and links the policies and both sites', () => {
  execFileSync('node', ['scripts/prepare_v95_worker.mjs', 'site'], { stdio: 'pipe' });
  const config = JSON.parse(readFileSync('wrangler.v95.site.generated.jsonc', 'utf8'));
  assert.equal(config.name, 'neluun-site');
  assert.equal(config.main, undefined);
  assert.equal(config.d1_databases, undefined);
  for (const f of ['index', 'privacy', 'terms', 'support']) assert.ok(existsSync(`v95-site/${f}.html`));
  const home = readFileSync('v95-site/index.html', 'utf8');
  assert.match(home, /https:\/\/app\.neluun\.app/);
  assert.match(home, /https:\/\/kids\.neluun\.app/);
  for (const link of ['/privacy.html', '/terms.html', '/support.html']) assert.ok(home.includes(link));
  assert.match(readFileSync('v95-site/support.html', 'utf8'), /support@neluun\.app/);
});
