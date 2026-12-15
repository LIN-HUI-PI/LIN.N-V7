# Store privacy answers (draft, to verify against the live forms before submission)

Source of truth: `docs/KIDS_DATA_RETENTION.md`, `site-public/privacy.html`, `site-public/kids-privacy.html`. Engineering notes, not legal advice; lawyer review pending.

## Facts both stores ask for

| Question | Answer |
|---|---|
| Account creation | Yes: guardian account by email one-time code (adult site). Children have no account. |
| Tracking / advertising / third-party analytics | None |
| Data sold or used for profiling | No |
| Data shared with third parties | Processors only: Cloudflare (hosting, database, domain), Resend (one-time code email) |
| Encryption in transit | HTTPS |
| Deletion: in app | Parent area, bottom section "刪除帳號與所有資料": email confirmation, hard delete of account, children, sessions, codes, TOTP, declarations, audit rows |
| Deletion: web link | `https://neluun.app/support.html#delete` |
| Child AI | Off; no input is sent to any model |
| Privacy policy URL | `https://neluun.app/privacy.html` ; children: `https://neluun.app/kids-privacy.html` |

## Data collected, by type

| Data | Collected | Linked to user | Purpose | Retention |
|---|---|---|---|---|
| Email address (guardian) | yes | yes | account, one-time code login | until account deletion |
| Child nickname and avatar | yes (entered by guardian) | yes (guardian account) | app functionality | until deleted by guardian |
| Child small AI name, colour, purpose, last 20 versions | yes | yes | app functionality | until cleared or deleted |
| Session and entry-code hashes | yes | yes | authentication | 10 min to 60 min / 24 h to 30 d (guardian) |
| Guardian audit rows | yes | yes | security record for the guardian | 180 days |
| Rate-limit counters (hashed IP + label) | yes | no | abuse prevention | at most 1 hour |
| Photos, location, contacts, audio, payments, health, browsing history, diagnostics | no | | | |

## Open items (decide before filling the forms)

- Classification of the child nickname: confirm with the lawyer whether it counts as a name-type or other-user-content type in each store.
- Apple Kids Category and Google "Designed for Families": confirm eligibility; no third-party advertising or analytics is a requirement the app already meets.
- If child AI is switched on later, every row above and the privacy pages must be updated first.
