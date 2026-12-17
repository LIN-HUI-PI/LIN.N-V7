/**
 * NELUUN V9.5: ADULT-side family routes (child profiles + parent-approved sessions).
 * Called only from v95_parent_api.js AFTER the adult session is verified and the
 * parent step-up grant is active. A child session is never accepted here.
 * Legal note: mailbox control is not proof of legal guardianship; the guardian
 * declaration remains a self-declaration.
 */
import {
  AVATARS, CODE_TTL, MAX_CHILDREN, cleanMinutes, cleanNickname,
  deny, entryCodeHash, housekeeping, limit, now, randomDigits, readJson, respond
} from './v95_family_shared.js';
import { AI_ALLOW_VERSION, SAFETY_POLICY_VERSION } from './child_ai_gate.js';

export const FAMILY_ROUTES = {
  '/api/family/children': 'GET',
  '/api/family/children/create': 'POST',
  '/api/family/children/remove': 'POST',
  '/api/family/children/ai-clear': 'POST',
  '/api/family/children/ai-allow': 'POST',
  '/api/family/ai-log': 'GET',
  '/api/family/ai-reports': 'GET',
  '/api/family/ai-reports/create': 'POST',
  '/api/family/companion/start': 'POST',
  '/api/family/companion/end': 'POST',
  '/api/family/audit': 'GET'
};

export { AI_ALLOW_VERSION };
export const AUDIT_RETENTION = 180 * 86400; // seconds
const AUDIT_LIST_MAX = 30;

/**
 * Append one guardian action to the audit log. Only action name, opaque child id and the
 * granted minutes are stored. Never blocks the parent's action if the table is missing.
 */
export async function audit(env, userId, action, childId = null, detail = null) {
  try {
    const t = now();
    await env.DB.prepare('DELETE FROM guardian_audit WHERE created_at<?').bind(t - AUDIT_RETENTION).run();
    await env.DB.prepare(
      'INSERT INTO guardian_audit(user_id,action,child_id,detail,created_at) VALUES(?,?,?,?,?)'
    ).bind(userId, action, childId, detail, t).run();
  } catch (e) { console.warn('audit_write_failed', action); }
}

async function listAudit(env, user) {
  let rows;
  try {
    rows = await env.DB.prepare(
      'SELECT a.action,a.detail,a.created_at,c.nickname FROM guardian_audit a ' +
      'LEFT JOIN children c ON c.id=a.child_id AND c.guardian_user_id=a.user_id ' +
      'WHERE a.user_id=? ORDER BY a.id DESC LIMIT ?'
    ).bind(user.id, AUDIT_LIST_MAX).all();
  } catch { return deny(503, 'audit_unavailable', '操作紀錄尚未啟用。'); }
  return respond({
    ok: true, retentionDays: AUDIT_RETENTION / 86400,
    entries: (rows.results || []).map(r => ({
      action: r.action, at: r.created_at, minutes: r.detail ?? null, child: r.nickname ?? null
    }))
  });
}

const hasDeclaration = async (env, userId) => {
  const row = await env.DB.prepare(
    'SELECT declared_at,withdrawn_at FROM guardian_declarations g WHERE g.user_id=?'
  ).bind(userId).first();
  return !!row?.declared_at && !row.withdrawn_at;
};

const ownChild = (env, userId, childId) => env.DB.prepare(
  'SELECT id,nickname,avatar FROM children WHERE id=? AND guardian_user_id=? AND revoked_at IS NULL'
).bind(String(childId || ''), userId).first();

/** Remove every code and session of one child (or of every child of a guardian). */
export async function revokeChildAccess(env, { childId = null, guardianId = null }) {
  if (childId) {
    await env.DB.prepare('DELETE FROM child_sessions WHERE child_id=?').bind(childId).run();
    await env.DB.prepare('DELETE FROM child_entry_codes WHERE child_id=?').bind(childId).run();
  } else if (guardianId) {
    await env.DB.prepare('DELETE FROM child_sessions WHERE guardian_user_id=?').bind(guardianId).run();
    await env.DB.prepare('DELETE FROM child_entry_codes WHERE guardian_user_id=?').bind(guardianId).run();
  }
}

