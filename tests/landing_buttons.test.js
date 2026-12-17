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

test('Child entry page uses the same light embossed look and the name MiNi N., keeping its code form', () => {
  const k = readFileSync('kids-public/index.html', 'utf8');
  assert.ok(k.includes('MiNi N.') && k.includes('#f3f4f6') && k.includes('inset 6px 6px 12px'));
  for (const id of ['id="code"', 'id="go"', 'id="enter"', 'id="welcome"', '/api/kids/enter']) assert.ok(k.includes(id), id);
  assert.ok(!/成人|孩童/.test(k));
});

test('Back paths exist: brand at top right goes home on login/step-up/child pages', () => {
  const p = readFileSync('.github/workflows/apply_neluun_v95.py', 'utf8');
  assert.equal((p.match(/class="v95-brand v95-back" data-action="hideLogin"/g) || []).length, 2);
  assert.equal((p.match(/class="v95-secondary" data-action="hideLogin">返回</g) || []).length, 2);
  const k = readFileSync('kids-public/index.html', 'utf8');
  assert.ok(k.includes('<a href="https://neluun.app" aria-label="回到 NELUUN 首頁">NELUUN</a>'));
  assert.ok(k.includes('← 返回 NELUUN 首頁'));
});

test('Every screen carries the light embossed theme (no dark-gold background left)', () => {
  const app = readFileSync('public/index.html', 'utf8');
  assert.ok(app.includes('NELUUN emboss theme') && app.includes('.adult-app,.child-app{background:var(--n-bg)'));
  assert.ok(app.includes("MiNi N. <small>孩子的學習空間</small>") && app.includes('NELUUN <small>AI 智能工作空間</small>'));
  assert.ok(!app.includes('NELUUN <small>個人助理</small>'));
  for (const f of ['public/family.html', 'kids-public/learn.html', 'kids-public/studio.html']) assert.ok(readFileSync(f, 'utf8').includes('emboss theme'), f);
  const css = readFileSync('site-public/site.css', 'utf8');
  assert.ok(css.includes('--bg:#f3f4f6') && !css.includes('#100e0c'));
});

test('Public home cards are named NELUUN and MiNi N. and keep the grown-up note', () => {
  const h = readFileSync('site-public/index.html', 'utf8');
  assert.ok(h.includes('<b style="font-size:18px">NELUUN</b>') && h.includes('<b style="font-size:18px">MiNi N.</b>'));
  const cards = h.slice(h.indexOf('<div class="cards">'), h.indexOf('</div>', h.indexOf('<div class="cards">')));
  assert.ok(!cards.includes('Personal Assistant') && !cards.includes('Learning Assistant'));
  assert.ok(h.includes('供大人使用') && h.includes('class="av"'));
});
