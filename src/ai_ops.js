/**
 * NELUUN V9.6 operating settings. They live in D1, so a GitHub/Cloudflare deploy cannot overwrite them.
 * Any problem reading or validating them leaves AI OFF (fail closed).
 */
import { PROVIDERS, modelUsable, hasKey, modelsFor } from './ai_gateway.js';

const clampInt = (v, max) => { const n = Number(v); return Number.isInteger(n) && n >= 0 ? Math.min(n, max) : 0; };
const envLimit = (v, max) => clampInt(v, max);

/** Returns { mode:'off'|'legacy'|'ops', reason, ...effective values }. */
export async function aiRuntime(env) {
  const off = reason => ({ mode: 'off', reason, freeDaily: 0, paidDaily: 0, guardsReady: false });
  if (!env.DB || typeof env.DB.prepare !== 'function') return off('no_db');
  let row;
  try { row = await env.DB.prepare('SELECT json FROM ai_config WHERE id=?').bind('main').first(); }
  catch { return off('config_unreadable'); }
  if (!row) {
    // No operating row: the old environment switch still works, but it is OFF on every deployment.
    const gd = envLimit(env.GLOBAL_AI_DAILY_LIMIT, 100), gm = envLimit(env.GLOBAL_AI_MONTHLY_LIMIT, 1000);
    if (env.AI_ENABLED !== 'true' || !env.OPENAI_API_KEY || gd <= 0 || gm <= 0 || (env.AI_MODEL || 'gpt-6-luna') !== 'gpt-6-luna')
      return off('not_enabled');
    return { mode: 'legacy', provider: 'openai', model: 'gpt-6-luna', freeDaily: envLimit(env.FREE_AI_DAILY_LIMIT, 5),
      paidDaily: envLimit(env.PAID_AI_DAILY_LIMIT, 25), globalDaily: gd, globalMonthly: gm, budgetMicro: 0, guardsReady: true };
  }
  let c;
  try { c = JSON.parse(row.json); } catch { return off('config_corrupt'); }
  if (!c || typeof c !== 'object' || !PROVIDERS.includes(c.provider)) return off('config_corrupt');
  if (c.emergencyStop === true) return off('emergency_stop');
  if (c.enabled !== true) return off('not_enabled');
  if (!modelUsable(c.provider, c.model)) return off('model_not_verified');
  if (!hasKey(env, c.provider)) return off('missing_key');
  const globalDaily = clampInt(c.globalDaily, 1000), globalMonthly = clampInt(c.globalMonthly, 30000);
  const budgetMicro = Math.round(Math.max(0, Number(c.monthlyBudgetUsd) || 0) * 1e6);
  if (globalDaily <= 0 || globalMonthly <= 0) return off('limits_missing');
  if (c.provider !== 'mock' && budgetMicro <= 0) return off('budget_missing');
  return { mode: 'ops', provider: c.provider, model: c.model, freeDaily: clampInt(c.freeDaily, 5),
    paidDaily: clampInt(c.paidDaily, 25), globalDaily, globalMonthly, budgetMicro, guardsReady: true };
}

export async function readStoredConfig(env) {
  const base = { enabled: false, emergencyStop: false, provider: 'mock', model: 'mock', freeDaily: 0, paidDaily: 0,
    globalDaily: 0, globalMonthly: 0, monthlyBudgetUsd: 0 };
  try {
    const row = await env.DB.prepare('SELECT json,updated_at,updated_by FROM ai_config WHERE id=?').bind('main').first();
    if (!row) return { config: base, stored: false };
    return { config: { ...base, ...JSON.parse(row.json) }, stored: true, updatedAt: row.updated_at, updatedBy: row.updated_by };
  } catch { return { config: base, stored: false, unreadable: true }; }
}

