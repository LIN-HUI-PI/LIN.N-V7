/**
 * NELUUN V9.6 AI Gateway: one interface for every model vendor.
 * Keys come only from Worker Secrets (env). Nothing here ever returns a key.
 * A model can only be switched on when its price is marked verified, so cost is always computable.
 */
export const PROVIDERS = ['mock', 'openai', 'anthropic', 'gemini'];
const KEY_NAME = { openai: 'OPENAI_API_KEY', anthropic: 'ANTHROPIC_API_KEY', gemini: 'GEMINI_API_KEY' };

// USD per 1,000,000 tokens. verified=true means the figure was read from the vendor's own page
// (date in `checked`). Unverified models are listed so they can be tested, but cannot be enabled.
export const PRICE_TABLE = {
  'mock/mock': { in: 0, out: 0, verified: true, checked: '2026-12-17' },
  'anthropic/claude-haiku-5-5': { in: 0.10, out: 0.50, verified: true, checked: '2026-12-17' },
  'anthropic/claude-sonnet-5-5': { in: 2, out: 10, verified: true, checked: '2026-12-17' },
  'openai/gpt-6-luna': { in: null, out: null, verified: false },
  'gemini/gemini-3.5-flash-lite': { in: 0.30, out: 2.50, verified: false },
};
export const priceOf = (provider, model) => PRICE_TABLE[`${provider}/${model}`] || null;
export const modelsFor = provider => Object.keys(PRICE_TABLE)
  .filter(k => k.startsWith(provider + '/')).map(k => k.slice(provider.length + 1));
export const modelUsable = (provider, model) => {
  const p = priceOf(provider, model);
  return !!p && p.verified === true && Number.isFinite(p.in) && Number.isFinite(p.out);
};
export const hasKey = (env, provider) => provider === 'mock' || !!env[KEY_NAME[provider]];
// USD per 1M tokens equals micro-USD per token, so the arithmetic stays in integers.
export const costMicro = (provider, model, inputTokens, outputTokens) => {
  const p = priceOf(provider, model);
  if (!modelUsable(provider, model)) return 0;
  return Math.ceil(inputTokens * p.in + outputTokens * p.out);
};
// Deliberately pessimistic (Chinese can reach about 2 tokens per character) so a reservation never undershoots.
export const estimateInputTokens = (system, messages) =>
  Math.ceil((String(system).length + messages.reduce((n, m) => n + String(m.content).length, 0)) * 2) + 50;

async function post(fetchImpl, url, headers, body, signal) {
  const res = await fetchImpl(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body), signal });
  if (!res.ok) throw Object.assign(Error('upstream_' + res.status), { status: res.status });
  return res.json();
}
const adapters = {
  async mock({ messages }) {
    const last = String(messages.at(-1)?.content || '');
    const text = `［模擬回答，未連線任何 AI］${last.slice(0, 60)}`;
    return { text, inputTokens: messages.reduce((n, m) => n + String(m.content).length, 0), outputTokens: text.length };
  },
  async openai({ env, model, system, messages, maxOutputTokens, signal, fetchImpl }) {
    const data = await post(fetchImpl, 'https://api.openai.com/v1/responses',
      { Authorization: `Bearer ${env.OPENAI_API_KEY}` },
      { model, reasoning: { effort: 'none' }, input: [{ role: 'system', content: system }, ...messages],
        max_output_tokens: maxOutputTokens, store: false }, signal);
    const text = (data.output || []).flatMap(x => x.content || [])
      .filter(x => x.type === 'output_text').map(x => x.text).join('\n').trim() || data.output_text || '';
    return { text, inputTokens: data.usage?.input_tokens ?? null, outputTokens: data.usage?.output_tokens ?? null };
  },
  async anthropic({ env, model, system, messages, maxOutputTokens, signal, fetchImpl }) {
    const data = await post(fetchImpl, 'https://api.anthropic.com/v1/messages',
      { 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
      { model, max_tokens: maxOutputTokens, system, messages }, signal);
    const text = (data.content || []).filter(x => x.type === 'text').map(x => x.text).join('\n').trim();
    return { text, inputTokens: data.usage?.input_tokens ?? null, outputTokens: data.usage?.output_tokens ?? null };
  },
  async gemini({ env, model, system, messages, maxOutputTokens, signal, fetchImpl }) {
    const data = await post(fetchImpl,
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      { 'x-goog-api-key': env.GEMINI_API_KEY },
      { systemInstruction: { parts: [{ text: system }] },
        contents: messages.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })),
        generationConfig: { maxOutputTokens } }, signal);
    const text = (data.candidates?.[0]?.content?.parts || []).map(x => x.text || '').join('\n').trim();
    return { text, inputTokens: data.usageMetadata?.promptTokenCount ?? null,
      outputTokens: data.usageMetadata?.candidatesTokenCount ?? null };
  },
};
/** Returns { text, inputTokens, outputTokens }. Token counts fall back to the reservation estimate when a vendor omits them. */
export async function callModel({ provider, model, env, system, messages, maxOutputTokens = 320, signal, fetchImpl = fetch }) {
  if (!adapters[provider]) throw Error('unknown_provider');
  if (!hasKey(env, provider)) throw Error('missing_key');
  const r = await adapters[provider]({ env, model, system, messages, maxOutputTokens, signal, fetchImpl });
  return {
    text: r.text,
    inputTokens: Number.isFinite(r.inputTokens) ? r.inputTokens : estimateInputTokens(system, messages),
    outputTokens: Number.isFinite(r.outputTokens) ? r.outputTokens : maxOutputTokens,
  };
}
