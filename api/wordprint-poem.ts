import {
  AI_POEM_LIMITS,
  AI_POEM_MODEL,
  AI_POEM_OUTPUT_SCHEMA,
  AI_POEM_SYSTEM_PROMPT,
  buildPoemUserPrompt,
  validateIndexedWords,
  validatePoemPayload,
  type FoundPoemResponse,
  type IndexedWord,
  type PoemUsage,
} from '../src/engine/wordprintPoem.js';

declare const process: { env?: Record<string, string | undefined> };

const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';
const ANTHROPIC_VERSION = '2026-10-21';
const ANTHROPIC_TIMEOUT_MS = 25_000;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX_REQUESTS = 6;
const GLOBAL_WINDOW_MS = 60 * 60 * 1000;
const GLOBAL_MAX_REQUESTS = 120;
const MAX_IN_FLIGHT = 4;
const DEDUPE_TTL_MS = 2 * 60 * 1000;

export interface PoemApiRequest {
  method?: string;
  headers?: Record<string, string | string[] | undefined>;
  body?: unknown;
  socket?: { remoteAddress?: string };
  [Symbol.asyncIterator]?: () => AsyncIterator<Uint8Array | string>;
}

export interface PoemApiResponse {
  statusCode: number;
  setHeader(name: string, value: string | number | readonly string[]): unknown;
  end(body?: string | Uint8Array): unknown;
}

interface AnthropicResponse {
  model?: string;
  stop_reason?: string;
  content?: { type?: string; text?: string }[];
  usage?: { input_tokens?: number; output_tokens?: number };
}

class ApiError extends Error {
  status: number;
  code: string;
  retryAfter?: number;

  constructor(status: number, code: string, message: string, retryAfter?: number) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

const rateBuckets = new Map<string, number[]>();
let globalHits: number[] = [];
const inFlight = new Map<string, Promise<FoundPoemResponse>>();
const responseCache = new Map<string, { expires: number; value: FoundPoemResponse }>();

function hashText(value: string): string {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function header(req: PoemApiRequest, name: string): string {
  const raw = req.headers?.[name] ?? req.headers?.[name.toLowerCase()];
  if (Array.isArray(raw)) return raw[0] ?? '';
  return raw ?? '';
}

function clientIp(req: PoemApiRequest): string {
  const forwarded = header(req, 'x-forwarded-for').split(',')[0]?.trim();
  return forwarded || header(req, 'x-real-ip') || req.socket?.remoteAddress || 'unknown';
}

function isSameOrigin(req: PoemApiRequest): boolean {
  const origin = header(req, 'origin');
  if (!origin) return true;
  const host = header(req, 'x-forwarded-host') || header(req, 'host');
  if (!host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

function pruneWindow(hits: number[], windowMs: number, now: number): number[] {
  return hits.filter((hit) => now - hit < windowMs);
}

function checkRateLimit(ip: string, now: number): void {
  const ipKey = hashText(ip);
  const recent = pruneWindow(rateBuckets.get(ipKey) ?? [], RATE_WINDOW_MS, now);
  if (recent.length >= RATE_MAX_REQUESTS) {
    const retryAfter = Math.max(1, Math.ceil((RATE_WINDOW_MS - (now - recent[0])) / 1000));
    rateBuckets.set(ipKey, recent);
    throw new ApiError(
      429,
      'rate_limited',
      'Too many poem requests from this connection. Please wait a few minutes and try again.',
      retryAfter,
    );
  }
  recent.push(now);
  rateBuckets.set(ipKey, recent);
  if (rateBuckets.size > 5000) {
    const first = rateBuckets.keys().next().value;
    if (first !== undefined) rateBuckets.delete(first);
  }

  globalHits = pruneWindow(globalHits, GLOBAL_WINDOW_MS, now);
  if (globalHits.length >= GLOBAL_MAX_REQUESTS) {
    throw new ApiError(
      429,
      'service_busy',
      'AI poem discovery is receiving too many requests right now. Please try again later.',
      300,
    );
  }
  globalHits.push(now);
}

async function readJsonBody(req: PoemApiRequest): Promise<unknown> {
  if (req.body !== undefined) {
    if (typeof req.body === 'string') {
      if (req.body.length > AI_POEM_LIMITS.maxRequestBytes) {
        throw new ApiError(413, 'payload_too_large', 'Request body is too large.');
      }
      try {
        return JSON.parse(req.body);
      } catch {
        throw new ApiError(400, 'invalid_json', 'Request body must be valid JSON.');
      }
    }
    if (typeof req.body === 'object' && req.body !== null) return req.body;
    throw new ApiError(400, 'invalid_body', 'Request body must be a JSON object.');
  }

  const iterator = req[Symbol.asyncIterator];
  if (!iterator) throw new ApiError(400, 'missing_body', 'Request body is required.');
  const chunks: Uint8Array[] = [];
  let total = 0;
  for await (const chunk of req as AsyncIterable<Uint8Array | string>) {
    const bytes = typeof chunk === 'string' ? new TextEncoder().encode(chunk) : chunk;
    total += bytes.byteLength;
    if (total > AI_POEM_LIMITS.maxRequestBytes) {
      throw new ApiError(413, 'payload_too_large', 'Request body is too large.');
    }
    chunks.push(bytes);
  }
  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder().decode(combined));
  } catch {
    throw new ApiError(400, 'invalid_json', 'Request body must be valid JSON.');
  }
}

function sendJson(
  res: PoemApiResponse,
  status: number,
  payload: unknown,
  extraHeaders: Record<string, string> = {},
): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  for (const [key, value] of Object.entries(extraHeaders)) res.setHeader(key, value);
  res.end(JSON.stringify(payload));
}

function parseUsage(raw: AnthropicResponse['usage']): PoemUsage | undefined {
  if (!raw) return undefined;
  const input = Number.isFinite(raw.input_tokens) ? Number(raw.input_tokens) : 0;
  const output = Number.isFinite(raw.output_tokens) ? Number(raw.output_tokens) : 0;
  return { input_tokens: input, output_tokens: output };
}

export async function generateFoundPoems(
  words: IndexedWord[],
  apiKey: string,
): Promise<FoundPoemResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ANTHROPIC_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(ANTHROPIC_URL, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': ANTHROPIC_VERSION,
      },
      body: JSON.stringify({
        model: AI_POEM_MODEL,
        max_tokens: 8192,
        system: AI_POEM_SYSTEM_PROMPT,
        messages: [{ role: 'user', content: buildPoemUserPrompt(words) }],
        output_config: {
          format: { type: 'json_schema', schema: AI_POEM_OUTPUT_SCHEMA },
        },
      }),
      signal: controller.signal,
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new ApiError(504, 'timeout', 'AI poem discovery took too long. Please try again.');
    }
    throw new ApiError(502, 'upstream_unavailable', 'Could not reach Anthropic. Please try again.');
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    if (response.status === 429) {
      throw new ApiError(
        429,
        'upstream_rate_limited',
        'AI poem discovery is busy right now. Please try again shortly.',
        30,
      );
    }
    if (response.status === 401 || response.status === 403) {
      throw new ApiError(
        503,
        'not_configured',
        'AI poem discovery is not configured correctly on this deployment.',
      );
    }
    throw new ApiError(502, 'upstream_error', 'Anthropic could not complete the poem request.');
  }

  let data: AnthropicResponse;
  try {
    data = (await response.json()) as AnthropicResponse;
  } catch {
    throw new ApiError(502, 'invalid_upstream_json', 'Anthropic returned an unreadable response.');
  }
  if (data.stop_reason === 'max_tokens') {
    throw new ApiError(502, 'truncated', 'The poem response was truncated. Please try again.');
  }
  if (data.stop_reason === 'refusal') {
    throw new ApiError(502, 'refused', 'Anthropic could not find a poem for this passage.');
  }
  const textBlock = data.content?.find(
    (block) => block.type === 'text' && typeof block.text === 'string',
  );
  if (!textBlock?.text) {
    throw new ApiError(502, 'empty_response', 'Anthropic returned no poem response.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(textBlock.text);
  } catch {
    throw new ApiError(502, 'invalid_poem_json', 'The poem response could not be parsed.');
  }
  const validated = validatePoemPayload(parsed, words);
  if (!validated.ok) {
    throw new ApiError(502, 'invalid_poem_selection', `The poem response failed validation: ${validated.error}`);
  }
  return {
    poems: validated.value,
    model: data.model || AI_POEM_MODEL,
    usage: parseUsage(data.usage),
  };
}

