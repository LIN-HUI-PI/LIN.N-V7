# Production launch: child Worker (`neluun-kids`)

Status at 2026-12-15 (read-only check of the Cloudflare account):

| Item | State |
|---|---|
| Production D1 `neluun-prod` | exists, migrations 0001-0006 applied (all 17 tables present). 0007 (V9.6 AI operations, 4 new tables) and 0008 (parent "allow child AI" setting, its history, the child-AI technical log and answer reports: 4 new tables) are NOT applied yet; apply both before any V9.6 deploy. The parent page degrades safely if 0008 is missing. 0009 (released course content, 2 tables, no personal data) is applied only when a course release is approved. |
| Git branch `production` | exists; behind `neluun-v9-5-safety` by 9 commits, 1 commit ahead (trigger commit of the adult conversation) |
| Worker `neluun-adult` (production adult) | exists |
| Worker `neluun-kids` (production child) | NOT created yet |
| `app.neluun.app`, `kids.neluun.app` | still bound to the TEST Workers `neluun-v95-auth-test`, `neluun-v95-kids-test` |

Never write real D1 IDs or secrets into git. The D1 ID goes only into the Worker build variable.

## Build contract (enforced by `scripts/prepare_v95_worker.mjs`, tested in `tests/prod_build.test.js`)

- Worker name `neluun-kids`, D1 database name `neluun-prod`, `AI_ENABLED=false`.
- Build command: `node scripts/prepare_v95_worker.mjs prod-kids`
- Deploy command: `npx wrangler deploy --config wrangler.prod.kids.generated.jsonc`
- Build variable: `NELUUN_PROD_D1_ID` (production D1 only). The build refuses the test D1, a missing ID, and any branch except `production`.
- Production branch of the Worker: `production`.

## Order of operations

1. Decide the host names (see Decision below).
2. Create `neluun-kids` (Workers Builds, repository `LIN-HUI-PI/LIN.N-V7`, branch `production`, commands above, build variable above).
3. Secrets, set on BOTH production Workers (`neluun-adult`, `neluun-kids`):
   - `OTP_PEPPER`: a NEW random value, identical on both Workers, different from every test value.
   - `SESSION_PEPPER`: a NEW random value (may differ per Worker).
   - Adult only: `RESEND_API_KEY`, variable `EMAIL_FROM`.
4. Merge `neluun-v9-5-safety` into `production` through a pull request with base `production`. This triggers a build of BOTH `neluun-adult` and `neluun-kids`; coordinate with the adult conversation first.
5. Apply any new migration to `neluun-prod` BEFORE the merge that needs it (`wrangler deploy` does not run migrations).
6. Verify on the Worker's workers.dev URL first: `/api/kids/health` fingerprint equals the adult Worker's fingerprint (same `OTP_PEPPER`), `/learn` redirects to `/` without a session, `/api/kids/chat` returns 403.
7. Cut over custom domains only after step 6 passes.

## Decision: host names

`public/family.html` derives the child origin from the adult host: `app.neluun.app` maps to `https://kids.neluun.app`. Options:

- A (no code change): move the custom domains `app.neluun.app` and `kids.neluun.app` from the TEST Workers to the production Workers at cutover. Test Workers keep their workers.dev URLs.
- B (code change): keep the test Workers on the current domains and give production new host names; `family.html`, `/api/kids/health` CORS and `ADULT_ORIGIN` must then be changed and retested.

Recommendation: A. At cutover the test sessions on those hosts end, and test accounts do not exist in `neluun-prod`.

## Rollback

Move the custom domains back to the test Workers. The production D1 is not touched by a rollback.
