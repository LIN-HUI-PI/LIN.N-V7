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

## Response time

The support page promises a reply "usually within two working days" (通常兩個工作天內回覆). Keep it a usual target, not a guarantee. If it cannot be met, change the page wording first.

## Reply templates (zh-TW, send only to the registered address)

### 1. Ask the guardian to confirm from the registered mailbox
> 您好，我們收到您「無法使用驗證器」的申請。為了確認這是您本人，請直接回覆這封信，並寫上「確認重設驗證器」。收到後我們會移除您帳號上的驗證器與所有備用碼，之後您可以用信箱驗證碼登入家長管理，再重新設定驗證器。請不要在信中提供孩子的姓名、學校或照片，也不要寄來備用碼或驗證碼。

### 2. After the reset
> 已為您重設。請用信箱驗證碼登入家長管理，到「安全設定：驗證器 App」重新設定，並立刻把新的備用碼抄寫或截圖保存到安全的地方。舊的備用碼已失效。

### 3. Mailbox not found
> 我們找不到這個信箱的帳號，因此無法處理。請確認您當初註冊使用的信箱後，用那個信箱重新來信。

## Lookup before acting
```sql
SELECT email FROM users WHERE email='guardian@example.org';
```
Proceed only if one row returns and the confirmation reply arrived in the same thread from that address.