async function listChildren(env, user) {
  const t = now();
  const base = 'SELECT c.id,c.nickname,c.avatar,' +
    '(SELECT MAX(s.expires_at) FROM child_sessions s WHERE s.child_id=c.id AND s.expires_at>?) AS active_until';
  const tail = ' FROM children c WHERE c.guardian_user_id=? AND c.revoked_at IS NULL ORDER BY c.created_at';
  let rows;
  try {
    rows = await env.DB.prepare(base + ',(SELECT k.allowed FROM child_ai_allow k WHERE k.child_id=c.id AND k.version=?) AS ai_allowed' +
      ',(SELECT 1 FROM child_ai_allow k WHERE k.child_id=c.id AND k.version=?) AS ai_confirmed' + tail)
      .bind(t, AI_ALLOW_VERSION, AI_ALLOW_VERSION, user.id).all();
  } catch {   // migration 0008 not applied yet: the page keeps working and the setting shows as OFF
    rows = await env.DB.prepare(base + tail).bind(t, user.id).all();
  }
  return respond({
    ok: true,
    aiAvailable: false,            // MiNi N. AI is globally OFF; this page only records the parent's setting
    aiAllowVersion: AI_ALLOW_VERSION,
    declaration: await hasDeclaration(env, user.id),
    maxChildren: MAX_CHILDREN,
    children: (rows.results || []).map(r => ({
      id: r.id, nickname: r.nickname, avatar: r.avatar,
      activeFor: r.active_until ? Math.max(0, r.active_until - t) : 0,
      aiAllowed: r.ai_allowed === 1,
      aiConfirmed: r.ai_confirmed === 1        // has seen the current explanation; false = show it before turning ON
    }))
  });
}

async function createChild(req, env, user) {
  const body = await readJson(req);
  if (!body) return deny(400, 'bad_request', '資料格式不正確。');
  const nickname = cleanNickname(body.nickname);
  if (!nickname) return deny(400, 'invalid_nickname', '暱稱請用 1 到 12 個字，不要放真實姓名或信箱。');
  if (!AVATARS.includes(body.avatar)) return deny(400, 'invalid_avatar', '請選擇頭像。');
  if (!await hasDeclaration(env, user.id))
    return deny(403, 'declaration_required', '請先勾選監護人聲明，才能建立孩子檔案。');
  if (!await limit(env, 'create:' + user.id, 10, 3600))
    return deny(429, 'try_later', '建立次數過多，請稍後再試。');
  const count = await env.DB.prepare(
    'SELECT COUNT(*) AS n FROM children WHERE guardian_user_id=? AND revoked_at IS NULL'
  ).bind(user.id).first();
  if ((count?.n || 0) >= MAX_CHILDREN) return deny(409, 'too_many_children', '孩子檔案已達上限。');
  const id = crypto.randomUUID();
  await env.DB.prepare(
    'INSERT INTO children(id,guardian_user_id,nickname,avatar,created_at) VALUES(?,?,?,?,?)'
  ).bind(id, user.id, nickname, body.avatar, now()).run();
  await audit(env, user.id, 'child_create', id);
  return respond({ ok: true, child: { id, nickname, avatar: body.avatar, activeFor: 0 } });
}

async function removeChild(req, env, user) {
  const body = await readJson(req);
  const child = body && await ownChild(env, user.id, body.childId);
  if (!child) return deny(404, 'child_not_found', '找不到這個孩子檔案。');
  // Real purge: sessions and codes, then the profile row itself (nickname and avatar included).
  await revokeChildAccess(env, { childId: child.id });
  for (const tb of ['ai_answer_reports', 'child_ai_log', 'child_ai_allow_events', 'child_ai_allow'])
    try { await env.DB.prepare(`DELETE FROM ${tb} WHERE child_id=?`).bind(child.id).run(); } catch { /* table not migrated yet */ }
  await env.DB.prepare('DELETE FROM children WHERE id=? AND guardian_user_id=?')
    .bind(child.id, user.id).run();
  await audit(env, user.id, 'child_remove', child.id);
  return respond({ ok: true });
}

async function clearChildAi(req, env, user) {
  const body = await readJson(req);
  const child = body && await ownChild(env, user.id, body.childId);
  if (!child) return deny(404, 'child_not_found', '找不到這個孩子檔案。');
  await env.DB.prepare('DELETE FROM child_ai_versions WHERE child_id=?').bind(child.id).run();
  await env.DB.prepare('DELETE FROM child_ai WHERE child_id=?').bind(child.id).run();
  await audit(env, user.id, 'child_ai_clear', child.id);
  return respond({ ok: true });
}

// The parent's "allow my child to use AI" switch. Turning it ON needs the explanation to have been confirmed once
// (for the current wording version); after that it is a plain ON/OFF. OFF is honoured on the very next request,
// because the gate reads this row every time. It never changes the child's non-AI features, and it never opens
// MiNi N. AI by itself (the global switch and the safety checks are separate).
// Append-only history: guardian, child, state, time, explanation version and safety policy version.
async function allowEvent(env, userId, childId, allowed, t) {
  await env.DB.prepare('INSERT INTO child_ai_allow_events(guardian_user_id,child_id,allowed,explanation_version,safety_policy_version,created_at) VALUES(?,?,?,?,?,?)')
    .bind(userId, childId, allowed, AI_ALLOW_VERSION, SAFETY_POLICY_VERSION, t).run();
}

