/** NELUUN Control Center backend. Only reachable by an allow-listed admin who also passed step-up verification. */
import { valveConfigured } from './safety_valve.js';
import { readStoredConfig, validateConfigUpdate, writeConfig, usageSummary, aiRuntime, audit as adminAudit } from './ai_ops.js';
import { PRICE_TABLE, PROVIDERS, hasKey } from './ai_gateway.js';
import { readChildControl, writeChildControl, validateChildLimits, childUsageToday } from './child_ai_control.js';

const H = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
const reply = (v, s = 200) => new Response(JSON.stringify(v), { status: s, headers: H });
export const adminEmails = env => String(env.ADMIN_EMAILS || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
export const isAdmin = (env, user) => !!user?.email && adminEmails(env).includes(String(user.email).trim().toLowerCase());

export const ADMIN_PATHS = { '/api/admin/ai/status': 'GET', '/api/admin/ai/config': 'POST', '/api/admin/ai/emergency-stop': 'POST',
  '/api/admin/ai/reports': 'GET', '/api/admin/ai/reports/status': 'POST',
  '/api/admin/ai/child-stop': 'POST', '/api/admin/ai/child-resume': 'POST', '/api/admin/ai/child-limits': 'POST' };
const REPORT_STATUSES = ['open', 'reviewing', 'closed'];

export async function handleAdmin(req, env, user, pathname) {
  const email = String(user.email).toLowerCase();
  if (pathname === '/api/admin/ai/status') {
    const day = new Date().toISOString().slice(0, 10);
    const { config, stored, unreadable } = await readStoredConfig(env);
    const rt = await aiRuntime(env);
    let usage = null, audit = [], recent = [];
    try {
      usage = await usageSummary(env, day, day.slice(0, 7));
      recent = (await env.DB.prepare('SELECT ts,provider,model,input_tokens,output_tokens,cost_micro_usd,status FROM ai_usage_log ORDER BY id DESC LIMIT 10').bind().all()).results || [];
      audit = (await env.DB.prepare('SELECT ts,admin_email,action FROM admin_audit ORDER BY id DESC LIMIT 20').bind().all()).results || [];
    } catch { /* tables not migrated yet: show as unavailable */ }
    return reply({
      ok: true, admin: email, config, configStored: stored, configUnreadable: !!unreadable,
      effective: { mode: rt.mode, reason: rt.reason || null },
      providers: PROVIDERS.map(p => ({ provider: p, keyPresent: hasKey(env, p),
        models: Object.entries(PRICE_TABLE).filter(([k]) => k.startsWith(p + '/')).map(([k, v]) => ({
          model: k.slice(p.length + 1), verified: v.verified, inputUsdPerM: v.in, outputUsdPerM: v.out })) })),
      usage, recent, audit,
      safetyValve: { configured: valveConfigured(env), toolAccess: 'disabled' },
      childAi: 'off',
      childControl: await (async () => { const c = await readChildControl(env); return { ok: c.ok, stopped: c.stopped, perChildDaily: c.perChildDaily, siteDaily: c.siteDaily, usedToday: (await childUsageToday(env)).site, globalAi: 'locked_off' }; })(),
      openReports: await (async () => { try { return (await env.DB.prepare("SELECT COUNT(*) AS n FROM ai_answer_reports WHERE status<>'closed'").bind().first()).n; } catch { return null; } })(),
    });
  }
  if (pathname === '/api/admin/ai/reports') {
    try {   // parents' reports about AI answers, newest first; technical record only (no question/answer text exists)
      const rows = (await env.DB.prepare('SELECT r.id,r.category,r.note,r.status,r.created_at,r.child_id,l.provider,l.model,l.input_check,l.output_check,l.outcome,l.input_level,l.pii_redacted,l.safety_policy_version,l.created_at AS log_at ' +
        'FROM ai_answer_reports r LEFT JOIN child_ai_log l ON l.id=r.log_id ORDER BY r.id DESC LIMIT 50').bind().all()).results || [];
      return reply({ ok: true, reports: rows });
    } catch { return reply({ ok: true, reports: [], unavailable: true }); }
  }
  if (pathname === '/api/admin/ai/reports/status') {
    let b; try { b = JSON.parse(await req.text()); } catch { return reply({ ok: false, error: 'bad_json' }, 400); }
    if (!b || !Number.isInteger(b.id) || !REPORT_STATUSES.includes(b.status)) return reply({ ok: false, error: 'bad_request' }, 400);
    try {
      await env.DB.prepare('UPDATE ai_answer_reports SET status=?,updated_at=? WHERE id=?').bind(b.status, Math.floor(Date.now() / 1000), b.id).run();
      await adminAudit(env, email, 'report_status', `${b.id}:${b.status}`);
      return reply({ ok: true });
    } catch { return reply({ ok: false, error: 'unavailable' }, 503); }
  }
  let patch;
  try { patch = JSON.parse(await req.text()); } catch { return reply({ ok: false, error: 'bad_json' }, 400); }
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return reply({ ok: false, error: 'bad_json' }, 400);
  if ('childEnabled' in patch || 'childAi' in patch) return reply({ ok: false, error: 'child_ai_locked' }, 400);
  const { config } = await readStoredConfig(env);
  if (pathname === '/api/admin/ai/emergency-stop') {
    const next = { ...config, enabled: false, emergencyStop: true };
    await writeConfig(env, next, email, 'emergency_stop');
    try { const cc = await readChildControl(env); await writeChildControl(env, { ...cc, stopped: true }, email); } catch { /* child controls not migrated: child AI is locked off anyway */ }
    return reply({ ok: true, config: next });
  }
  if (pathname === '/api/admin/ai/child-stop' || pathname === '/api/admin/ai/child-resume') {   // independent of the adult AI
    const stop = pathname.endsWith('child-stop'); const cc = await readChildControl(env);
    try { await writeChildControl(env, { ...cc, stopped: stop }, email); await adminAudit(env, email, stop ? 'child_stop' : 'child_resume', ''); }
    catch { return reply({ ok: false, error: 'unavailable' }, 503); }
    return reply({ ok: true, stopped: stop, globalAi: 'locked_off' });
  }
  if (pathname === '/api/admin/ai/child-limits') {
    const v = validateChildLimits(patch); if (!v.ok) return reply({ ok: false, error: v.error }, 400);
    const cc = await readChildControl(env);
    try { await writeChildControl(env, { ...cc, stopped: cc.stored ? cc.stopped : true, perChildDaily: patch.perChildDaily, siteDaily: patch.siteDaily }, email);
      await adminAudit(env, email, 'child_limits', `${patch.perChildDaily}/${patch.siteDaily}`); }
    catch { return reply({ ok: false, error: 'unavailable' }, 503); }
    return reply({ ok: true });
  }
  const v = validateConfigUpdate(config, patch, env);
  if (!v.ok) return reply({ ok: false, error: v.error }, 400);
  await writeConfig(env, v.config, email, 'config_update');
  return reply({ ok: true, config: v.config });
}
