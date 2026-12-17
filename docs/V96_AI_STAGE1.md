# NELUUN V9.6 stage 1: AI Gateway, operating settings, money guard, admin API

Branch `neluun-v9-6-ai` (from `neluun-v9-5-safety`). Nothing here touches `production`. Every provider defaults to `mock`: no real AI request and no cost.

## What exists
- `src/ai_gateway.js`: one interface for `mock`, `openai`, `anthropic`, `gemini`. A model can only be enabled when its price is marked `verified` with a check date. Today verified: Claude Haiku 5.5 and Sonnet 5.5 (read from platform.claude.com on 2026-12-17). OpenAI `gpt-6-luna` and Gemini `gemini-3.5-flash-lite` are listed but UNVERIFIED, so they cannot be switched on.
- `src/ai_ops.js`: operating settings stored in D1 (table `ai_config`). A deploy cannot overwrite them. Missing, corrupt, unreadable, emergency-stopped, unverified model, missing key, missing limits, or missing budget all mean AI OFF.
- Money guard: worst-case cost is reserved atomically in `ai_spend` before any upstream call, then settled to the real cost. Over the monthly budget the server refuses with `budget_cap` and sends nothing.
- `src/ai_admin_api.js`: `/api/admin/ai/status`, `/api/admin/ai/config`, `/api/admin/ai/emergency-stop`. Reachable only by an email in `ADMIN_EMAILS` AND a fresh step-up grant. Everyone else gets 404.
- Migration `0007_ai_ops.sql`: `ai_config`, `ai_spend`, `ai_usage_log`, `admin_audit`. No prompts, answers, user ids.
- Child AI: unchanged and locked. The admin API rejects any child AI field.

## Must be done by the owner before any real AI
1. Apply migration 0007 to the production D1 `neluun-prod` (not applied yet).
2. Add Worker **Secrets** (not plain variables, plain ones can be wiped by a deploy): `ADMIN_EMAILS`, and the chosen vendor key (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY` or `GEMINI_API_KEY`).
3. Set a spending limit in the vendor's own console as a second guard.

## Stage 2 (added)
- `public/control.html`: the Control Center screen. Not linked from any page. It only shows settings after the admin API accepts the session (allow-listed email + step-up). Shows state, settings, usage and cost, last 10 requests, Safety Valve flag, audit.
- `src/ai_context.js`: same-room context. The browser sends the newest finished question/answer pairs of the current chat; the server validates (whole pairs, strict alternation, 800 characters each, 6 pairs, token cap), uses them for one request and forgets them. No table stores them. Clearing the chat clears the context.
- `/api/chat` now accepts `history` and a larger body (16 KB). Budget reservation counts the history.

## Stage 3 (added)
- `src/safety_valve.js` + `docs/V96_SAFETY_VALVE_CONTRACT.md`: reserved interface to the independent Safety Valve. Fails closed; only an exact allow passes; child workspace never accepted. Nothing calls it yet and AI requests carry no tool definitions (tested). Control Center shows valve configured or not, tool access always off.

## Step 2 of the child-AI checklist: parent "allow my child to use AI" switch (added)
- Migration `0008_child_ai_allow.sql` (not applied to production yet). Per child: explanation version confirmed, allowed 0/1.
- `POST /api/family/children/ai-allow` `{childId, allow, version, confirmed}`. The first ON needs the explanation (provider, data sent, usage) to be confirmed once; after that it is a plain ON/OFF, and OFF keeps the confirmation so it is not shown again. A materially changed explanation (version bump) asks again. Audited.
- `src/child_ai_gate.js`: a request may reach a model only if parent ON + MiNi N. global AI ON + safety checks pass. The global switch is locked OFF in code, so nothing can call a provider or cost money today. OFF is read on every request, so it stops new requests at once; non-AI features are untouched.
- Parent page: per-child "允許孩子使用 AI" switch with the one-time explanation. Purged with the child, on guardian withdrawal and on account deletion. The family list degrades safely if 0008 is missing.

## Responsibility-boundary architecture (added; child AI stays OFF)
- Versioned history: `child_ai_allow_events` is append-only (guardian, child, ON/OFF, time, explanation version, safety policy version). The current-state row also keeps both versions. Never a bare boolean.
- First-time explanation now covers: provider, data sent, that generative AI can be inaccurate, incomplete or inappropriate (safety checks lower but do not remove this), MiNi N.'s purpose and limits, and the parent's control. No absolute-safety claim and no blanket disclaimer (a test scans every page).
- Answer reports: parent picks a recent technical-log entry, a category and a note (300 chars). Admin sees them in the Control Center and sets open / reviewing / closed.
- Technical record: `child_ai_log` holds metadata only (time, model, check results, outcome, tokens, safety policy version). No question or answer text exists anywhere. 90-day retention. Nothing writes to it yet because there is no child AI request path.
- Withdrawing the guardian declaration switches every child's AI OFF and keeps the history. Child or account deletion removes all of these rows.
- Open decision for the owner: whether the ON/OFF history and reports should survive child or account deletion as evidence (currently they are deleted, to match the deletion promise). Needs professional advice.

## Child safety layer (levels 1/2/3, mock only; child AI stays OFF)
Details, case table and actual results: `docs/V96_CHILD_SAFETY.md`. Code: `src/child_safety.js`, `src/child_chat_pipeline.js` (not connected to any route). Tests: `tests/child_safety.test.js`.

## Child-AI quota and independent Emergency Stop (child AI stays OFF)
- `src/child_ai_control.js` (no imports): stop flag and daily limits in `ai_config` row `child_ai`; unreadable or corrupt = stopped; no limits stored = nothing allowed.
- Gate order: global OFF, Emergency Stop, parent allow, safety checks, then the quota is reserved last (a refused request never consumes quota). The reservation is atomic (cap checked inside the UPSERT); per child per day in `child_ai_usage` (cascade with the child), site per day in `ai_spend` (`child-site-day:DAY`). If the site is full the child's slot is handed back.
- Admin: `child-stop`, `child-resume`, `child-limits` (admin + step-up only, audited). First saved limits start stopped. The adult Emergency Stop also stops the child AI; saving adult settings never resumes it. Control Center has a section for it.
- Limits are your decision: suggested start per child 20/day, site 200/day (not set anywhere; nothing is allowed until an admin saves limits). Migration 0008 (adds `child_ai_usage`) is not applied to production.

## Not done yet (next stages)
Safety Valve proxy hook beyond the status flag, child AI (needs parent consent flow), official re-check of OpenAI and Google model names and prices, privacy policy update.