function errorBody(code: string, message: string): { error: { code: string; message: string } } {
  return { error: { code, message } };
}

export default async function handler(
  req: PoemApiRequest,
  res: PoemApiResponse,
): Promise<void> {
  try {
    if (req.method !== 'POST') {
      sendJson(res, 405, errorBody('method_not_allowed', 'Use POST for AI poem discovery.'), {
        Allow: 'POST',
      });
      return;
    }
    if (!isSameOrigin(req)) {
      sendJson(res, 403, errorBody('forbidden_origin', 'Cross-origin poem requests are not allowed.'));
      return;
    }

    const apiKey = process.env?.ANTHROPIC_API_KEY?.trim();
    if (!apiKey) {
      sendJson(
        res,
        503,
        errorBody(
          'not_configured',
          'AI poem discovery is not configured on this deployment yet. You can still write a poem by hand.',
        ),
      );
      return;
    }

    const body = await readJsonBody(req);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new ApiError(400, 'invalid_body', 'Request body must be a JSON object with a words array.');
    }
    const validated = validateIndexedWords((body as { words?: unknown }).words);
    if (!validated.ok) throw new ApiError(400, 'invalid_words', validated.error);
    const words = validated.value;

    const ip = clientIp(req);
    const dedupeKey = `${hashText(ip)}:${hashText(words.map((word) => word.w).join('\u0001'))}`;
    const now = Date.now();

    const cached = responseCache.get(dedupeKey);
    if (cached && cached.expires > now) {
      sendJson(res, 200, cached.value);
      return;
    }
    if (cached) responseCache.delete(dedupeKey);

    const existing = inFlight.get(dedupeKey);
    if (existing) {
      sendJson(res, 200, await existing);
      return;
    }
    if (inFlight.size >= MAX_IN_FLIGHT) {
      throw new ApiError(
        429,
        'service_busy',
        'AI poem discovery is busy right now. Please try again shortly.',
        10,
      );
    }

    checkRateLimit(ip, now);

    const pending = generateFoundPoems(words, apiKey);
    inFlight.set(dedupeKey, pending);
    try {
      const result = await pending;
      responseCache.set(dedupeKey, { expires: now + DEDUPE_TTL_MS, value: result });
      if (responseCache.size > 500) {
        const first = responseCache.keys().next().value;
        if (first !== undefined) responseCache.delete(first);
      }
      sendJson(res, 200, result);
    } finally {
      inFlight.delete(dedupeKey);
    }
  } catch (error) {
    if (error instanceof ApiError) {
      const headers: Record<string, string> = {};
      if (error.retryAfter !== undefined) headers['Retry-After'] = String(error.retryAfter);
      sendJson(res, error.status, errorBody(error.code, error.message), headers);
      return;
    }
    sendJson(
      res,
      500,
      errorBody('internal_error', 'AI poem discovery failed unexpectedly. Please try again.'),
    );
  }
}
