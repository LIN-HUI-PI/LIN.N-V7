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
test('Landing has exactly two buttons (no separate email button); NELUUN opens sign-in; About links sit under the captions', () => {
  assert.equal((landing.match(/class="v95-pill/g) || []).length, 2);
  assert.ok(!landing.includes('登入您的信箱'));
  assert.ok(landing.includes('href="https://neluun.app/about.html">關於 NELUUN') && landing.includes('href="https://neluun.app/about-minin.html">關於 MiNi N.'));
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

test('Public home buttons are named NELUUN and MiNi N. and keep the grown-up note', () => {
  const h = readFileSync('site-public/index.html', 'utf8');
  assert.ok(h.includes('<span class="t">NELUUN</span>') && h.includes('<span class="t">MiNi N.</span>'));
  const body = h.slice(h.indexOf('<main>')); assert.ok(!body.includes('Personal Assistant') && !body.includes('Learning Assistant'));
  assert.ok(readFileSync('site-public/about.html','utf8').includes('供大人使用') && h.includes('AI 智能工作空間') && h.includes('孩子的學習空間'));
});

test('Landing buttons are translucent rounded squares, not pills or circles', () => {
  const css = patch.split('\n').filter(l => l.startsWith('.v95-pill')).join('\n');
  assert.match(css, /border-radius:34px/);
  assert.ok(!/border-radius:[^;]*(96px|104px|84px|50%)/.test(css));
  assert.ok(css.includes('rgba(255,255,255,.92)'));
});

test('Browser bar colour is the light grey-white on app pages and in the manifest (no dark bar)', () => {
  for (const f of ['public/index.html', 'public/family.html']) assert.ok(readFileSync(f, 'utf8').includes('<meta name="theme-color" content="#f3f4f6">'), f);
  const m = JSON.parse(readFileSync('public/manifest.webmanifest', 'utf8'));
  assert.equal(m.theme_color, '#f3f4f6'); assert.equal(m.background_color, '#f3f4f6');
});

test('Child pages call the creator 我的小助理 (not 小 AI) while no real AI is on', () => {
  for (const f of ['kids-public/learn.html', 'kids-public/studio.html']) {
    const t = readFileSync(f, 'utf8');
    assert.ok(!t.includes('小 AI'), f);
    assert.ok(t.includes('小助理'), f);
  }
});

test('Parent unlock offers a visible authenticator button next to the email button', () => {
  const f = readFileSync('public/family.html', 'utf8');
  assert.match(f, /id="sendCode"[^>]*>寄送 6 位數驗證碼到我的信箱<\/button>\s*<button id="useTotp"[^>]*>改用驗證器 App/);
  assert.match(f, /\$\('useTotp'\)\.onclick=function\(\)\{msg\(''\);setVerifyMode\('totp'\)/);
});
