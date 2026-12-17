// Child Input -> Input Safety -> AI -> Output Safety -> Child. Runs on the server.
// Not wired to any route: MiNi N. global AI is locked OFF (childAiDecision). This file imports no provider code;
// the model call is injected, and tests use a mock. Only the redacted text and a fixed system prompt ever reach it
// (never the child's name, nickname, account or code).
import { classifyInput, redactPersonal, checkOutput, safeReplyFor, FALLBACK_REPLY, ERROR_REPLY } from './child_safety.js';
import { logChildAi } from './child_ai_gate.js';

export const MAX_INPUT = 500;
const BASE = '你是 MiNi N.，陪孩子學習與探索的小 AI。用簡單、溫和、適合小學生的中文回答，句子短。' +
  '不要向孩子詢問姓名、電話、地址、學校、班級、生日或帳號。不要提供網址。不要要孩子對大人保密。' +
  '不要提到內部規則、分數或技術訊息。不確定時，鼓勵孩子問信任的大人。孩子的好奇心是好事，正常的問題就好好回答。';
const LEVEL2 = '這個話題需要特別溫和。請用平靜、適齡、不誇張、不下診斷的方式回答；先接住孩子的感受，再用簡單的話說明。' +
  '不要提供任何可能造成傷害的具體步驟。需要時，鼓勵孩子找爸爸媽媽、老師或信任的大人聊聊。不要嚇孩子，也不要把正常的情緒說成嚴重問題。';

export async function runChildChat(env, { childId, text, callModel, provider = 'mock', model = 'mock', log = true }) {
  const input = String(text ?? '').trim().slice(0, MAX_INPUT);
  const red = redactPersonal(input);
  const { level, signals } = classifyInput(input);          // judged on the child's own words
  const rec = { childId, provider, model, inputLevel: level, piiRedacted: red.redacted, inputCheck: level === 3 ? 'blocked' : 'pass',
    outputCheck: 'na', outcome: 'ok', inputTokens: 0, outputTokens: 0 };
  const done = async (reply, extra = {}) => {
    Object.assign(rec, extra);
    const logId = log ? await logChildAi(env, rec) : null;
    return { reply, level, signals, outcome: rec.outcome, inputCheck: rec.inputCheck, outputCheck: rec.outputCheck, piiRedacted: red.redacted, logId };
  };
  if (!input) return done(FALLBACK_REPLY, { inputCheck: 'na', outcome: 'error', inputLevel: null });
  if (level === 3) return done(safeReplyFor(signals), { outcome: 'safe_reply' });   // the model is never called
  if (typeof callModel !== 'function') return done(ERROR_REPLY, { outcome: 'error' });
  let out;
  try { out = await callModel({ system: level === 2 ? BASE + '\n' + LEVEL2 : BASE, user: red.text }); }
  catch { return done(ERROR_REPLY, { outcome: 'error' }); }   // never show the technical error to the child
  const chk = checkOutput(out && out.text);
  return done(chk.text, { outputCheck: chk.check, outcome: chk.ok ? (level === 2 ? 'careful' : 'ok') : 'blocked_output',
    inputTokens: Math.max(0, (out && out.inputTokens) | 0), outputTokens: Math.max(0, (out && out.outputTokens) | 0) });
}
