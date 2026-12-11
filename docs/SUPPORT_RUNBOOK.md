# Support runbook: guardian lost the authenticator and backup codes

Request arrives at support@neluun.app, subject "無法使用驗證器". Handle only from the account's registered mailbox.

## Checks before acting
- The mail is sent from the exact email stored in `users.email`. Reply to that address only.
- Never ask for, and never accept, backup codes, OTP codes, passwords, a child's name, school or photo.
- Mailbox control is not proof of legal guardianship (same limit as the email step-up). Resetting the authenticator falls back to the email step-up and nothing more.

## Steps (Cloudflare dashboard, D1, adult database, Console)
Replace the address once per statement.

```sql
INSERT INTO guardian_audit(user_id,action,created_at)
  SELECT id,'totp_remove',strftime('%s','now') FROM users WHERE email='guardian@example.org';
DELETE FROM parent_totp_recovery WHERE user_id=(SELECT id FROM users WHERE email='guardian@example.org');
DELETE FROM parent_totp WHERE user_id=(SELECT id FROM users WHERE email='guardian@example.org');
```

Then confirm with `SELECT COUNT(*) FROM parent_totp WHERE user_id=(SELECT id FROM users WHERE email='guardian@example.org');` (expect 0), reply to the guardian that they can sign in with the email code and set up a new authenticator, and delete the request mail according to the retention policy.

## Effects
- Old backup codes stop working immediately.
- Children, creations, guardian declaration and sessions are untouched.
- The action appears as 移除驗證器 in the guardian's audit list.