async function setAiAllow(req, env, user) {
  const body = await readJson(req);
  const child = body && await ownChild(env, user.id, body.childId);
  if (!child) return deny(404, 'child_not_found', '找不到這個孩子檔案。');
  if (typeof body.allow !== 'boolean') return deny(400, 'bad_request', '資料格式不正確。');
  if (!await limit(env, 'aiallow:' + user.id, 30, 3600)) return deny(429, 'try_later', '操作次數過多，請稍後再試。');
  const t = now();
  try {
    if (!body.allow) {
      await env.DB.prepare('UPDATE child_ai_allow SET allowed=0,updated_at=?,safety_policy_version=? WHERE child_id=? AND guardian_user_id=?')
        .bind(t, SAFETY_POLICY_VERSION, child.id, user.id).run();
      await allowEvent(env, user.id, child.id, 0, t);
      await audit(env, user.id, 'child_ai_allow_off', child.id);
      return respond({ ok: true, aiAllowed: false, aiAvailable: false });
    }
    if (!await hasDeclaration(env, user.id))
      return deny(403, 'declaration_required', '請先勾選監護人聲明。');
    const seen = await env.DB.prepare('SELECT version FROM child_ai_allow WHERE child_id=?').bind(child.id).first();
    const confirmedBefore = !!seen && seen.version === AI_ALLOW_VERSION;
    if (!confirmedBefore && !(body.version === AI_ALLOW_VERSION && body.confirmed === true))
      return deny(400, 'explanation_required', '請先閱讀並確認說明。');
    await env.DB.prepare(
      'INSERT INTO child_ai_allow(child_id,guardian_user_id,version,safety_policy_version,allowed,confirmed_at,updated_at) VALUES(?,?,?,?,1,?,?) ' +
      'ON CONFLICT(child_id) DO UPDATE SET version=?,safety_policy_version=?,allowed=1,updated_at=?,' +
      'confirmed_at=CASE WHEN child_ai_allow.version=? THEN child_ai_allow.confirmed_at ELSE excluded.confirmed_at END'
    ).bind(child.id, user.id, AI_ALLOW_VERSION, SAFETY_POLICY_VERSION, t, t,
      AI_ALLOW_VERSION, SAFETY_POLICY_VERSION, t, AI_ALLOW_VERSION).run();
    await allowEvent(env, user.id, child.id, 1, t);
    await audit(env, user.id, 'child_ai_allow_on', child.id);
    return respond({ ok: true, aiAllowed: true, aiAvailable: false });
  } catch { return deny(503, 'ai_allow_unavailable', 'AI 允許設定尚未啟用。'); }
}

// What the parent may see of a child's AI technical record: time, model, checks, outcome. Never any text.
async function listAiLog(req, env, user) {
  const childId = new URL(req.url).searchParams.get('childId');
  const child = await ownChild(env, user.id, childId);
  if (!child) return deny(404, 'child_not_found', '找不到這個孩子檔案。');
  try {
    const rows = await env.DB.prepare('SELECT id,provider,model,input_check,output_check,outcome,input_level,pii_redacted,created_at FROM child_ai_log WHERE child_id=? ORDER BY id DESC LIMIT 20')
      .bind(child.id).all();
    return respond({ ok: true, entries: (rows.results || []).map(r => ({ id: r.id, provider: r.provider, model: r.model,
      inputCheck: r.input_check, outputCheck: r.output_check, outcome: r.outcome, inputLevel: r.input_level, piiRedacted: r.pii_redacted === 1, at: r.created_at })) });
  } catch { return respond({ ok: true, entries: [] }); }
}

export const REPORT_CATEGORIES = ['inaccurate', 'inappropriate', 'unsafe', 'privacy', 'other'];
const REPORT_NOTE_MAX = 300, REPORT_LIST_MAX = 30;

async function createAiReport(req, env, user) {
  const body = await readJson(req, 2048);
  const child = body && await ownChild(env, user.id, body.childId);
  if (!child) return deny(404, 'child_not_found', '找不到這個孩子檔案。');
  if (!REPORT_CATEGORIES.includes(body.category)) return deny(400, 'invalid_category', '請選擇回報的類型。');
  const note = typeof body.note === 'string' ? body.note.trim() : '';
  if (note.length > REPORT_NOTE_MAX) return deny(400, 'note_too_long', `說明請在 ${REPORT_NOTE_MAX} 字以內。`);
  if (!await limit(env, 'aireport:' + user.id, 10, 3600)) return deny(429, 'try_later', '回報次數過多，請稍後再試。');
  let logId = null;
  try {
    if (body.logId != null) {
      const row = await env.DB.prepare('SELECT id FROM child_ai_log WHERE id=? AND child_id=?').bind(Number(body.logId) | 0, child.id).first();
      if (!row) return deny(404, 'log_not_found', '找不到這筆 AI 使用紀錄。');
      logId = row.id;
    }
    const t = now();
    const r = await env.DB.prepare(
      'INSERT INTO ai_answer_reports(guardian_user_id,child_id,log_id,category,note,status,created_at,updated_at) VALUES(?,?,?,?,?,\'open\',?,?) RETURNING id'
    ).bind(user.id, child.id, logId, body.category, note, t, t).first();
    await audit(env, user.id, 'ai_report', child.id);
    return respond({ ok: true, reportId: r.id });
  } catch { return deny(503, 'reports_unavailable', 'AI 回答回報尚未啟用。'); }
}

