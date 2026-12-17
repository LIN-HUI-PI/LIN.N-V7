// Child-AI controls that are independent of the adult AI: its own Emergency Stop and its own request quotas.
// Stored in ai_config row 'child_ai'. Fails closed: if the row is unreadable the child AI counts as stopped.
// No imports: no provider code, no adult budget code.
const ID = 'child_ai';
const MAX_CHILD_DAILY = 200, MAX_SITE_DAILY = 5000;
export const dayKey = () => new Date().toISOString().slice(0, 10);

export async function readChildControl(env) {
  try {
    const row = await env.DB.prepare('SELECT json FROM ai_config WHERE id=?').bind(ID).first();
    if (!row) return { ok: true, stopped: false, perChildDaily: 0, siteDaily: 0, stored: false };   // limits 0 = nothing allowed until set
    const j = JSON.parse(row.json);
    const int = (v, max) => Number.isInteger(v) && v >= 0 && v <= max ? v : 0;
    return { ok: true, stopped: j.stopped !== false, perChildDaily: int(j.perChildDaily, MAX_CHILD_DAILY), siteDaily: int(j.siteDaily, MAX_SITE_DAILY), stored: true };
  } catch { return { ok: false, stopped: true, perChildDaily: 0, siteDaily: 0, stored: false }; }
}

export function validateChildLimits(b) {
  if (!b || !Number.isInteger(b.perChildDaily) || b.perChildDaily < 0 || b.perChildDaily > MAX_CHILD_DAILY) return { ok: false, error: 'bad_perChildDaily' };
  if (!Number.isInteger(b.siteDaily) || b.siteDaily < 0 || b.siteDaily > MAX_SITE_DAILY) return { ok: false, error: 'bad_siteDaily' };
  if (b.perChildDaily > b.siteDaily) return { ok: false, error: 'child_limit_above_site_limit' };
  return { ok: true };
}

export async function writeChildControl(env, next, adminEmail) {
  const json = JSON.stringify({ stopped: next.stopped, perChildDaily: next.perChildDaily, siteDaily: next.siteDaily });
  await env.DB.prepare('INSERT INTO ai_config(id,json,updated_at,updated_by) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET json=excluded.json,updated_at=excluded.updated_at,updated_by=excluded.updated_by')
    .bind(ID, json, Math.floor(Date.now() / 1000), adminEmail).run();
}

// Atomic: the cap is checked inside the same statement that counts, so parallel requests cannot pass it.
// Child counter first, then the site counter; if the site is full the child's slot is handed back.
export async function reserveChildRequest(env, childId, limits) {
  const day = dayKey(), t = Math.floor(Date.now() / 1000);
  if (!(limits.perChildDaily >= 1)) return { ok: false, reason: 'quota_child' };
  if (!(limits.siteDaily >= 1)) return { ok: false, reason: 'quota_site' };
  try {
    const c = await env.DB.prepare('INSERT INTO child_ai_usage(day,child_id,n) VALUES(?,?,1) ON CONFLICT(day,child_id) DO UPDATE SET n=n+1 WHERE n<? RETURNING n')
      .bind(day, childId, limits.perChildDaily).first();
    if (!c) return { ok: false, reason: 'quota_child' };
    const s = await env.DB.prepare('INSERT INTO ai_spend(period,micro_usd,updated_at) VALUES(?,1,?) ON CONFLICT(period) DO UPDATE SET micro_usd=micro_usd+1,updated_at=excluded.updated_at WHERE micro_usd<? RETURNING micro_usd')
      .bind('child-site-day:' + day, t, limits.siteDaily).first();
    if (!s) { await env.DB.prepare('UPDATE child_ai_usage SET n=MAX(0,n-1) WHERE day=? AND child_id=?').bind(day, childId).run(); return { ok: false, reason: 'quota_site' }; }
    await env.DB.prepare('DELETE FROM child_ai_usage WHERE day<?').bind(day).run();      // yesterday's numbers are not kept
    return { ok: true };
  } catch { return { ok: false, reason: 'quota_unavailable' }; }   // fail closed
}

export async function childUsageToday(env) {
  try {
    const day = dayKey();
    const s = await env.DB.prepare('SELECT micro_usd AS n FROM ai_spend WHERE period=?').bind('child-site-day:' + day).first();
    return { site: s ? s.n : 0 };
  } catch { return { site: null }; }
}
