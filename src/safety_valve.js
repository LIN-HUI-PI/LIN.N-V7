// Reserved interface to the independent NOIRÉA Safety Valve (a separate Worker).
// Rule: AI -> Safety Valve -> external tool. NELUUN never lets a model call a tool directly.
// Nothing in NELUUN calls this yet; AI requests carry no tool definitions (tested).
// Fails closed: no URL, no token, timeout, bad reply or anything but an exact "allow" = denied.
export const VALVE_TIMEOUT_MS = 3000;

export function valveConfigured(env) {
  return typeof env.SAFETY_VALVE_URL === 'string' && /^https:\/\//.test(env.SAFETY_VALVE_URL)
    && typeof env.SAFETY_VALVE_TOKEN === 'string' && env.SAFETY_VALVE_TOKEN.length >= 16;
}

// request: { tool: string, args: object, workspace: 'personal' }  (never 'child': child tools stay locked)
export async function askValve(env, request, fetchImpl = fetch) {
  if (!request || typeof request.tool !== 'string' || request.workspace !== 'personal')
    return { allowed: false, reason: 'invalid_request' };
  if (!valveConfigured(env)) return { allowed: false, reason: 'valve_not_configured' };
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), VALVE_TIMEOUT_MS);
  try {
    const res = await fetchImpl(env.SAFETY_VALVE_URL, {
      method: 'POST', signal: ctl.signal,
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + env.SAFETY_VALVE_TOKEN },
      body: JSON.stringify({ tool: request.tool.slice(0, 64), args: request.args || {}, workspace: 'personal' }),
    });
    if (!res.ok) return { allowed: false, reason: 'valve_error' };
    const j = await res.json().catch(() => null);
    return j && j.decision === 'allow' ? { allowed: true, reason: 'allowed' } : { allowed: false, reason: 'valve_denied' };
  } catch { return { allowed: false, reason: 'valve_unreachable' }; }
  finally { clearTimeout(timer); }
}