/** Validates an admin update. Returns { ok, config } or { ok:false, error }. */
export function validateConfigUpdate(current, patch, env) {
  const next = { ...current };
  if ('provider' in patch) { if (!PROVIDERS.includes(patch.provider)) return { ok: false, error: 'bad_provider' }; next.provider = patch.provider; }
  if ('model' in patch) next.model = String(patch.model);
  if (!modelsFor(next.provider).includes(next.model)) {
    if (!('model' in patch) && 'provider' in patch) next.model = modelsFor(next.provider)[0];
    else return { ok: false, error: 'bad_model' };
  }
  const ints = { freeDaily: 5, paidDaily: 25, globalDaily: 1000, globalMonthly: 30000 };
  for (const [k, max] of Object.entries(ints)) if (k in patch) {
    const n = Number(patch[k]); if (!Number.isInteger(n) || n < 0 || n > max) return { ok: false, error: 'bad_' + k }; next[k] = n;
  }
  if ('monthlyBudgetUsd' in patch) {
    const n = Number(patch.monthlyBudgetUsd); if (!Number.isFinite(n) || n < 0 || n > 500) return { ok: false, error: 'bad_budget' };
    next.monthlyBudgetUsd = Math.round(n * 1e6) / 1e6;
  }
  for (const k of ['enabled', 'emergencyStop']) if (k in patch) { if (typeof patch[k] !== 'boolean') return { ok: false, error: 'bad_' + k }; next[k] = patch[k]; }
  if (next.enabled) {
    if (!modelUsable(next.provider, next.model)) return { ok: false, error: 'model_not_verified' };
    if (!hasKey(env, next.provider)) return { ok: false, error: 'missing_key' };
    if (next.globalDaily <= 0 || next.globalMonthly <= 0) return { ok: false, error: 'limits_missing' };
    if (next.provider !== 'mock' && !(next.monthlyBudgetUsd > 0)) return { ok: false, error: 'budget_missing' };
  }
  return { ok: true, config: next };
}
export async function writeConfig(env, config, adminEmail, action) {
  const now = Math.floor(Date.now() / 1000);
  await env.DB.prepare(`INSERT INTO ai_config(id,json,updated_at,updated_by) VALUES('main',?,?,?)
    ON CONFLICT(id) DO UPDATE SET json=excluded.json,updated_at=excluded.updated_at,updated_by=excluded.updated_by`)
    .bind(JSON.stringify(config), now, adminEmail).run();
  await audit(env, adminEmail, action, JSON.stringify({ enabled: config.enabled, emergencyStop: config.emergencyStop,
    provider: config.provider, model: config.model, budget: config.monthlyBudgetUsd }));
}
export async function audit(env, adminEmail, action, detail = '') {
  await env.DB.prepare('INSERT INTO admin_audit(ts,admin_email,action,detail) VALUES(?,?,?,?)')
    .bind(Math.floor(Date.now() / 1000), adminEmail, action, String(detail).slice(0, 500)).run();
}

// ---- money (micro-USD, integers) ----
export async function reserveSpend(env, period, micro, cap) {
  if (micro > cap) return false;
  const row = await env.DB.prepare(`INSERT INTO ai_spend(period,micro_usd,updated_at) VALUES(?,?,?)
    ON CONFLICT(period) DO UPDATE SET micro_usd=micro_usd+excluded.micro_usd,updated_at=excluded.updated_at
    WHERE micro_usd+excluded.micro_usd<=? RETURNING micro_usd`)
    .bind(period, micro, Math.floor(Date.now() / 1000), cap).first();
  return !!row;
}
export async function addSpend(env, period, delta) {
  if (!delta) return;
  await env.DB.prepare('UPDATE ai_spend SET micro_usd=MAX(0,micro_usd+?),updated_at=? WHERE period=?')
    .bind(delta, Math.floor(Date.now() / 1000), period).run();
}
export async function logUsage(env, e) {
  await env.DB.prepare(`INSERT INTO ai_usage_log(ts,day,provider,model,input_tokens,output_tokens,cost_micro_usd,status)
    VALUES(?,?,?,?,?,?,?,?)`).bind(Math.floor(Date.now() / 1000), e.day, e.provider, e.model,
    e.inputTokens, e.outputTokens, e.costMicro, e.status).run();
}
export async function usageSummary(env, day, month) {
  const q = async (sql, ...a) => (await env.DB.prepare(sql).bind(...a).first()) || {};
  const d = await q(`SELECT COUNT(*) n,COALESCE(SUM(input_tokens),0) i,COALESCE(SUM(output_tokens),0) o,COALESCE(SUM(cost_micro_usd),0) c FROM ai_usage_log WHERE day=?`, day);
  const m = await q(`SELECT COUNT(*) n,COALESCE(SUM(input_tokens),0) i,COALESCE(SUM(output_tokens),0) o,COALESCE(SUM(cost_micro_usd),0) c FROM ai_usage_log WHERE day>=? AND day<?`, month + '-01', month + '-32');
  const reserved = await q('SELECT micro_usd FROM ai_spend WHERE period=?', 'm:' + month);
  const f = r => ({ requests: r.n || 0, inputTokens: r.i || 0, outputTokens: r.o || 0, costUsd: (r.c || 0) / 1e6 });
  return { today: f(d), month: f(m), monthReservedUsd: (reserved.micro_usd || 0) / 1e6 };
}
