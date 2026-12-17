/**
 * Same-room short context. The browser keeps the recent turns of the CURRENT chat and sends them with each message;
 * the server validates, caps and forgets them. Nothing is stored, nothing carries across chats.
 */
export const MAX_TURNS = 6;            // 6 question/answer pairs at most
export const MAX_MESSAGE_CHARS = 800;
export const CONTEXT_TOKEN_CAP = 2400; // pessimistic estimate (2 tokens per character), about 1,200 characters

/** Returns { ok, messages } (validated, newest-fitting, starts with a user turn) or { ok:false }. */
export function buildContext(history) {
  if (history === undefined || history === null) return { ok: true, messages: [], dropped: 0 };
  if (!Array.isArray(history) || history.length > MAX_TURNS * 2 + 4) return { ok: false };
  const msgs = [];
  for (const m of history) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant') || typeof m.content !== 'string') return { ok: false };
    const content = m.content.trim();
    if (!content || content.length > MAX_MESSAGE_CHARS) return { ok: false };
    if (msgs.length && msgs.at(-1).role === m.role) return { ok: false }; // strict alternation
    msgs.push({ role: m.role, content });
  }
  if (msgs.length % 2 !== 0 || (msgs.length && msgs[0].role !== 'user')) return { ok: false }; // whole pairs only
  // Keep the newest whole pairs that fit both the turn limit and the token cap.
  const kept = []; let tokens = 0;
  for (let i = msgs.length - 2; i >= 0 && kept.length < MAX_TURNS * 2; i -= 2) {
    const pairTokens = (msgs[i].content.length + msgs[i + 1].content.length) * 2;
    if (tokens + pairTokens > CONTEXT_TOKEN_CAP) break;
    tokens += pairTokens; kept.unshift(msgs[i], msgs[i + 1]);
  }
  return { ok: true, messages: kept, dropped: msgs.length - kept.length };
}
