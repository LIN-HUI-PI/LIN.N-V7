// The sign-in landing: NELUUN and the email pill both open the sign-in form; MiNi N. goes to the child site.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const patch = readFileSync('.github/workflows/apply_neluun_v95.py', 'utf8');
const start = patch.indexOf('function v95Landing()');
const landing = patch.slice(start, patch.indexOf('\n', start));

test('NELUUN pill is a button that opens the sign-in form', () => {
  assert.match(landing, /<button type="button" class="v95-pill p1" data-action="showLogin"[^>]*>NELUUN<\/button>/);
});
test('Email pill also opens the sign-in form', () => {
  assert.match(landing, /class="v95-pill p3" data-action="showLogin">登入您的信箱<\/button>/);
});
test('MiNi N. links to the child site and the cover text has no 成人', () => {
  assert.match(landing, /<a class="v95-pill p2" href="https:\/\/kids\.neluun\.app">MiNi N\.<\/a>/);
  assert.ok(!landing.includes('成人'));
});
