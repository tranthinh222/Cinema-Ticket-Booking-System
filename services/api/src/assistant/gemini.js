import { HttpError } from '../errors/httpError.js';

const API_BASE = 'https://generativelanguage.googleapis.com/v1beta';

// Fast "Flash-Lite" models answer in about 2 s on the free tier; the second entry is a
// fallback for when Google retires or overloads the first.
export const DEFAULT_GEMINI_MODELS = Object.freeze(['gemini-3.5-flash-lite', 'gemini-flash-lite-latest']);

/** Reads GEMINI_MODEL as one model or a comma-separated fallback list. */
export function parseGeminiModels(value) {
  const models = String(value ?? '').split(',').map((model) => model.trim()).filter(Boolean);
  return models.length ? models : [...DEFAULT_GEMINI_MODELS];
}

// Worth trying the next model: missing/retired model, quota, overload, server error, network.
const RETRYABLE_STATUS = new Set([404, 429, 500, 502, 503, 504]);

const errors = {
  busy: () => new HttpError(503, 'Trợ lý đang quá tải, vui lòng thử lại sau ít phút.', {
    code: 'ASSISTANT_BUSY', headers: { 'Retry-After': '60' },
  }),
  timeout: () => new HttpError(504, 'Trợ lý phản hồi quá lâu, vui lòng thử lại.', { code: 'ASSISTANT_TIMEOUT' }),
  network: () => new HttpError(502, 'Không kết nối được trợ lý ảo, vui lòng thử lại sau.', { code: 'ASSISTANT_UPSTREAM_ERROR' }),
  upstream: () => new HttpError(502, 'Trợ lý ảo đang gặp sự cố, vui lòng thử lại sau.', { code: 'ASSISTANT_UPSTREAM_ERROR' }),
};

const FALLBACK_REPLY = 'Xin lỗi, mình chưa trả lời được câu này. Bạn có thể hỏi về phim, lịch chiếu, giá vé hoặc chính sách hủy vé của StarReel.';

/**
 * Minimal Gemini client over the public REST API (no SDK dependency).
 * The key travels only in the x-goog-api-key header from this server, never to the browser.
 * Models are tried in order until one answers.
 */
export function createGeminiClient({
  apiKey,
  models = DEFAULT_GEMINI_MODELS,
  fetchImpl = globalThis.fetch,
  timeoutMs = 12_000,
  maxOutputTokens = 800,
} = {}) {
  if (!apiKey) throw new TypeError('createGeminiClient needs an apiKey');
  const list = Array.isArray(models) ? models : [models];
  if (!list.length) throw new TypeError('createGeminiClient needs at least one model');
  for (const model of list) {
    if (!/^[a-z0-9.-]+$/i.test(model)) throw new TypeError(`Invalid Gemini model name: ${model}`);
  }

  async function attempt(model, body) {
    let response;
    try {
      response = await fetchImpl(`${API_BASE}/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
        body,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
      return { retry: true, status: timedOut ? 'timeout' : 'network', error: timedOut ? errors.timeout() : errors.network() };
    }
    if (!response.ok) {
      // The upstream body can echo request details, so it is never forwarded to the client.
      const error = [429, 503].includes(response.status) ? errors.busy() : errors.upstream();
      return { retry: RETRYABLE_STATUS.has(response.status), status: response.status, error };
    }
    try {
      const data = await response.json();
      const parts = data?.candidates?.[0]?.content?.parts;
      const text = Array.isArray(parts)
        ? parts.map((part) => (typeof part?.text === 'string' ? part.text : '')).join('').trim()
        : '';
      // An empty text means the provider's safety filters blocked the answer.
      return { text: text || FALLBACK_REPLY };
    } catch {
      return { retry: true, status: 'invalid-json', error: errors.upstream() };
    }
  }

  return async function generate({ system, messages, log }) {
    const body = JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: messages.map(({ role, content }) => ({
        role: role === 'assistant' ? 'model' : 'user',
        parts: [{ text: content }],
      })),
      generationConfig: { maxOutputTokens, temperature: 0.4 },
    });
    let failure;
    for (const model of list) {
      const result = await attempt(model, body);
      if (result.text !== undefined) return result.text;
      failure = result;
      log?.warn?.({ model, upstreamStatus: result.status }, 'gemini model failed');
      if (!result.retry) break;
    }
    throw failure.error;
  };
}
