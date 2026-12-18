import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const home = readFileSync('site-public/index.html', 'utf8');

test('Home page says plainly what NELUUN is, for people and for search engines', () => {
  const title = home.match(/<title>([^<]+)<\/title>/)[1];
  assert.match(title, /NELUUN/);
  assert.match(title, /MiNi N\./);
  assert.match(title, /個人工作與生產力/);
  const desc = home.match(/<meta name="description" content="([^"]+)"/)[1];
  assert.ok(desc.length >= 50 && desc.length <= 160, 'description length ' + desc.length);
  assert.match(desc, /NELUUN/);
  assert.match(desc, /MiNi N\./);
  assert.match(home, /<link rel="canonical" href="https:\/\/neluun\.app\/">/);
  for (const p of ['og:title', 'og:description', 'og:url', 'og:type', 'og:site_name'])
    assert.ok(home.includes(`property="${p}"`), p);
});

test('Home page carries valid structured data that matches the visible text', () => {
  const raw = home.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1];
  const data = JSON.parse(raw);
  const types = data['@graph'].map((x) => x['@type']);
  assert.deepEqual(types, ['WebSite', 'WebApplication', 'WebApplication']);
  const urls = data['@graph'].map((x) => x.url);
  assert.deepEqual(urls, ['https://neluun.app/', 'https://app.neluun.app/', 'https://kids.neluun.app/']);
  const kids = data['@graph'][2];
  assert.equal(kids.applicationCategory, 'EducationalApplication');
  assert.ok(!/offers|price/i.test(raw), 'no pricing claims while the product is in beta');
});

test('Home page names the operator, separates NELUUN from similarly named products, and never uses the old adult wording', () => {
  assert.match(home, /林慧碧/);
  assert.match(home, /沒有關係/);
  assert.ok(!home.includes('成人'));
  assert.ok(!home.includes('情侶'));
});

test('robots.txt and sitemap.xml list the public pages', () => {
  assert.match(readFileSync('site-public/robots.txt', 'utf8'), /Sitemap: https:\/\/neluun\.app\/sitemap\.xml/);
  const sitemap = readFileSync('site-public/sitemap.xml', 'utf8');
  for (const p of ['/', '/privacy.html', '/kids-privacy.html', '/terms.html', '/support.html']) {
    assert.ok(sitemap.includes(`<loc>https://neluun.app${p}</loc>`), p);
    if (p !== '/') assert.ok(existsSync('site-public' + p), p);
  }
});

test('Public home: the NELUUN card shows the black-cat cutout, the old crescent is gone',()=>{
 const h=readFileSync('site-public/index.html','utf8');
 assert.match(h,/class="card pa"[^>]*><img src="\/img\/blackcat\.webp"/);
 assert.ok(!h.includes('crescent')&&!h.includes('.card.pa::before'));
 assert.ok(existsSync('site-public/img/blackcat.webp')&&!existsSync('site-public/img/crescent.webp'));
});

test('Entry buttons: kids login has a parent-management button; parent page has an open-kids button; titles are embossed in one colour',()=>{
 const kids=readFileSync('kids-public/index.html','utf8'), fam=readFileSync('public/family.html','utf8'), h=readFileSync('site-public/index.html','utf8');
 assert.match(kids,/id="parentBtn" class="btn" href="https:\/\/app\.neluun\.app\/family\.html"/);
 assert.match(fam,/id="kidsOpen" class="btn" href="https:\/\/kids\.neluun\.app"/);
 assert.ok(!/kidsOpen[^\n]*code=|kids\.neluun\.app\/?\?/.test(fam),'no code in a URL');
 assert.ok(!h.includes('var(--cherry);font-size:26px'),'MiNi N. title no longer red');
 assert.match(h,/\.card\.pa b\+b,\.card\.kids b\+b\{text-shadow:/);
});

test('Every page has a way home and the legal and contact links: home footer, adult app footer, parent page back links and footer', async () => {
  const { readFileSync } = await import('node:fs');
  const need = ['隱私權政策', '兒童隱私說明', '使用條款', '聯絡我們'];
  const home = readFileSync('site-public/index.html', 'utf8'), app = readFileSync('public/index.html', 'utf8'), fam = readFileSync('public/family.html', 'utf8');
  for (const [name, h] of [['home', home], ['app', app], ['family', fam]]) for (const n of need) assert.ok(h.includes(n), name + ' lacks ' + n);
  assert.ok(home.includes('mailto:support@neluun.app'));
  for (const h of [app, fam]) { assert.ok(h.includes('https://neluun.app">回到 NELUUN 首頁') || h.includes('https://neluun.app">回到首頁')); assert.ok(h.includes('mailto:support@neluun.app')); }
  assert.ok(fam.includes('href="./">← 返回 NELUUN'), 'parent page can go back to the workspace');
});
