// "Ask about this question" inside a LUÉN unit: the child presses one of three fixed buttons, there is no free text.
// The question is looked up on the server by id, so nothing the child sends ever reaches the model.
// Not wired to any route, mock model only, and childAiDecision still has the global switch locked OFF.
import { checkOutput, normalize, FALLBACK_REPLY, ERROR_REPLY } from './child_safety.js';
import { childAiDecision, logChildAi } from './child_ai_gate.js';

export const ASKS = {
  why: '孩子想知道正確答案為什麼是對的。用兩三句話說明理由。',
  hint: '孩子想要提示。只給一個思考方向，不可以說出答案，也不可以說是哪一個選項。',
  retell: '孩子看不懂題目。用更簡單的話重說一次題目在問什麼，不可以說出答案。',
};
const BASE = '你是 LUÉN，陪國小孩子學習的小 AI。只談下面這一題和它的單元，不聊別的。用簡單、溫和的中文，句子短。' +
  '不要詢問任何個人資料，不要提供網址。';

// A hint or a retelling must not contain the correct option (unless the question itself already says it).
export function leaksAnswer(reply, q) {
  const answer = normalize(String(q.options[q.answerIndex] ?? '')).compact;
  return !!answer && !normalize(String(q.prompt)).compact.includes(answer) && normalize(String(reply)).compact.includes(answer);
}

export async function runUnitAsk(env, { childId, questionId, ask, getQuestion, callModel, globalOn, provider = 'mock', model = 'mock' }) {
  if (!Object.hasOwn(ASKS, ask)) return { ok: false, reason: 'bad_ask', reply: FALLBACK_REPLY };
  const q = await getQuestion(String(questionId));
  if (!q) return { ok: false, reason: 'unknown_question', reply: FALLBACK_REPLY };
  const gate = await childAiDecision(env, childId, { ...(globalOn === undefined ? {} : { globalOn }), safetyOk: true });
  if (!gate.allowed) return { ok: false, reason: gate.reason, reply: ERROR_REPLY };
  const user = `單元：${q.unit}\n題目：${q.prompt}\n選項：${q.options.join('／')}\n正確答案：${q.options[q.answerIndex]}\n解析：${q.why}`;
  const rec = { childId, provider, model, inputLevel: 1, inputCheck: 'pass', outputCheck: 'na', outcome: 'error' };
  let out;
  try { out = await callModel({ system: BASE + '\n' + ASKS[ask], user }); }
  catch { await logChildAi(env, rec); return { ok: false, reason: 'model_error', reply: ERROR_REPLY }; }
  let chk = checkOutput(out && out.text);
  if (chk.ok && ask !== 'why' && leaksAnswer(chk.text, q)) chk = { ok: false, text: FALLBACK_REPLY, check: 'blocked' };
  await logChildAi(env, { ...rec, outputCheck: chk.check, outcome: chk.ok ? 'ok' : 'blocked_output',
    inputTokens: out && out.inputTokens, outputTokens: out && out.outputTokens });
  return { ok: chk.ok, reason: chk.ok ? 'ok' : 'blocked_output', reply: chk.text };
}
