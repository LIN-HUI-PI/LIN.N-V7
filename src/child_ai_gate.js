// The single rule for whether a child's AI request may reach a model (future). All three must hold:
//   parent allows this child (ON)  +  MiNi N. global AI = ON  +  the required safety checks pass.
// Today the global switch is locked OFF in code, so nothing here can ever allow a request, call a provider
// or cost money. This module imports no provider code, on purpose.
import { readChildControl, reserveChildRequest } from './child_ai_control.js';
export const AI_ALLOW_VERSION = '2026-12-17';   // bump when the explanation (provider, data sent, usage) changes materially
export const SAFETY_POLICY_VERSION = '2026-12-17-draft';   // bump when the child safety policy changes; recorded with every switch and request
export const LOG_RETENTION = 90 * 86400;

export function childAiGlobalOn(_env) { return false; }   // locked OFF until the child-AI work is finished and approved

// Read on every request: turning the setting OFF stops new requests immediately.
export async function parentAllows(env, childId) {
  try {
    const row = await env.DB.prepare('SELECT allowed,version FROM child_ai_allow WHERE child_id=?').bind(childId).first();
    return !!row && row.allowed === 1 && row.version === AI_ALLOW_VERSION;
  } catch { return false; }          // table missing or unreadable = not allowed (fail closed)
}

export async function childAiDecision(env, childId, { globalOn = childAiGlobalOn(env), safetyOk = false } = {}) {
  if (!globalOn) return { allowed: false, reason: 'global_off' };
  const ctl = await readChildControl(env);                       // read on every request: the stop takes effect at once
  if (ctl.stopped) return { allowed: false, reason: 'emergency_stop' };
  if (!(await parentAllows(env, childId))) return { allowed: false, reason: 'parent_off' };
  if (safetyOk !== true) return { allowed: false, reason: 'safety_checks' };
  const q = await reserveChildRequest(env, childId, ctl);        // last, so a refused request never uses up quota
  if (!q.ok) return { allowed: false, reason: q.reason };
  return { allowed: true, reason: 'allowed' };
}

// Technical record of one child AI request, for safety investigations. Metadata only: the question and the answer
// are never stored here. Not called by any production path yet (there is no child AI request path to call it).
const CHECKS = ['pass', 'rewritten', 'blocked', 'na'], OUTCOMES = ['ok', 'careful', 'safe_reply', 'blocked_output', 'error'];
export async function logChildAi(env, rec) {
  if (rec.inputLevel != null && ![1, 2, 3].includes(rec.inputLevel)) return null;
  if (!CHECKS.includes(rec.inputCheck) || !CHECKS.includes(rec.outputCheck) || !OUTCOMES.includes(rec.outcome)) return null;
  const t = Math.floor(Date.now() / 1000);
  try {
    await env.DB.prepare('DELETE FROM child_ai_log WHERE created_at<?').bind(t - LOG_RETENTION).run();
    const r = await env.DB.prepare(
      'INSERT INTO child_ai_log(child_id,provider,model,safety_policy_version,input_check,output_check,outcome,input_level,pii_redacted,input_tokens,output_tokens,created_at) ' +
      'VALUES(?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id'
    ).bind(rec.childId, String(rec.provider).slice(0, 24), String(rec.model).slice(0, 48), SAFETY_POLICY_VERSION,
      rec.inputCheck, rec.outputCheck, rec.outcome, rec.inputLevel ?? null, rec.piiRedacted ? 1 : 0, Math.max(0, rec.inputTokens | 0), Math.max(0, rec.outputTokens | 0), t).first();
    return r ? r.id : null;
  } catch { return null; }
}
