// Lost-authenticator recovery: public instructions, setup hint, and a runbook whose SQL really works.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

const support = readFileSync('site-public/support.html', 'utf8');
const family = readFileSync('public/family.html', 'utf8');
const runbook = readFileSync('docs/SUPPORT_RUNBOOK.md', 'utf8');

test('Support page explains what to do when phone and backup codes are both lost', () => {
  assert.ok(support.includes('手機遺失，或驗證器與備用碼都不能用'));
  assert.ok(support.includes('無法使用驗證器'));
  assert.ok(support.includes('不要寄來備用碼或驗證碼'));
  assert.ok(support.includes('mailto:support@neluun.app'));
});

test('Authenticator setup tells the parent to install an app and save the backup codes first', () => {
  assert.ok(family.includes('id="totpPre"'));
  assert.ok(/請先在手機安裝驗證器 App/.test(family) && /備用碼[^。]*只顯示一次/.test(family));
  assert.ok(family.includes("show('totpPre',!enrolled)") && family.includes("show('totpPre',false)"));
});

test('Runbook SQL removes the authenticator and codes, audits it, and leaves everything else', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys=ON');
  for (const f of readdirSync('migrations').sort()) db.exec(readFileSync('migrations/' + f, 'utf8'));
  const t = 1000;
  for (const [id, email] of [['u1', 'guardian@example.org'], ['u2', 'other@example.org']]) {
    db.prepare('INSERT INTO users(id,email,created_at) VALUES(?,?,?)').run(id, email, t);
    db.prepare('INSERT INTO parent_totp(user_id,secret_enc,confirmed_at,created_at) VALUES(?,?,?,?)').run(id, 's', t, t);
    db.prepare('INSERT INTO parent_totp_recovery(code_hash,user_id,created_at) VALUES(?,?,?)').run('h-' + id, id, t);
    db.prepare('INSERT INTO children(id,guardian_user_id,nickname,avatar,created_at) VALUES(?,?,?,?,?)').run('c-' + id, id, 'Kid', 'cat', t);
  }
  const sql = runbook.match(/```sql\n([\s\S]*?)```/)[1];
  db.exec(sql);
  const n = (q, ...a) => db.prepare(q).get(...a).n;
  assert.equal(n("SELECT COUNT(*) n FROM parent_totp WHERE user_id='u1'"), 0);
  assert.equal(n("SELECT COUNT(*) n FROM parent_totp_recovery WHERE user_id='u1'"), 0);
  assert.equal(n("SELECT COUNT(*) n FROM parent_totp WHERE user_id='u2'"), 1);
  assert.equal(n("SELECT COUNT(*) n FROM parent_totp_recovery WHERE user_id='u2'"), 1);
  assert.equal(n("SELECT COUNT(*) n FROM children WHERE guardian_user_id='u1'"), 1);
  const a = db.prepare("SELECT user_id,action,child_id FROM guardian_audit").all();
  assert.deepEqual(a.map(x => ({ ...x })), [{ user_id: 'u1', action: 'totp_remove', child_id: null }]);
});

test('Runbook carries the three reply templates and the lookup step, and never asks for secrets', () => {
  for (const t of ['確認重設驗證器', '已為您重設', '找不到這個信箱的帳號', 'SELECT email FROM users']) assert.ok(runbook.includes(t), t);
  assert.ok(runbook.includes('不要寄來備用碼或驗證碼'));
  assert.ok(!/請提供.{0,6}(備用碼|驗證碼|密碼)/.test(runbook));
});

test('Support page and runbook state the same usual reply time', () => {
  const page = readFileSync('site-public/support.html', 'utf8');
  assert.equal((page.match(/兩個工作天內回覆/g) || []).length, 2);
  assert.ok(!/保證|一定會在/.test(page));
  assert.ok(readFileSync('docs/SUPPORT_RUNBOOK.md', 'utf8').includes('兩個工作天內回覆'));
});
