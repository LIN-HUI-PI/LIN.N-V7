# Child site data inventory and retention (draft 0.1, 2026-12-06)

Source of truth for `site-public/kids-privacy.html`. Engineering notes, not legal advice; lawyer review pending (LAUNCH_CHECKLIST section 4).

## Stored server-side (D1 `neluun-v95-auth-isolated-test`)

| Data | Table | Fields | Lifetime | Deleted by |
|---|---|---|---|---|
| Child profile | `children` | id, guardian_user_id, nickname, avatar, created_at, revoked_at (unused since 0005) | until guardian deletes profile or account | `POST /api/family/children/remove` (hard delete), `POST /api/account/delete`, FK cascade |
| Entry code | `child_entry_codes` | code_hash (peppered), child_id, guardian_user_id, session_minutes, expires_at, created_at | single use, TTL 600 s (`CODE_TTL`) | consumed on entry; `housekeeping()`; revoke on end/remove/withdraw |
| Child session | `child_sessions` | token_hash (peppered), child_id, guardian_user_id, expires_at, created_at | cap 60 min (`SESSION_CHOICES`) | logout, end companion, remove child, withdraw declaration, `housekeeping()`, account delete |
| Guardian audit | `guardian_audit` | user_id, action (child_create, child_remove, child_ai_clear, child_ai_allow_on, child_ai_allow_off, ai_report, companion_start, companion_end, guardian_declare, guardian_withdraw, totp_remove), child_id (opaque, null for account-level actions), detail (minutes), created_at | 180 days (`AUDIT_RETENTION`) | pruned on write; FK cascade with user |
| Child's small AI | `child_ai` | child_id, name (1-12 chars, same rules as a nickname), color id, purpose id (fixed lists), created_at, updated_at | until guardian clears creations, deletes the child, or deletes the account | `POST /api/family/children/ai-clear`, `POST /api/family/children/remove`, `POST /api/account/delete`, FK cascade |
| Small AI versions | `child_ai_versions` | child_id, name, color id, purpose id, created_at | newest 20 per child; otherwise as `child_ai` | pruned on save; same deletions as `child_ai` |
| Parent's "allow child AI" setting | `child_ai_allow` | child_id, guardian_user_id, explanation version confirmed, safety policy version, allowed (0/1), confirmed_at, updated_at | until the guardian deletes the child or the account | deleted with the child or account. OFF keeps the row. Withdrawing the guardian declaration switches it OFF and keeps the history. The setting alone never enables child AI |
| Allow history | `child_ai_allow_events` | guardian_user_id, child_id, allowed, explanation_version, safety_policy_version, created_at (append-only, one row per ON/OFF) | until the guardian deletes the child or the account | deleted with the child or account |
| Child AI technical log | `child_ai_log` | child_id, provider, model, safety_policy_version, input level (1-3), whether personal data was masked, input/output check result, outcome, token counts, created_at. NO question or answer text | 90 days (`LOG_RETENTION`) | pruned on write; deleted with the child or account. Written only when child AI runs, which is not possible today |
| AI answer reports | `ai_answer_reports` | guardian_user_id, child_id, log_id (optional), category (fixed list), note (parent's text, max 300 chars, told not to include personal data), status, timestamps | until the guardian deletes the child or the account | deleted with the child or account; log_id set to null if the log row is pruned |
| Child AI daily counter | `child_ai_usage` | day, child_id, n (a request count only) | today; older days are deleted on the next request | deleted with the child or account (cascade) |
| Rate counters | `rate_limits` | bucket (peppered hash of label+IP+window), hits, expires_at | window at most 3600 s | `housekeeping()` |

No IP address, user agent, nickname, free text or learning content is stored in `guardian_audit`, `child_sessions` or `child_entry_codes`.

## Stored on the child device

| Data | Where | Lifetime |
|---|---|---|
| `neluun_kid` | cookie, HttpOnly, Secure, SameSite=Strict | session cap (Max-Age = granted minutes) |
| `tutor_v5_grade` | localStorage | until browser data cleared |
| `tutor_v5_history` | localStorage (legacy) | removed on every load of `/learn` |
| entry shell cache | Cache Storage `neluun-kids-shell-*` | until SW update or browser data cleared; `/learn` and `/api/*` never cached |

## Not collected

Real name, email, birth date, school, address, photo, location, audio, typed questions (child AI off), analytics, advertising identifiers, third-party scripts.

## Open items to verify

- Cloudflare Workers Logs/observability: confirm disabled in the dashboard for `neluun-v95-kids-test`; request metadata (IP) is processed by Cloudflare as host.
- D1 Time Travel window is plan-bound: 7 days on Workers Free, 30 days on Workers Paid (Cloudflare docs, d1/platform/limits). Account is on Workers Free as of 2026-12-06, so the policy states 7 days; update the policy text if the plan changes.
- Support mailbox handling of child-data requests: process and response time.
- Separate production D1 and fresh peppers before launch (LAUNCH_CHECKLIST section 1).
- Legal review: Taiwan PDPA, COPPA, GDPR Art. 8, UK Children's Code.