async function listAiReports(env, user) {
  try {
    const rows = await env.DB.prepare('SELECT r.id,r.category,r.status,r.created_at,r.log_id,c.nickname FROM ai_answer_reports r ' +
      'LEFT JOIN children c ON c.id=r.child_id WHERE r.guardian_user_id=? ORDER BY r.id DESC LIMIT ?').bind(user.id, REPORT_LIST_MAX).all();
    return respond({ ok: true, reports: (rows.results || []).map(r => ({ id: r.id, category: r.category, status: r.status, at: r.created_at,
      logId: r.log_id, child: r.nickname ?? null })) });
  } catch { return respond({ ok: true, reports: [] }); }
}

async function startCompanion(req, env, user) {
  const body = await readJson(req);
  const child = body && await ownChild(env, user.id, body.childId);
  if (!child) return deny(404, 'child_not_found', '找不到這個孩子檔案。');
  const minutes = cleanMinutes(body.minutes);
  if (!minutes) return deny(400, 'invalid_minutes', '陪同時間只能選 30、45 或 60 分鐘。');
  if (!await hasDeclaration(env, user.id))
    return deny(403, 'declaration_required', '請先勾選監護人聲明。');
  if (!await limit(env, 'start:' + user.id, 10, 3600))
    return deny(429, 'try_later', '產生代碼次數過多，請稍後再試。');
  const t = now();
  // Housekeeping, then at most one live code per child.
  await housekeeping(env);
  await env.DB.prepare('DELETE FROM child_entry_codes WHERE child_id=?').bind(child.id).run();
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = randomDigits(8);
    const hash = await entryCodeHash(env, code);
    try {
      await env.DB.prepare(
        'INSERT INTO child_entry_codes(code_hash,child_id,guardian_user_id,session_minutes,expires_at,created_at) ' +
        'VALUES(?,?,?,?,?,?)'
      ).bind(hash, child.id, user.id, minutes, t + CODE_TTL, t).run();
      await audit(env, user.id, 'companion_start', child.id, minutes);
      // The device is about to be handed to a child: lock the parent area now, so it needs the
      // authenticator (or email code) again. The code in this response is still shown once.
      await env.DB.prepare('DELETE FROM parent_grants WHERE session_hash=?').bind(user.sessionHash).run();
      await env.DB.prepare('DELETE FROM parent_challenges WHERE session_hash=?').bind(user.sessionHash).run();
      return respond({
        ok: true, code, codeExpiresIn: CODE_TTL, sessionMinutes: minutes, locked: true,
        notice: '請陪在孩子身旁，把這組代碼輸入孩子入口。代碼只能用一次。'
      });
    } catch { /* hash collision with another live code: draw again */ }
  }
  return deny(503, 'service_unavailable', '暫時無法產生代碼，請再試一次。');
}

async function endCompanion(req, env, user) {
  const body = await readJson(req);
  const child = body && await ownChild(env, user.id, body.childId);
  if (!child) return deny(404, 'child_not_found', '找不到這個孩子檔案。');
  await revokeChildAccess(env, { childId: child.id });
  await audit(env, user.id, 'companion_end', child.id);
  return respond({ ok: true });
}

export async function handleFamily(req, env, user, pathname) {
  if (pathname === '/api/family/children') return listChildren(env, user);
  if (pathname === '/api/family/audit') return listAudit(env, user);
  if (pathname === '/api/family/children/create') return createChild(req, env, user);
  if (pathname === '/api/family/children/remove') return removeChild(req, env, user);
  if (pathname === '/api/family/children/ai-clear') return clearChildAi(req, env, user);
  if (pathname === '/api/family/children/ai-allow') return setAiAllow(req, env, user);
  if (pathname === '/api/family/ai-log') return listAiLog(req, env, user);
  if (pathname === '/api/family/ai-reports') return listAiReports(env, user);
  if (pathname === '/api/family/ai-reports/create') return createAiReport(req, env, user);
  if (pathname === '/api/family/companion/start') return startCompanion(req, env, user);
  if (pathname === '/api/family/companion/end') return endCompanion(req, env, user);
  return deny(404, 'unknown_endpoint', '找不到 API。');
}

