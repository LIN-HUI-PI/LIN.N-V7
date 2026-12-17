# Privacy wording vs. what the code really does (V9.6 review, 2026-12-18)

Method: every factual sentence on the public pages was compared with the code. Numbers are now pinned by a test (`tests/kids_privacy.test.js`). This is an engineering check, not legal advice or a legal-compliance claim.

## Corrected
- kids-privacy §5 said the authenticator app was required. Real flow: sign in by email, declare guardian, then step-up = 6-digit email code, or the authenticator once enrolled (email code is then refused). Valid 10 minutes. Page fixed. The same inaccurate sentence is live today on neluun.app, so the one-sentence fix was also pushed to the test branch the public site follows.
- privacy page: added the guardian operation record (180 days), the per-account daily AI request count (a number only), the 7-day database backup note.
- support page: the deletion list now includes the AI allow setting, reports and operation record.

## Checked and correct
Entry code 10 minutes; child session 30/45/60 minutes max 60; login 24 h or 30 days; operation record 180 days; technical log 90 days (child AI not yet running); abuse counters are salted hashes; kids API never sends the child's words anywhere (`/api/kids/chat` closed); the adult AI request carries only the prompt and recent turns, never the email or account id; no scripts, images or third-party hosts on the privacy pages.

## Gates before turning on any real AI (not done, owner decision)
1. Adult AI: privacy §3/§4 and terms §5 say AI is off or will be announced first. Before enabling, write the provider, what is sent (the message and up to 6 earlier turns), that the provider handles it under its own terms, and get the user's agreement. Do not enable before the text is updated.
2. Child AI: name the provider and its child-use terms on kids-privacy §9/§10; implement and verify the personal-data filter on real traffic; legal and regional review (needs a professional).
3. Apply migrations 0007 and 0008 to production before the V9.6 code that uses them goes live; the pages for V9.6 features (allow switch, log, reports) must go live together with that release, not before.
4. Verify the 7-day backup figure against the Cloudflare plan in the dashboard.
5. Terms say the service is a test and give no warranty: wording for a paid or public launch needs legal review.
