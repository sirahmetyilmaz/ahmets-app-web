const json = (data, init = {}) => {
  const headers = new Headers(init.headers || {});
  headers.set('Content-Type', 'application/json; charset=utf-8');
  // Live data (weather, rates, AI replies): never serve a cached copy.
  if (!headers.has('Cache-Control')) headers.set('Cache-Control', 'no-store');
  return new Response(JSON.stringify(data), { ...init, headers });
};

// Lowest-tier TCMB maximums in effect from 2026-12-01; only sent when the TCMB table cannot be read.
const DEFAULT_CREDIT_CARD_RATES = {
  monthlyContractRate: 3.08,
  monthlyDelayRate: 3.38,
  monthlyCashAdvanceRate: 4.08,
};

const TCMB_CARD_RATES_URL = 'https://www.tcmb.gov.tr/wps/wcm/connect/TR/TCMB+TR/Main+Menu/Istatistikler/Bankacilik+Verileri/Kredi_Karti_Islemlerinde_Uygulanacak_Azami_Faiz_Oranlari';
const FIREBASE_JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
let firebaseCertCache = {
  expiresAt: 0,
  certs: {},
};
const verifiedAuthPayloads = new WeakMap();
const MAX_AI_MESSAGES = 20;
const MAX_AI_MESSAGE_CHARS = 8000;
const MAX_AI_TOTAL_CHARS = 30000;
const MAX_AI_BODY_BYTES = 65536;
const MAX_DEEPL_BODY_BYTES = 65536;
const MAX_DEEPL_TEXTS = 50;
// Only the public Turkish holidays calendar is used by the apps; the key is not a generic proxy.
const ALLOWED_CALENDAR_IDS = new Set(['tr.turkish#holiday@group.v.calendar.google.com']);

const getAllowedOrigins = (env) => {
  const values = [
    String(env.ALLOWED_ORIGIN || ''),
    String(env.ALLOWED_ORIGINS || ''),
  ].flatMap((value) => value.split(','));
  return values.map((value) => value.trim()).filter(Boolean);
};

const getPrimaryAllowedOrigin = (env) => getAllowedOrigins(env)[0] || 'https://example.com';

const isAllowedOriginValue = (value, allowedOrigins) => allowedOrigins.some((allowedOrigin) => (
  value === allowedOrigin || value.startsWith(`${allowedOrigin}/`)
));

const buildCorsHeaders = (origin, env) => {
  const headers = new Headers();
  const allowedOrigins = getAllowedOrigins(env);
  if (origin && allowedOrigins.includes(origin)) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Vary', 'Origin');
  }
  headers.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  return headers;
};

const decodeBase64Url = (value) => {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=');
  return atob(padded);
};

const decodeBase64UrlJson = (value) => JSON.parse(decodeBase64Url(value));

const toUint8Array = (value) => {
  const bytes = new Uint8Array(value.length);
  for (let index = 0; index < value.length; index += 1) {
    bytes[index] = value.charCodeAt(index);
  }
  return bytes;
};

const parseJwt = (token) => {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('JWT formatı geçersiz.');
  const [encodedHeader, encodedPayload, encodedSignature] = parts;
  return {
    header: decodeBase64UrlJson(encodedHeader),
    payload: decodeBase64UrlJson(encodedPayload),
    signature: toUint8Array(decodeBase64Url(encodedSignature)),
    signedData: new TextEncoder().encode(`${encodedHeader}.${encodedPayload}`),
  };
};

const getFirebaseProjectId = (env) => String(env.FIREBASE_PROJECT_ID || '').trim();

const getFirebaseCerts = async () => {
  if (firebaseCertCache.expiresAt > Date.now()) {
    return firebaseCertCache.certs;
  }
  const response = await fetch(FIREBASE_JWKS_URL, { cf: { cacheTtl: 3600, cacheEverything: true } });
  if (!response.ok) {
    throw new Error('Firebase sertifikalari alinamadi.');
  }
  const payload = await response.json();
  const certs = Array.isArray(payload?.keys)
    ? payload.keys.reduce((acc, key) => {
        if (key?.kid) acc[key.kid] = key;
        return acc;
      }, {})
    : {};
  const cacheControl = String(response.headers.get('cache-control') || '');
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSeconds = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  firebaseCertCache = {
    expiresAt: Date.now() + (maxAgeSeconds * 1000),
    certs: certs && typeof certs === 'object' ? certs : {},
  };
  return firebaseCertCache.certs;
};

const verifyFirebaseToken = async (token, env) => {
  const projectId = getFirebaseProjectId(env);
  if (!projectId) {
    throw new Error('Firebase project ID eksik.');
  }

  const { header, payload, signature, signedData } = parseJwt(token);
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('JWT algoritmasi veya kid alani gecersiz.');
  }

  const certs = await getFirebaseCerts();
  const jwk = certs[header.kid];
  if (!jwk) {
    throw new Error('JWT imza sertifikasi bulunamadi.');
  }

  const publicKey = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );

  const isValidSignature = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', publicKey, signature, signedData);
  if (!isValidSignature) {
    throw new Error('JWT imzasi dogrulanamadi.');
  }

  const now = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${projectId}`;
  if (payload.iss !== expectedIssuer || payload.aud !== projectId) {
    throw new Error('JWT issuer veya audience gecersiz.');
  }
  if (!payload.sub || typeof payload.sub !== 'string') {
    throw new Error('JWT subject alani eksik.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= now) {
    throw new Error('JWT suresi dolmus.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > now + 300) {
    throw new Error('JWT iat degeri gecersiz.');
  }

  return payload;
};

const ensureFirebaseAuth = async (request, env) => {
  const authHeader = String(request.headers.get('Authorization') || '');
  if (!authHeader.startsWith('Bearer ')) {
    return withCors(json({ message: 'Oturum gerekli.' }, { status: 401 }), request, env);
  }

  try {
    const payload = await verifyFirebaseToken(authHeader.slice('Bearer '.length).trim(), env);
    verifiedAuthPayloads.set(request, payload);
    return null;
  } catch (error) {
    // Details (expired, bad signature, wrong audience…) go to the logs only, not to the client.
    console.warn('Firebase token rejected:', (error && error.message) || String(error));
    return withCors(json({ message: 'Oturum doğrulanamadı.' }, { status: 401 }), request, env);
  }
};

/**
 * Per-user limit plus an all-users ceiling (GLOBAL_<binding>): signing up many accounts cannot
 * get around the per-user limit and drain the shared API quotas.
 */
const ensureRateLimit = async (request, env, bindingName, scope) => {
  const limiter = env[bindingName];
  if (limiter && typeof limiter.limit === 'function') {
    const payload = verifiedAuthPayloads.get(request);
    const userId = typeof payload?.sub === 'string' ? payload.sub : 'unknown';
    const result = await limiter.limit({ key: `${scope}:${userId}` });
    if (!result.success) {
      return withCors(json({ message: 'Çok fazla istek gönderildi. Lütfen biraz bekleyip tekrar dene.' }, { status: 429 }), request, env);
    }
  }
  const globalLimiter = env[`GLOBAL_${bindingName}`];
  if (globalLimiter && typeof globalLimiter.limit === 'function') {
    const result = await globalLimiter.limit({ key: `global:${scope}` });
    if (!result.success) {
      return withCors(json({ message: 'Servis şu an çok yoğun. Lütfen biraz sonra tekrar dene.', code: 'global_rate_limited' }, { status: 429 }), request, env);
    }
  }
  return null;
};

/** REQUIRE_EMAIL_VERIFIED=1: only accounts with a verified e-mail may use the paid upstream APIs. */
const ensureEmailVerified = (request, env) => {
  if (String(env.REQUIRE_EMAIL_VERIFIED || '').trim() !== '1') return null;
  const payload = verifiedAuthPayloads.get(request);
  if (payload && payload.email_verified === true) return null;
  return withCors(json({
    message: 'Bu özellik için e-posta adresini doğrulaman gerekiyor. Hesap menüsünden doğrulama e-postası gönderebilirsin.',
    code: 'email_not_verified',
  }, { status: 403 }), request, env);
};

const ensureAuthorized = async (request, env) => {
  const hasBrowserOrigin = Boolean(request.headers.get('Origin') || request.headers.get('Referer'));
  if (hasBrowserOrigin) {
    const originError = ensureOrigin(request, env);
    if (originError) return originError;
  }
  const authError = await ensureFirebaseAuth(request, env);
  if (authError) return authError;
  const verifyError = ensureEmailVerified(request, env);
  if (verifyError) return verifyError;
  return ensureRateLimit(request, env, 'API_RATE_LIMITER', new URL(request.url).pathname);
};

const isOriginAllowed = (request, env) => {
  const allowedOrigins = getAllowedOrigins(env);
  if (!allowedOrigins.length) return false;
  const origin = request.headers.get('Origin') || '';
  const referer = request.headers.get('Referer') || '';
  if (origin && allowedOrigins.includes(origin)) return true;
  return isAllowedOriginValue(referer, allowedOrigins);
};

const withCors = (response, request, env) => {
  const origin = request.headers.get('Origin') || '';
  const headers = buildCorsHeaders(origin, env);
  headers.forEach((value, key) => response.headers.set(key, value));
  return response;
};

const ensureOrigin = (request, env) => {
  if (isOriginAllowed(request, env)) return null;
  return withCors(json({ message: 'Yetkisiz origin.' }, { status: 403 }), request, env);
};

const handleOptions = (request, env) => {
  const origin = request.headers.get('Origin') || '';
  const headers = buildCorsHeaders(origin, env);
  return new Response(null, { status: 204, headers });
};

const handleDeepL = async (request, env) => {
  const authError = await ensureAuthorized(request, env);
  if (authError) return authError;
  if (request.method !== 'POST') {
    return withCors(json({ message: 'Method not allowed' }, { status: 405 }), request, env);
  }
  const deeplApiKey = String(env.DEEPL_API_KEY || '').trim();
  if (!deeplApiKey) {
    return withCors(json({ message: 'DeepL API key eksik.' }, { status: 500 }), request, env);
  }

  const contentLength = Number(request.headers.get('Content-Length') || 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_DEEPL_BODY_BYTES) {
    return withCors(json({ message: 'Çevrilecek metin çok uzun.' }, { status: 413 }), request, env);
  }
  const bodyText = await request.text();
  if (new TextEncoder().encode(bodyText).length > MAX_DEEPL_BODY_BYTES) {
    return withCors(json({ message: 'Çevrilecek metin çok uzun.' }, { status: 413 }), request, env);
  }
  // Forward only the parameters the apps send (text, target_lang, source_lang); anything else
  // (glossary_id, tag_handling, …) is dropped so the shared key cannot be used for other features.
  const incoming = new URLSearchParams(bodyText);
  const texts = incoming.getAll('text').filter((value) => value.trim());
  if (texts.length === 0) {
    return withCors(json({ message: 'Çevrilecek metin boş.' }, { status: 400 }), request, env);
  }
  if (texts.length > MAX_DEEPL_TEXTS) {
    return withCors(json({ message: 'Tek seferde çok fazla metin gönderildi.' }, { status: 413 }), request, env);
  }
  const langPattern = /^[A-Za-z]{2,3}(-[A-Za-z]{2,4})?$/;
  const targetLang = String(incoming.get('target_lang') || '').trim();
  const sourceLang = String(incoming.get('source_lang') || '').trim();
  if (!langPattern.test(targetLang) || (sourceLang && !langPattern.test(sourceLang))) {
    return withCors(json({ message: 'Geçersiz dil seçimi.' }, { status: 400 }), request, env);
  }
  const forwarded = new URLSearchParams();
  texts.forEach((value) => forwarded.append('text', value));
  forwarded.set('target_lang', targetLang);
  if (sourceLang) forwarded.set('source_lang', sourceLang);
  const forwardedBody = forwarded.toString();
  const deeplUrls = deeplApiKey.endsWith(':fx')
    ? ['https://api-free.deepl.com/v2/translate', 'https://api.deepl.com/v2/translate']
    : ['https://api.deepl.com/v2/translate', 'https://api-free.deepl.com/v2/translate'];

  let lastStatus = 502;
  let lastPayload = { message: 'DeepL servisine ulaşılamadı.' };

  for (const deeplUrl of deeplUrls) {
    try {
      const response = await fetch(deeplUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          Authorization: `DeepL-Auth-Key ${deeplApiKey}`,
        },
        body: forwardedBody,
      });
      const payloadText = await response.text();
      let payload;
      try {
        payload = JSON.parse(payloadText);
      } catch {
        payload = { message: payloadText || `DeepL error (${response.status})` };
      }
      if (response.ok) {
        return withCors(json(payload, { status: response.status }), request, env);
      }
      lastStatus = response.status;
      lastPayload = payload;
    } catch {
      lastStatus = 502;
      lastPayload = { message: 'DeepL servisine bağlanılamadı.' };
    }
  }

  return withCors(json(lastPayload, { status: lastStatus }), request, env);
};

// --- AhmetGPT providers -------------------------------------------------------------------------
// Three free-tier services behind one OpenAI-compatible request shape. "auto" tries them in this
// order and moves on when one fails (limit reached, busy, rejected key, empty answer). A provider
// without its key (Worker secret) is simply skipped / reported as not configured. Model names are
// Worker vars so a retired free model can be swapped without a code change.
const AI_PROVIDER_ORDER = ['gemini', 'groq', 'openrouter'];
const AI_PROVIDER_TIMEOUT_MS = 25000;

const parseModelList = (value, fallback) => {
  const models = String(value || fallback).split(',').map((item) => item.trim()).filter(Boolean);
  return models.length ? models : [fallback];
};

const getAiProviders = (env) => {
  const geminiModels = parseModelList(env.GEMINI_MODEL, 'gemini-3.8-flash');
  const groqModels = parseModelList(env.GROQ_MODEL, 'openai/gpt-oss-120b');
  const openRouterFallback = String(env.OPENROUTER_MODEL || 'openrouter/free').trim();
  const openRouterAllowed = String(env.OPENROUTER_ALLOWED_MODELS || openRouterFallback)
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  return {
    gemini: {
      id: 'gemini',
      label: 'Gemini',
      key: String(env.GEMINI_API_KEY || '').trim(),
      model: geminiModels[0],
      models: geminiModels,
      // Gemini 3 models "think" first; that thinking eats max_tokens and time, which left the answer
      // empty or timed out. Low effort keeps chat replies quick.
      extraBody: { reasoning_effort: 'low' },
      url: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
      headers: {},
    },
    groq: {
      id: 'groq',
      label: 'Groq',
      key: String(env.GROQ_API_KEY || '').trim(),
      model: groqModels[0],
      models: groqModels,
      url: 'https://api.groq.com/openai/v1/chat/completions',
      headers: {},
    },
    openrouter: {
      id: 'openrouter',
      label: 'OpenRouter',
      key: String(env.OPENROUTER_API_KEY || '').trim(),
      model: openRouterAllowed.includes(openRouterFallback) ? openRouterFallback : (openRouterAllowed[0] || ''),
      url: 'https://openrouter.ai/api/v1/chat/completions',
      headers: { 'HTTP-Referer': getPrimaryAllowedOrigin(env), 'X-Title': 'Recto' },
    },
  };
};

/** One provider call. Never throws: { ok, content, status, message }. */
const callAiProvider = async (provider, messages, temperature, maxTokens) => {
  try {
    const response = await fetch(provider.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${provider.key}`,
        'Content-Type': 'application/json',
        ...provider.headers,
      },
      body: JSON.stringify({ model: provider.model, messages, temperature, max_tokens: maxTokens, ...(provider.extraBody || {}) }),
      signal: AbortSignal.timeout(AI_PROVIDER_TIMEOUT_MS),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      // 401/403 here means OUR key for that service is rejected, never the user's session.
      if (response.status === 401 || response.status === 403) {
        console.warn(`${provider.label} rejected the API key`, response.status);
        return { ok: false, keyRejected: true, status: 502, message: `${provider.label} şu an kullanılamıyor (sunucu anahtarı reddedildi).` };
      }
      const upstream = Array.isArray(payload) ? payload[0]?.error?.message : payload?.error?.message;
      return { ok: false, status: response.status === 429 ? 429 : response.status >= 500 ? 502 : response.status, message: String(upstream || `${provider.label} isteği başarısız (${response.status})`).slice(0, 300) };
    }
    const content = String(payload?.choices?.[0]?.message?.content || '').trim();
    if (!content) return { ok: false, status: 502, message: `${provider.label} boş yanıt döndürdü.` };
    return { ok: true, content };
  } catch (error) {
    const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    return { ok: false, status: timedOut ? 504 : 502, message: timedOut ? `${provider.label} zamanında yanıt vermedi.` : `${provider.label} servisine bağlanılamadı.` };
  }
};

const handleAiChat = async (request, env) => {
  const authError = await ensureAuthorized(request, env);
  if (authError) return authError;

  const providers = getAiProviders(env);
  // GET: which services are configured (for the app's service picker). No keys are returned.
  if (request.method === 'GET') {
    return withCors(json({
      order: AI_PROVIDER_ORDER,
      providers: AI_PROVIDER_ORDER.map((id) => ({ id, label: providers[id].label, model: providers[id].model, available: Boolean(providers[id].key && providers[id].model) })),
    }), request, env);
  }
  if (request.method !== 'POST') {
    return withCors(json({ message: 'Method not allowed' }, { status: 405 }), request, env);
  }
  if (!AI_PROVIDER_ORDER.some((id) => providers[id].key && providers[id].model)) {
    return withCors(json({ message: 'Yapay zekâ servisi yapılandırılmamış.' }, { status: 500 }), request, env);
  }

  const aiRateError = await ensureRateLimit(request, env, 'AI_RATE_LIMITER', 'ai-chat');
  if (aiRateError) return aiRateError;

  const contentLength = Number(request.headers.get('Content-Length') || 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_AI_BODY_BYTES) {
    return withCors(json({ message: 'İstek içeriği çok büyük.' }, { status: 413 }), request, env);
  }

  // Content-Length can be missing (chunked); the real byte length is checked on the text.
  let bodyText;
  try {
    bodyText = await request.text();
  } catch {
    return withCors(json({ message: 'İstek içeriği okunamadı.' }, { status: 400 }), request, env);
  }
  if (new TextEncoder().encode(bodyText).length > MAX_AI_BODY_BYTES) {
    return withCors(json({ message: 'İstek içeriği çok büyük.' }, { status: 413 }), request, env);
  }

  let body;
  try {
    body = JSON.parse(bodyText);
  } catch {
    return withCors(json({ message: 'JSON body okunamadı.' }, { status: 400 }), request, env);
  }

  const requestedProvider = typeof body?.provider === 'string' ? body.provider.trim() : 'auto';
  if (requestedProvider !== 'auto' && !AI_PROVIDER_ORDER.includes(requestedProvider)) {
    return withCors(json({ message: 'Geçersiz yapay zekâ servisi.' }, { status: 400 }), request, env);
  }
  const rawMessages = Array.isArray(body?.messages) ? body.messages : [];
  const normalizedMessages = rawMessages.flatMap((message) => {
    const role = ['system', 'user', 'assistant'].includes(message?.role) ? message.role : null;
    const content = typeof message?.content === 'string' ? message.content.trim().slice(0, MAX_AI_MESSAGE_CHARS) : '';
    return role && content ? [{ role, content }] : [];
  });
  // The persona (system) message is always kept; the oldest conversation turns are dropped
  // until the request fits the message-count and character budgets (instead of rejecting it).
  const systemMessages = normalizedMessages.filter((message) => message.role === 'system').slice(0, 1);
  const systemChars = systemMessages.reduce((total, message) => total + message.content.length, 0);
  const conversation = normalizedMessages
    .filter((message) => message.role !== 'system')
    .slice(-Math.max(1, MAX_AI_MESSAGES - systemMessages.length));
  let conversationChars = conversation.reduce((total, message) => total + message.content.length, 0);
  while (conversation.length > 1 && systemChars + conversationChars > MAX_AI_TOTAL_CHARS) {
    const dropped = conversation.shift();
    conversationChars -= dropped.content.length;
  }
  // Start the conversation with a user turn when possible (some models require it).
  while (conversation.length > 1 && conversation[0].role === 'assistant') {
    const dropped = conversation.shift();
    conversationChars -= dropped.content.length;
  }
  const messages = conversation.length > 0 ? [...systemMessages, ...conversation] : [];
  const totalMessageChars = systemChars + conversationChars;
  const requestedTemperature = typeof body?.temperature === 'number' ? body.temperature : 0.7;
  const temperature = Math.min(1, Math.max(0, requestedTemperature));
  const requestedMaxTokens = typeof body?.max_tokens === 'number' ? body.max_tokens : 1024;
  const maxTokens = Math.min(2048, Math.max(128, Math.round(requestedMaxTokens)));

  if (messages.length === 0) {
    return withCors(json({ message: 'Mesaj listesi boş.' }, { status: 400 }), request, env);
  }
  if (totalMessageChars > MAX_AI_TOTAL_CHARS) {
    return withCors(json({ message: 'Mesaj çok uzun. Lütfen daha kısa bir mesaj yazın.' }, { status: 413 }), request, env);
  }

  const candidates = (requestedProvider === 'auto' ? AI_PROVIDER_ORDER : [requestedProvider])
    .map((id) => providers[id])
    .filter((provider) => provider.key && provider.model);
  if (candidates.length === 0) {
    return withCors(json({ message: `${providers[requestedProvider]?.label || 'Bu servis'} henüz ayarlanmadı. "Otomatik"i seç ya da başka bir servis dene.` }, { status: 503 }), request, env);
  }

  let lastFailure = null;
  for (const provider of candidates) {
    const models = provider.models?.length ? provider.models : [provider.model];
    for (const model of models) {
      const result = await callAiProvider({ ...provider, model }, messages, temperature, maxTokens);
      if (result.ok) {
        return withCors(json({ content: result.content, provider: provider.id, providerLabel: provider.label, model }), request, env);
      }
      lastFailure = result;
      console.warn(`${provider.label} model ${model} failed`, result.status, result.message);
      // A rejected key affects every model of that service: go to the next service. Anything else
      // (retired model, used-up free quota, empty answer, timeout, outage) may be model-specific,
      // so the next model of the same service is tried first.
      if (result.keyRejected) break;
    }
  }
  const allFailed = candidates.length > 1;
  return withCors(json({
    message: allFailed ? 'Tüm yapay zekâ servisleri şu an yanıt vermiyor ya da limitleri doldu. Biraz sonra tekrar dene.' : lastFailure.message,
  }, { status: allFailed ? 503 : lastFailure.status }), request, env);
};

const handleWeather = async (request, env) => {
  const authError = await ensureAuthorized(request, env);
  if (authError) return authError;
  if (request.method !== 'GET') {
    return withCors(json({ message: 'Method not allowed' }, { status: 405 }), request, env);
  }

  const weatherApiKey = String(env.WEATHER_API_KEY || '').trim();
  if (!weatherApiKey) {
    return withCors(json({ message: 'Weather API key eksik.' }, { status: 500 }), request, env);
  }

  const url = new URL(request.url);
  const city = String(url.searchParams.get('city') || '').trim();
  const district = String(url.searchParams.get('district') || '').trim();
  const neighborhood = String(url.searchParams.get('neighborhood') || '').trim();
  const rawLat = String(url.searchParams.get('lat') || '').trim();
  const rawLon = String(url.searchParams.get('lon') || '').trim();
  const requestedLat = Number(rawLat);
  const requestedLon = Number(rawLon);
  // Number(null) is 0: without the emptiness check a city-only request was treated as
  // coordinates 0,0 (Atlantic Ocean), so the city was never looked up and the reading never changed.
  const hasCoordinates = rawLat !== '' && rawLon !== '' && Number.isFinite(requestedLat) && Number.isFinite(requestedLon);
  if (!city && !hasCoordinates) {
    return withCors(json({ message: 'city veya lat/lon parametresi gerekli.' }, { status: 400 }), request, env);
  }

  try {
    let lat = requestedLat;
    let lon = requestedLon;
    if (!hasCoordinates) {
      const queryText = [neighborhood, district, city].filter(Boolean).join(',');
      const geoResponse = await fetch(`https://api.openweathermap.org/geo/1.0/direct?q=${encodeURIComponent(queryText)}&limit=1&appid=${weatherApiKey}`);
      const geoPayload = await geoResponse.json().catch(() => null);
      if (!geoResponse.ok || !Array.isArray(geoPayload) || geoPayload.length === 0) {
        return withCors(json({ message: 'Konum bulunamadi.' }, { status: 404 }), request, env);
      }

      lat = Number(geoPayload[0].lat);
      lon = Number(geoPayload[0].lon);
    }

    const weatherResponse = await fetch(`https://api.openweathermap.org/data/2.5/weather?lat=${lat}&lon=${lon}&appid=${weatherApiKey}&units=metric&lang=tr`);
    const weatherPayload = await weatherResponse.json().catch(() => null);
    if (!weatherResponse.ok) {
      return withCors(json({ message: weatherPayload?.message || 'Hava durumu alinamadi.' }, { status: weatherResponse.status }), request, env);
    }

    // `current` is refreshed every 15 minutes by Open-Meteo, more often than OpenWeather's station data.
    const openMeteoResponse = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation_probability,weather_code,wind_speed_10m&hourly=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation_probability,weather_code,wind_speed_10m&forecast_days=2&timezone=auto`);
    const openMeteoPayload = await openMeteoResponse.json().catch(() => null);
    if (!openMeteoResponse.ok || !openMeteoPayload) {
      return withCors(json({ message: 'Saatlik tahmin alinamadi.' }, { status: 502 }), request, env);
    }

    return withCors(
      json({
        cityName: city || String(weatherPayload?.name || ''),
        districtName: district,
        neighborhoodName: neighborhood,
        weatherPayload,
        openMeteoPayload,
      }),
      request,
      env
    );
  } catch {
    return withCors(json({ message: 'Hava durumu servisine baglanilamadi.' }, { status: 502 }), request, env);
  }
};
const handleCalendarEvents = async (request, env) => {
  const authError = await ensureAuthorized(request, env);
  if (authError) return authError;
  if (request.method !== 'GET') {
    return withCors(json({ message: 'Method not allowed' }, { status: 405 }), request, env);
  }

  const googleCalendarApiKey = String(env.GOOGLE_CALENDAR_API_KEY || '').trim();
  if (!googleCalendarApiKey) {
    return withCors(json({ message: 'Google Calendar API key eksik.' }, { status: 500 }), request, env);
  }

  const url = new URL(request.url);
  const calendarId = String(url.searchParams.get('calendarId') || '').trim();
  const timeMin = String(url.searchParams.get('timeMin') || '').trim();
  const timeMax = String(url.searchParams.get('timeMax') || '').trim();
  if (!calendarId || !timeMin || !timeMax) {
    return withCors(json({ message: 'calendarId, timeMin ve timeMax gerekli.' }, { status: 400 }), request, env);
  }
  if (!ALLOWED_CALENDAR_IDS.has(calendarId)) {
    return withCors(json({ message: 'Bu takvim desteklenmiyor.' }, { status: 403 }), request, env);
  }

  try {
    const apiUrl = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events?key=${googleCalendarApiKey}&timeMin=${encodeURIComponent(timeMin)}&timeMax=${encodeURIComponent(timeMax)}&singleEvents=true&orderBy=startTime`;
    const response = await fetch(apiUrl);
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      return withCors(json({ message: payload?.error?.message || `Google Calendar isteği başarısız (${response.status})` }, { status: response.status }), request, env);
    }
    return withCors(json(payload || {}), request, env);
  } catch {
    return withCors(json({ message: 'Google Calendar servisine bağlanılamadı.' }, { status: 502 }), request, env);
  }
};

const handleOmdb = async (request, env) => {
  const authError = await ensureAuthorized(request, env);
  if (authError) return authError;
  if (request.method !== 'GET') {
    return withCors(json({ message: 'Method not allowed' }, { status: 405 }), request, env);
  }

  const omdbApiKey = String(env.OMDB_API_KEY || '').trim();
  if (!omdbApiKey) {
    return withCors(json({ message: 'OMDb API key eksik.' }, { status: 500 }), request, env);
  }

  const url = new URL(request.url);
  const search = String(url.searchParams.get('s') || '').trim();
  const imdbId = String(url.searchParams.get('i') || '').trim();
  if (!search && !imdbId) {
    return withCors(json({ message: 's veya i parametresi gerekli.' }, { status: 400 }), request, env);
  }

  try {
    const omdbUrl = new URL('https://www.omdbapi.com/');
    omdbUrl.searchParams.set('apikey', omdbApiKey);
    if (search) omdbUrl.searchParams.set('s', search);
    if (imdbId) omdbUrl.searchParams.set('i', imdbId);
    const response = await fetch(omdbUrl.toString());
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      return withCors(json({ message: payload?.Error || `OMDb isteği başarısız (${response.status})` }, { status: response.status }), request, env);
    }
    return withCors(json(payload || {}), request, env);
  } catch {
    return withCors(json({ message: 'OMDb servisine bağlanılamadı.' }, { status: 502 }), request, env);
  }
};

const handleTmdbDiscover = async (request, env) => {
  const authError = await ensureAuthorized(request, env);
  if (authError) return authError;
  if (request.method !== 'GET') {
    return withCors(json({ message: 'Method not allowed' }, { status: 405 }), request, env);
  }

  const tmdbApiKey = String(env.TMDB_API_KEY || '').trim();
  const tmdbReadToken = String(env.TMDB_READ_TOKEN || '').trim();
  if (!tmdbApiKey && !tmdbReadToken) {
    return withCors(json({ message: 'TMDb API key eksik.' }, { status: 500 }), request, env);
  }

  const url = new URL(request.url);
  const mediaType = String(url.searchParams.get('mediaType') || 'movie').trim() === 'tv' ? 'tv' : 'movie';
  const tmdbMode = String(url.searchParams.get('mode') || 'discover').trim() === 'trending' ? 'trending' : 'discover';
  const tmdbUrl = new URL(tmdbMode === 'trending'
    ? `https://api.themoviedb.org/3/trending/${mediaType}/week`
    : `https://api.themoviedb.org/3/discover/${mediaType}`);
  if (tmdbApiKey) tmdbUrl.searchParams.set('api_key', tmdbApiKey);
  tmdbUrl.searchParams.set('language', String(url.searchParams.get('language') || 'en-US'));
  tmdbUrl.searchParams.set('page', String(Math.min(10, Math.max(1, Number(url.searchParams.get('page') || 1) || 1))));
  if (tmdbMode === 'trending') {
    try {
      const headers = tmdbReadToken ? { Authorization: `Bearer ${tmdbReadToken}` } : undefined;
      const response = await fetch(tmdbUrl.toString(), { headers });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        return withCors(json({ message: payload?.status_message || `TMDb istegi basarisiz (${response.status})` }, { status: response.status }), request, env);
      }
      return withCors(json(payload || {}), request, env);
    } catch {
      return withCors(json({ message: 'TMDb servisine baglanilamadi.' }, { status: 502 }), request, env);
    }
  }
  tmdbUrl.searchParams.set('include_adult', 'false');
  tmdbUrl.searchParams.set('include_video', 'false');
  tmdbUrl.searchParams.set('vote_count.gte', String(Math.max(50, Number(url.searchParams.get('minVotes') || 300) || 300)));

  const sortBy = String(url.searchParams.get('sortBy') || 'popularity.desc');
  tmdbUrl.searchParams.set('sort_by', sortBy);
  const genreId = String(url.searchParams.get('genreId') || '').trim();
  if (genreId) tmdbUrl.searchParams.set('with_genres', genreId);
  const minVote = String(url.searchParams.get('minVote') || '').trim();
  if (minVote) tmdbUrl.searchParams.set('vote_average.gte', minVote);
  const yearFrom = String(url.searchParams.get('yearFrom') || '').trim();
  const yearTo = String(url.searchParams.get('yearTo') || '').trim();
  const dateFromParam = mediaType === 'tv' ? 'first_air_date.gte' : 'primary_release_date.gte';
  const dateToParam = mediaType === 'tv' ? 'first_air_date.lte' : 'primary_release_date.lte';
  const today = new Date().toISOString().slice(0, 10);
  if (yearFrom) tmdbUrl.searchParams.set(dateFromParam, `${yearFrom}-01-01`);
  tmdbUrl.searchParams.set(dateToParam, yearTo ? `${yearTo}-12-31` : today);

  try {
    const headers = tmdbReadToken ? { Authorization: `Bearer ${tmdbReadToken}` } : undefined;
    const response = await fetch(tmdbUrl.toString(), { headers });
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      return withCors(json({ message: payload?.status_message || `TMDb istegi basarisiz (${response.status})` }, { status: response.status }), request, env);
    }
    return withCors(json(payload || {}), request, env);
  } catch {
    return withCors(json({ message: 'TMDb servisine baglanilamadi.' }, { status: 502 }), request, env);
  }
};

// --- TMDb details / search (Sinema detail sheet) ---
const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p';
const TMDB_ID_PATTERN = /^\d{1,10}$/;
const IMDB_ID_PATTERN = /^tt\d{5,12}$/;

const tmdbImageUrl = (path, size) => (typeof path === 'string' && /^\/[A-Za-z0-9._-]+$/.test(path) ? `${TMDB_IMAGE_BASE}/${size}${path}` : undefined);

const tmdbGetJson = async (env, path, params = {}) => {
  const tmdbApiKey = String(env.TMDB_API_KEY || '').trim();
  const tmdbReadToken = String(env.TMDB_READ_TOKEN || '').trim();
  const tmdbUrl = new URL(`https://api.themoviedb.org/3${path}`);
  if (tmdbApiKey) tmdbUrl.searchParams.set('api_key', tmdbApiKey);
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') tmdbUrl.searchParams.set(key, String(value));
  });
  const headers = tmdbReadToken ? { Authorization: `Bearer ${tmdbReadToken}` } : undefined;
  const response = await fetch(tmdbUrl.toString(), { headers });
  const payload = await response.json().catch(() => null);
  return { ok: response.ok, status: response.status, payload };
};

/**
 * Status for a failed TMDb upstream call. TMDb 401/403 means OUR TMDb key/token is rejected, not the
 * user's session: passing it through would make clients show "Oturum doğrulanamadı".
 */
const tmdbUpstreamStatus = (status) => (status === 401 || status === 403 ? 502 : status);

const tmdbUpstreamError = (result, request, env) => withCors(json({
  message: result.status === 401 || result.status === 403
    ? 'TMDb servisi isteği reddetti (sunucu anahtarı). Daha sonra tekrar deneyin.'
    : result.payload?.status_message || `TMDb isteği başarısız (${result.status})`,
}, { status: tmdbUpstreamStatus(result.status) }), request, env);

const pickTmdbProviderList = (list) => (Array.isArray(list) ? list : [])
  .slice(0, 12)
  .map((entry) => ({
    name: String(entry?.provider_name || '').slice(0, 80),
    logoUrl: tmdbImageUrl(entry?.logo_path, 'w92'),
  }))
  .filter((entry) => entry.name);

const handleTmdbDetails = async (request, env) => {
  const authError = await ensureAuthorized(request, env);
  if (authError) return authError;
  if (request.method !== 'GET') {
    return withCors(json({ message: 'Method not allowed' }, { status: 405 }), request, env);
  }
  if (!String(env.TMDB_API_KEY || '').trim() && !String(env.TMDB_READ_TOKEN || '').trim()) {
    return withCors(json({ message: 'TMDb API key eksik.' }, { status: 500 }), request, env);
  }

  const url = new URL(request.url);
  const rawId = String(url.searchParams.get('id') || '').trim();
  const rawType = String(url.searchParams.get('type') || '').trim();
  const rawImdbId = String(url.searchParams.get('imdbId') || '').trim();
  if (rawType && rawType !== 'movie' && rawType !== 'tv') {
    return withCors(json({ message: 'type parametresi movie veya tv olmalı.' }, { status: 400 }), request, env);
  }
  if (rawId && !TMDB_ID_PATTERN.test(rawId)) {
    return withCors(json({ message: 'id parametresi geçersiz.' }, { status: 400 }), request, env);
  }
  if (rawImdbId && !IMDB_ID_PATTERN.test(rawImdbId)) {
    return withCors(json({ message: 'imdbId parametresi geçersiz.' }, { status: 400 }), request, env);
  }
  if (!(rawId && rawType) && !rawImdbId) {
    return withCors(json({ message: 'id+type veya imdbId parametresi gerekli.' }, { status: 400 }), request, env);
  }

  try {
    let tmdbId = rawId;
    let mediaType = rawType;
    if (!(tmdbId && mediaType)) {
      const found = await tmdbGetJson(env, `/find/${rawImdbId}`, { external_source: 'imdb_id', language: 'en-US' });
      if (!found.ok) {
        return tmdbUpstreamError(found, request, env);
      }
      const movieHit = Array.isArray(found.payload?.movie_results) ? found.payload.movie_results[0] : undefined;
      const tvHit = Array.isArray(found.payload?.tv_results) ? found.payload.tv_results[0] : undefined;
      const hit = rawType === 'tv' ? (tvHit || movieHit) : (movieHit || tvHit);
      if (!hit?.id) {
        return withCors(json({ message: 'TMDb eşleşmesi bulunamadı.', notFound: true }, { status: 404 }), request, env);
      }
      tmdbId = String(hit.id);
      mediaType = hit === tvHit ? 'tv' : 'movie';
    }

    const detail = await tmdbGetJson(env, `/${mediaType}/${tmdbId}`, {
      language: 'tr-TR',
      append_to_response: 'credits,watch/providers,external_ids',
    });
    if (!detail.ok) {
      if (detail.status === 404) {
        return withCors(json({ message: 'TMDb kaydı bulunamadı.', notFound: true }, { status: 404 }), request, env);
      }
      return tmdbUpstreamError(detail, request, env);
    }
    const data = detail.payload || {};
    let overview = String(data.overview || '').trim();
    let overviewLanguage = overview ? 'tr' : undefined;
    if (!overview) {
      const english = await tmdbGetJson(env, `/${mediaType}/${tmdbId}`, { language: 'en-US' }).catch(() => null);
      const englishOverview = String(english?.payload?.overview || '').trim();
      if (englishOverview) {
        overview = englishOverview;
        overviewLanguage = 'en';
      }
    }
    const providersTr = data['watch/providers']?.results?.TR || {};
    const castSource = Array.isArray(data.credits?.cast) ? data.credits.cast : [];
    const releaseDate = String((mediaType === 'tv' ? data.first_air_date : data.release_date) || '');
    const episodeRuntime = Array.isArray(data.episode_run_time) && data.episode_run_time.length ? Number(data.episode_run_time[0]) : undefined;
    const imdbId = String(data.imdb_id || data.external_ids?.imdb_id || '').trim();

    return withCors(json({
      tmdbId: Number(tmdbId),
      tmdbType: mediaType,
      imdbId: IMDB_ID_PATTERN.test(imdbId) ? imdbId : undefined,
      title: String((mediaType === 'tv' ? data.name : data.title) || ''),
      originalTitle: String((mediaType === 'tv' ? data.original_name : data.original_title) || '') || undefined,
      year: /^\d{4}/.test(releaseDate) ? releaseDate.slice(0, 4) : undefined,
      tagline: String(data.tagline || '').trim() || undefined,
      overview: overview || undefined,
      overviewLanguage,
      runtime: mediaType === 'movie' && Number(data.runtime) > 0 ? Number(data.runtime) : undefined,
      seasons: mediaType === 'tv' && Number(data.number_of_seasons) > 0 ? Number(data.number_of_seasons) : undefined,
      episodes: mediaType === 'tv' && Number(data.number_of_episodes) > 0 ? Number(data.number_of_episodes) : undefined,
      seasonEpisodes: mediaType === 'tv' && Array.isArray(data.seasons)
        ? data.seasons
          .map((entry) => ({ season: Number(entry?.season_number), episodes: Number(entry?.episode_count) }))
          .filter((entry) => Number.isInteger(entry.season) && entry.season > 0 && Number.isInteger(entry.episodes) && entry.episodes > 0)
          .slice(0, 99)
        : undefined,
      episodeRuntime: Number.isFinite(episodeRuntime) && episodeRuntime > 0 ? episodeRuntime : undefined,
      genres: (Array.isArray(data.genres) ? data.genres : []).map((genre) => String(genre?.name || '')).filter(Boolean),
      cast: castSource.slice(0, 5).map((person) => ({
        id: Number.isInteger(person?.id) && person.id > 0 ? person.id : undefined,
        name: String(person?.name || ''),
        character: String(person?.character || '').trim() || undefined,
        profileUrl: tmdbImageUrl(person?.profile_path, 'w185'),
      })).filter((person) => person.name),
      // Films: credited directors. Series: creators (TV crews list per-episode directors only).
      directors: (mediaType === 'tv'
        ? (Array.isArray(data.created_by) ? data.created_by : [])
        : (Array.isArray(data.credits?.crew) ? data.credits.crew : []).filter((person) => person?.job === 'Director'))
        .slice(0, 3)
        .map((person) => ({
          id: Number.isInteger(person?.id) && person.id > 0 ? person.id : undefined,
          name: String(person?.name || ''),
          profileUrl: tmdbImageUrl(person?.profile_path, 'w185'),
        }))
        .filter((person) => person.name),
      posterUrl: tmdbImageUrl(data.poster_path, 'w342'),
      backdropUrl: tmdbImageUrl(data.backdrop_path, 'w780'),
      voteAverage: typeof data.vote_average === 'number' ? data.vote_average : undefined,
      voteCount: typeof data.vote_count === 'number' ? data.vote_count : undefined,
      providers: {
        region: 'TR',
        link: typeof providersTr.link === 'string' && /^https:\/\//.test(providersTr.link) ? providersTr.link : undefined,
        flatrate: pickTmdbProviderList(providersTr.flatrate),
        rent: pickTmdbProviderList(providersTr.rent),
        buy: pickTmdbProviderList(providersTr.buy),
      },
    }), request, env);
  } catch {
    return withCors(json({ message: 'TMDb servisine bağlanılamadı.' }, { status: 502 }), request, env);
  }
};

const handleTmdbSearch = async (request, env) => {
  const authError = await ensureAuthorized(request, env);
  if (authError) return authError;
  if (request.method !== 'GET') {
    return withCors(json({ message: 'Method not allowed' }, { status: 405 }), request, env);
  }
  if (!String(env.TMDB_API_KEY || '').trim() && !String(env.TMDB_READ_TOKEN || '').trim()) {
    return withCors(json({ message: 'TMDb API key eksik.' }, { status: 500 }), request, env);
  }
  const url = new URL(request.url);
  const query = String(url.searchParams.get('q') || '').trim();
  const rawType = String(url.searchParams.get('type') || 'multi').trim();
  if (query.length < 2 || query.length > 100) {
    return withCors(json({ message: 'q parametresi 2-100 karakter olmalı.' }, { status: 400 }), request, env);
  }
  if (rawType !== 'movie' && rawType !== 'tv' && rawType !== 'multi') {
    return withCors(json({ message: 'type parametresi movie, tv veya multi olmalı.' }, { status: 400 }), request, env);
  }
  try {
    const result = await tmdbGetJson(env, `/search/${rawType}`, { query, language: 'tr-TR', include_adult: 'false', page: '1' });
    if (!result.ok) {
      return tmdbUpstreamError(result, request, env);
    }
    const rows = Array.isArray(result.payload?.results) ? result.payload.results : [];
    const results = rows
      .map((row) => {
        const mediaType = rawType === 'multi' ? row?.media_type : rawType;
        if (mediaType !== 'movie' && mediaType !== 'tv') return null;
        const date = String((mediaType === 'tv' ? row.first_air_date : row.release_date) || '');
        return {
          tmdbId: Number(row.id),
          tmdbType: mediaType,
          title: String((mediaType === 'tv' ? row.name : row.title) || ''),
          originalTitle: String((mediaType === 'tv' ? row.original_name : row.original_title) || '') || undefined,
          year: /^\d{4}/.test(date) ? date.slice(0, 4) : undefined,
          posterUrl: tmdbImageUrl(row.poster_path, 'w185'),
          voteAverage: typeof row.vote_average === 'number' ? row.vote_average : undefined,
        };
      })
      .filter((row) => row && row.tmdbId > 0 && row.title)
      .slice(0, 12);
    return withCors(json({ results }), request, env);
  } catch {
    return withCors(json({ message: 'TMDb servisine bağlanılamadı.' }, { status: 502 }), request, env);
  }
};

// --- /tmdb/person: one person's filmography (Sinema "director / actor" panel) ---------------------
// role=director → films they directed + series they created; role=cast → acting roles (talk shows,
// news and "Self" appearances left out). Deduplicated, most popular first, capped.
const TMDB_TALK_NEWS_GENRES = new Set([10763, 10767]);
const PERSON_CREDIT_LIMIT = 150;

const handleTmdbPerson = async (request, env) => {
  const authError = await ensureAuthorized(request, env);
  if (authError) return authError;
  if (request.method !== 'GET') {
    return withCors(json({ message: 'Method not allowed' }, { status: 405 }), request, env);
  }
  if (!String(env.TMDB_API_KEY || '').trim() && !String(env.TMDB_READ_TOKEN || '').trim()) {
    return withCors(json({ message: 'TMDb API key eksik.' }, { status: 500 }), request, env);
  }
  const url = new URL(request.url);
  const personId = String(url.searchParams.get('id') || '').trim();
  const role = String(url.searchParams.get('role') || '').trim();
  if (!TMDB_ID_PATTERN.test(personId)) {
    return withCors(json({ message: 'id parametresi geçersiz.' }, { status: 400 }), request, env);
  }
  if (role !== 'director' && role !== 'cast') {
    return withCors(json({ message: 'role parametresi director veya cast olmalı.' }, { status: 400 }), request, env);
  }
  try {
    const result = await tmdbGetJson(env, `/person/${personId}`, { language: 'tr-TR', append_to_response: 'combined_credits' });
    if (!result.ok) {
      if (result.status === 404) {
        return withCors(json({ message: 'Kişi bulunamadı.', notFound: true }, { status: 404 }), request, env);
      }
      return tmdbUpstreamError(result, request, env);
    }
    const data = result.payload || {};
    const credits = data.combined_credits || {};
    const source = role === 'director'
      ? (Array.isArray(credits.crew) ? credits.crew : []).filter((row) => (
        (row?.media_type === 'movie' && row?.job === 'Director') || (row?.media_type === 'tv' && (row?.job === 'Creator' || row?.job === 'Director'))
      ))
      : (Array.isArray(credits.cast) ? credits.cast : []).filter((row) => {
        if (row?.media_type !== 'movie' && row?.media_type !== 'tv') return false;
        const genres = Array.isArray(row?.genre_ids) ? row.genre_ids : [];
        if (genres.some((genre) => TMDB_TALK_NEWS_GENRES.has(genre))) return false;
        return !/\b(self|himself|herself|kendisi)\b/i.test(String(row?.character || ''));
      });

    const byKey = new Map();
    source.forEach((row) => {
      const mediaType = row.media_type;
      const id = Number(row.id);
      if (!Number.isInteger(id) || id <= 0) return;
      const key = `${mediaType}:${id}`;
      const date = String((mediaType === 'tv' ? row.first_air_date : row.release_date) || '');
      const existing = byKey.get(key);
      const label = String((role === 'director' ? row.job : row.character) || '').trim().slice(0, 80) || undefined;
      if (existing) {
        if (label && !existing.roles.includes(label) && existing.roles.length < 3) existing.roles.push(label);
        return;
      }
      byKey.set(key, {
        tmdbId: id,
        tmdbType: mediaType,
        title: String((mediaType === 'tv' ? row.name : row.title) || '').slice(0, 200),
        originalTitle: String((mediaType === 'tv' ? row.original_name : row.original_title) || '').slice(0, 200) || undefined,
        year: /^\d{4}/.test(date) ? date.slice(0, 4) : undefined,
        posterUrl: tmdbImageUrl(row.poster_path, 'w185'),
        voteAverage: typeof row.vote_average === 'number' ? row.vote_average : undefined,
        popularity: typeof row.popularity === 'number' ? row.popularity : 0,
        roles: label ? [label] : [],
      });
    });
    const items = [...byKey.values()]
      .filter((item) => item.title)
      .sort((a, b) => b.popularity - a.popularity)
      .slice(0, PERSON_CREDIT_LIMIT);

    return withCors(json({
      person: {
        id: Number(personId),
        name: String(data.name || '').slice(0, 120),
        profileUrl: tmdbImageUrl(data.profile_path, 'w185'),
        knownFor: String(data.known_for_department || '').slice(0, 40) || undefined,
      },
      role,
      credits: items,
    }), request, env);
  } catch {
    return withCors(json({ message: 'TMDb servisine bağlanılamadı.' }, { status: 502 }), request, env);
  }
};

// --- /card-rates -------------------------------------------------------------------------------
// TCMB statement-debt tiers (TL). Row values: [0] reference; [1]/[2] contract/delay < 30k;
// [3]/[4] 30k–180k; [5]/[6] > 180k; [7]/[8] cash advance contract/delay; [9]/[10] FX.
const CARD_RATE_TIER_LIMITS = [30000, 180000];
const MAX_MONTHLY_CARD_RATE = 20;
const TCMB_FETCH_TIMEOUT_MS = 8000;

const isValidMonthlyCardRate = (value) => Number.isFinite(value) && value > 0 && value <= MAX_MONTHLY_CARD_RATE;

const isValidIsoDateText = (value) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1) return false;
  return day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
};

const buildCardRateTiers = (contractRates, delayRates) => contractRates.map((rate, index) => ({
  maxDebt: index < CARD_RATE_TIER_LIMITS.length && index < contractRates.length - 1 ? CARD_RATE_TIER_LIMITS[index] : null,
  monthlyContractRate: rate,
  monthlyDelayRate: delayRates[index],
}));

/** Newest TCMB row that is already in effect (or the nearest upcoming one when none is). */
const parseCreditCardRates = (html, todayIso) => {
  const rows = String(html || '').match(/<tr[\s\S]*?<\/tr>/gi) || [];
  let current = null;
  let upcoming = null;
  for (const row of rows) {
    const cleaned = row.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/\s+/g, ' ').trim();
    const dateMatch = cleaned.match(/(\d{1,2})[./](\d{1,2})[./](\d{4})/);
    if (!dateMatch) continue;
    const isoDate = `${dateMatch[3]}-${dateMatch[2].padStart(2, '0')}-${dateMatch[1].padStart(2, '0')}`;
    if (!isValidIsoDateText(isoDate)) continue;
    const values = (cleaned.replace(dateMatch[0], ' ').match(/\d+,\d+/g) || []).map((item) => Number(item.replace(',', '.')));
    if (values.length < 8) continue;
    if ([1, 2, 3, 4, 5, 6, 7].some((index) => !isValidMonthlyCardRate(values[index]))) continue;
    const candidate = { isoDate, values };
    if (isoDate <= todayIso) {
      if (!current || isoDate > current.isoDate) current = candidate;
    } else if (!upcoming || isoDate < upcoming.isoDate) {
      upcoming = candidate;
    }
  }
  const chosen = current || upcoming;
  if (!chosen) return null;
  const v = chosen.values;
  return {
    monthlyContractRate: v[1],
    monthlyDelayRate: v[2],
    monthlyCashAdvanceRate: v[7],
    monthlyCashAdvanceDelayRate: isValidMonthlyCardRate(v[8]) ? v[8] : null,
    tiers: buildCardRateTiers([v[1], v[3], v[5]], [v[2], v[4], v[6]]),
    effectiveDate: chosen.isoDate,
  };
};

const readClampedEnvNumber = (raw, fallback, min, max) => {
  const text = String(raw ?? '').trim().replace(',', '.');
  if (!text) return fallback;
  const value = Number(text);
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
};

/** Env text is shown to users: strip tags/control/quote characters and cap the length. */
const readSafeEnvText = (raw, fallback, maxLength) => {
  let text = '';
  for (const char of String(raw ?? '')) {
    const code = char.charCodeAt(0);
    text += code < 32 || code === 127 ? ' ' : char;
  }
  text = text.replace(/<[^>]*>/g, ' ').replace(/[<>"'`{}]/g, '').replace(/\s+/g, ' ').trim().slice(0, maxLength).trim();
  return text || fallback;
};

/**
 * BDDK minimum payment rule (decision of 2026-11-19): card limit up to 100k %20, above 100k up to 200k
 * (inclusive) %30, above 200k %40. Editable with worker env vars, no app release needed. Old clients
 * read only the two-bracket fields (limitThreshold/low/high); new clients use `tiers`.
 */
const getMinPaymentRule = (env) => {
  const dateText = String(env.MIN_PAYMENT_RULE_DATE ?? '').trim();
  const limitThreshold = readClampedEnvNumber(env.MIN_PAYMENT_LIMIT_THRESHOLD, 100000, 1, 10000000);
  const midLimit = readClampedEnvNumber(env.MIN_PAYMENT_MID_LIMIT, 200000, 1, 10000000);
  const lowRatePercent = readClampedEnvNumber(env.MIN_PAYMENT_LOW_RATE, 20, 1, 100);
  const midRatePercent = readClampedEnvNumber(env.MIN_PAYMENT_MID_RATE, 30, 1, 100);
  const highRatePercent = readClampedEnvNumber(env.MIN_PAYMENT_HIGH_RATE, 40, 1, 100);
  const tiers = midLimit > limitThreshold
    ? [
      { maxLimit: limitThreshold, ratePercent: lowRatePercent },
      { maxLimit: midLimit, ratePercent: midRatePercent },
      { maxLimit: null, ratePercent: highRatePercent },
    ]
    : [
      { maxLimit: limitThreshold, ratePercent: lowRatePercent },
      { maxLimit: null, ratePercent: highRatePercent },
    ];
  return {
    limitThreshold,
    lowRatePercent,
    highRatePercent,
    tiers,
    effectiveDate: isValidIsoDateText(dateText) ? dateText : '2026-11-19',
    source: readSafeEnvText(env.MIN_PAYMENT_RULE_SOURCE, 'BDDK', 40),
  };
};

// Old clients read only the three flat fields (lowest tier), so they stay at the top level.
const buildCardRatesPayload = (parsed, env) => {
  const rates = parsed || {
    ...DEFAULT_CREDIT_CARD_RATES,
    monthlyCashAdvanceDelayRate: null,
    tiers: buildCardRateTiers(
      [DEFAULT_CREDIT_CARD_RATES.monthlyContractRate, DEFAULT_CREDIT_CARD_RATES.monthlyContractRate, DEFAULT_CREDIT_CARD_RATES.monthlyContractRate],
      [DEFAULT_CREDIT_CARD_RATES.monthlyDelayRate, DEFAULT_CREDIT_CARD_RATES.monthlyDelayRate, DEFAULT_CREDIT_CARD_RATES.monthlyDelayRate],
    ),
    effectiveDate: null,
  };
  return {
    monthlyContractRate: rates.monthlyContractRate,
    monthlyDelayRate: rates.monthlyDelayRate,
    monthlyCashAdvanceRate: rates.monthlyCashAdvanceRate,
    monthlyCashAdvanceDelayRate: rates.monthlyCashAdvanceDelayRate,
    tiers: rates.tiers,
    effectiveDate: rates.effectiveDate,
    // Honest source: 'default' means TCMB could not be read and these are built-in numbers.
    source: parsed ? 'tcmb' : 'default',
    minPaymentRule: getMinPaymentRule(env),
    fetchedAt: new Date().toISOString(),
  };
};

const handleCardRates = async (request, env) => {
  const authError = await ensureAuthorized(request, env);
  if (authError) return authError;
  if (request.method !== 'GET') {
    return withCors(json({ message: 'Method not allowed' }, { status: 405 }), request, env);
  }

  let parsed = null;
  try {
    const fetchInit = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? { signal: AbortSignal.timeout(TCMB_FETCH_TIMEOUT_MS) }
      : undefined;
    const response = await fetch(TCMB_CARD_RATES_URL, fetchInit);
    if (response.ok) {
      // Turkey has no DST: UTC+3 all year.
      const todayIso = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);
      parsed = parseCreditCardRates(await response.text(), todayIso);
    }
  } catch {
    parsed = null;
  }
  // Always 200 (old clients treat non-OK as an error); `source` tells new clients what they got.
  return withCors(json(buildCardRatesPayload(parsed, env), { status: 200 }), request, env);
};

/* ---------------- Gold & currency rates (Altın & Döviz cüzdanı) ---------------- */

// Free public feeds, no key, tried in order: Altınkaynak (jeweller's own buy/sell prices, gold +
// currencies), Harem Altın (socket.io price feed, one snapshot per request), Truncgil (gold +
// currencies), TCMB (currencies only). Items a source lacks are filled from the next ones.
const ALTINKAYNAK_GOLD_URL = 'https://static.altinkaynak.com/Gold';
const ALTINKAYNAK_CURRENCY_URL = 'https://static.altinkaynak.com/Currency';
// Engine.IO v4 over websocket; Workers open outbound websockets with fetch() on the https:// URL.
const HAREM_SOCKET_URL = 'https://hrmsocketonly.haremaltin.com/socket.io/?EIO=4&transport=websocket';
const MARKET_RATES_URL = 'https://finans.truncgil.com/v4/today.json';
const TCMB_TODAY_XML_URL = 'https://www.tcmb.gov.tr/kurlar/today.xml';
const MARKET_FETCH_TIMEOUT_MS = 8000;
// Per-isolate memory cache: repeated page opens do not hit the upstream feed every time.
const MARKET_RATES_CACHE_MS = 2 * 60 * 1000;
/** force=1 (manual refresh) only skips the cache when the cached copy is at least this old. */
const MARKET_RATES_FORCE_MIN_AGE_MS = 30 * 1000;
// JPY is left out on purpose: the Truncgil feed quotes it 100× off.
const MARKET_CURRENCY_CODES = ['USD', 'EUR', 'GBP', 'CHF', 'CAD', 'AUD', 'SAR', 'AED', 'RUB'];
const MARKET_GOLD_CODES = [
  'GRA', 'HAS', 'CEYREKALTIN', 'YARIMALTIN', 'TAMALTIN', 'CUMHURIYETALTINI', 'ATAALTIN', 'RESATALTIN',
  'IKIBUCUKALTIN', 'BESLIALTIN', 'GREMSEALTIN', 'YIA', '18AYARALTIN', '14AYARALTIN', 'GUMUS',
];
let marketRatesCache = { expiresAt: 0, cachedAt: 0, payload: null };

const readMarketNumber = (value) => {
  const number = typeof value === 'number' ? value : Number(String(value ?? '').trim().replace(',', '.'));
  return Number.isFinite(number) && number > 0 && number < 1e9 ? number : null;
};

const marketFetchInit = () => (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
  ? { signal: AbortSignal.timeout(MARKET_FETCH_TIMEOUT_MS) }
  : undefined);

// App asset code -> Altınkaynak code. Gremse is the 2.5 lira coin (ikibuçukluk); Altınkaynak lists
// Cumhuriyet/Ata as one item; "22 Ayar Hurda" is the 22k gram (bilezik) price.
const ALTINKAYNAK_CODES = {
  GRA: 'GA', HAS: 'HH', CEYREKALTIN: 'C', YARIMALTIN: 'Y', TAMALTIN: 'T', CUMHURIYETALTINI: 'A_T',
  ATAALTIN: 'A_T', RESATALTIN: 'R', IKIBUCUKALTIN: 'G', BESLIALTIN: 'A5', GREMSEALTIN: 'G',
  YIA: 'B', '18AYARALTIN': '18', '14AYARALTIN': '14', GUMUS: 'AG',
};

/** Altınkaynak numbers are Turkish text: "6.210" = 6210, "51,177" = 51.177, "68.702,82" = 68702.82. */
const readTurkishNumber = (value) => readMarketNumber(typeof value === 'string' ? value.trim().replace(/\./g, '').replace(',', '.') : value);

const parseAltinkaynakRates = (gold, currency) => {
  if (!Array.isArray(gold) || !Array.isArray(currency)) return null;
  const byCode = new Map();
  for (const entry of [...gold, ...currency]) {
    if (entry && typeof entry === 'object' && typeof entry.Kod === 'string' && !byCode.has(entry.Kod)) byCode.set(entry.Kod, entry);
  }
  const rates = {};
  let latest = null;
  const add = (code, sourceCode) => {
    const entry = byCode.get(sourceCode);
    if (!entry) return;
    const buying = readTurkishNumber(entry.Alis);
    const selling = readTurkishNumber(entry.Satis);
    if (!buying || !selling || selling < buying * 0.5 || selling > buying * 2) return;
    const change = Number(entry.Change);
    rates[code] = { buying, selling, change: Number.isFinite(change) && Math.abs(change) < 100 ? change : null };
    const time = /^(\d{2})\.(\d{2})\.(\d{4}) (\d{2}:\d{2}:\d{2})$/.exec(String(entry.GuncellenmeZamani || ''));
    const iso = time ? `${time[3]}-${time[2]}-${time[1]} ${time[4]}` : null;
    if (iso && (!latest || iso > latest)) latest = iso;
  };
  MARKET_CURRENCY_CODES.forEach((code) => add(code, code));
  Object.entries(ALTINKAYNAK_CODES).forEach(([code, sourceCode]) => add(code, sourceCode));
  if (!rates.USD || !rates.GRA) return null;
  return { rates, updatedAt: latest, source: 'altinkaynak' };
};

// App asset code -> Harem code (ALTIN = has gram, KULCEALTIN = gram altın). Harem has no 18k,
// Reşat, AED or RUB: those come from the next source.
const HAREM_CODES = {
  USD: 'USDTRY', EUR: 'EURTRY', GBP: 'GBPTRY', CHF: 'CHFTRY', CAD: 'CADTRY', AUD: 'AUDTRY', SAR: 'SARTRY',
  GRA: 'KULCEALTIN', HAS: 'ALTIN', CEYREKALTIN: 'CEYREK_YENI', YARIMALTIN: 'YARIM_YENI', TAMALTIN: 'TEK_YENI',
  CUMHURIYETALTINI: 'ATA_YENI', ATAALTIN: 'ATA_YENI', IKIBUCUKALTIN: 'GREMESE_YENI', GREMSEALTIN: 'GREMESE_YENI',
  BESLIALTIN: 'ATA5_YENI', YIA: 'AYAR22', '14AYARALTIN': 'AYAR14', GUMUS: 'GUMUSTRY',
};

const parseHaremRates = (data) => {
  if (!data || typeof data !== 'object') return null;
  const rates = {};
  let latest = null;
  for (const [code, sourceCode] of Object.entries(HAREM_CODES)) {
    const entry = data[sourceCode];
    if (!entry || typeof entry !== 'object') continue;
    const buying = readMarketNumber(entry.alis);
    const selling = readMarketNumber(entry.satis);
    if (!buying || !selling || selling < buying * 0.5 || selling > buying * 2) continue;
    // `kapanis` is the previous close of the selling price.
    const close = readMarketNumber(entry.kapanis);
    const change = close ? ((selling - close) / close) * 100 : null;
    rates[code] = { buying, selling, change: change !== null && Math.abs(change) < 20 ? Math.round(change * 100) / 100 : null };
    const time = /^(\d{2})-(\d{2})-(\d{4}) (\d{2}:\d{2}:\d{2})$/.exec(String(entry.tarih || ''));
    const iso = time ? `${time[3]}-${time[2]}-${time[1]} ${time[4]}` : null;
    if (iso && (!latest || iso > latest)) latest = iso;
  }
  if (!rates.USD || !rates.GRA) return null;
  return { rates, updatedAt: latest, source: 'harem' };
};

/** Opens the Harem socket, waits for the first "price_changed" snapshot, closes. */
const fetchHaremSnapshot = async () => {
  const response = await fetch(HAREM_SOCKET_URL, { headers: { Upgrade: 'websocket' }, ...marketFetchInit() });
  const socket = response.webSocket;
  if (!socket) throw new Error(`Harem socket refused (${response.status})`);
  socket.accept();
  try {
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Harem socket timeout')), MARKET_FETCH_TIMEOUT_MS);
      socket.addEventListener('message', (event) => {
        const text = typeof event.data === 'string' ? event.data : '';
        if (text.startsWith('0')) socket.send('40'); // open -> join the default namespace
        else if (text === '2') socket.send('3'); // ping -> pong
        else if (text.startsWith('42')) {
          try {
            const [name, payload] = JSON.parse(text.slice(2));
            if (name !== 'price_changed') return;
            clearTimeout(timer);
            resolve(payload?.data);
          } catch {
            // Ignore malformed frames; the timer still bounds the wait.
          }
        }
      });
      socket.addEventListener('close', () => { clearTimeout(timer); reject(new Error('Harem socket closed')); });
      socket.addEventListener('error', () => { clearTimeout(timer); reject(new Error('Harem socket error')); });
    });
  } finally {
    try { socket.close(1000, 'done'); } catch { /* already closed */ }
  }
};

const fetchJson = async (url) => {
  const response = await fetch(url, { ...marketFetchInit(), headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
};

/** Whitelisted assets only; a price is { buying, selling, change } in TL (change: daily %). */
const parseTruncgilRates = (data) => {
  if (!data || typeof data !== 'object') return null;
  const rates = {};
  for (const code of [...MARKET_CURRENCY_CODES, ...MARKET_GOLD_CODES]) {
    const entry = data[code];
    if (!entry || typeof entry !== 'object') continue;
    const buying = readMarketNumber(entry.Buying);
    const selling = readMarketNumber(entry.Selling);
    if (!buying && !selling) continue;
    const change = Number(entry.Change);
    rates[code] = { buying: buying ?? selling, selling: selling ?? buying, change: Number.isFinite(change) && Math.abs(change) < 100 ? change : null };
  }
  if (!rates.USD && !rates.GRA) return null;
  const updated = typeof data.Update_Date === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(data.Update_Date) ? data.Update_Date.slice(0, 19) : null;
  return { rates, updatedAt: updated, source: 'truncgil' };
};

/** TCMB indicative rates (no gold); JPY etc. are quoted per 100 units. */
const parseTcmbTodayXml = (xml) => {
  if (typeof xml !== 'string' || !xml.includes('<Currency')) return null;
  const rates = {};
  const blocks = xml.match(/<Currency\b[^>]*>[\s\S]*?<\/Currency>/g) || [];
  for (const block of blocks) {
    const code = (block.match(/CurrencyCode="([A-Z]{3})"/) || [])[1];
    if (!code || !MARKET_CURRENCY_CODES.includes(code)) continue;
    const read = (tag) => readMarketNumber((block.match(new RegExp(`<${tag}>([^<]*)</${tag}>`)) || [])[1]);
    const unit = read('Unit') || 1;
    const buying = read('BanknoteBuying') || read('ForexBuying');
    const selling = read('BanknoteSelling') || read('ForexSelling');
    if (!buying && !selling) continue;
    rates[code] = { buying: (buying ?? selling) / unit, selling: (selling ?? buying) / unit, change: null };
  }
  if (!rates.USD) return null;
  const dateMatch = xml.match(/Date="(\d{1,2})\/(\d{1,2})\/(\d{4})"/);
  const updated = dateMatch ? `${dateMatch[3]}-${dateMatch[1].padStart(2, '0')}-${dateMatch[2].padStart(2, '0')} 15:30:00` : null;
  return { rates, updatedAt: updated, source: 'tcmb' };
};

const loadTruncgil = async () => {
  // Truncgil drops the occasional connection: one retry.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return parseTruncgilRates(await fetchJson(MARKET_RATES_URL));
    } catch {
      // Retry once.
    }
  }
  return null;
};

const MARKET_LOADERS = [
  async () => {
    const [gold, currency] = await Promise.all([fetchJson(ALTINKAYNAK_GOLD_URL), fetchJson(ALTINKAYNAK_CURRENCY_URL)]);
    return parseAltinkaynakRates(gold, currency);
  },
  async () => parseHaremRates(await fetchHaremSnapshot()),
  loadTruncgil,
];

const MARKET_ALL_CODES = [...MARKET_CURRENCY_CODES, ...MARKET_GOLD_CODES];

const loadMarketRates = async () => {
  // First source that answers is the one shown; later sources only fill the items it lacks.
  let result = null;
  for (const load of MARKET_LOADERS) {
    if (result && MARKET_ALL_CODES.every((code) => result.rates[code])) break;
    let parsed = null;
    try {
      parsed = await load();
    } catch {
      parsed = null;
    }
    if (!parsed) continue;
    if (!result) {
      result = parsed;
      continue;
    }
    for (const code of MARKET_ALL_CODES) {
      if (!result.rates[code] && parsed.rates[code]) result.rates[code] = parsed.rates[code];
    }
  }
  if (result) return result;
  try {
    const response = await fetch(TCMB_TODAY_XML_URL, marketFetchInit());
    if (response.ok) return parseTcmbTodayXml(await response.text());
  } catch {
    // Every source failed.
  }
  return null;
};

const handleMarketRates = async (request, env) => {
  const authError = await ensureAuthorized(request, env);
  if (authError) return authError;
  if (request.method !== 'GET') {
    return withCors(json({ message: 'Method not allowed' }, { status: 405 }), request, env);
  }
  const now = Date.now();
  const force = new URL(request.url).searchParams.get('force') === '1';
  const cacheFresh = Boolean(marketRatesCache.payload && marketRatesCache.expiresAt > now);
  const forceAllowed = force && now - marketRatesCache.cachedAt >= MARKET_RATES_FORCE_MIN_AGE_MS;
  if (cacheFresh && !forceAllowed) {
    return withCors(json(marketRatesCache.payload, { status: 200 }), request, env);
  }
  const parsed = await loadMarketRates();
  if (!parsed) {
    // Upstream down: a recent cached copy is still better than nothing.
    if (marketRatesCache.payload) return withCors(json({ ...marketRatesCache.payload, stale: true }, { status: 200 }), request, env);
    return withCors(json({ message: 'Kur verisi şu an alınamadı. Biraz sonra tekrar dene.' }, { status: 502 }), request, env);
  }
  const payload = { ...parsed, fetchedAt: new Date(now).toISOString() };
  marketRatesCache = { expiresAt: now + MARKET_RATES_CACHE_MS, cachedAt: now, payload };
  return withCors(json(payload, { status: 200 }), request, env);
};

/* ---------------- Borsa (BIST + ABD) ---------------- */
// Primary: Yahoo Finance public chart/spark/search data (BIST and US, no key); every call is retried
// on the second Yahoo host. Backups: CNBC quotes (US stocks, indices, USD/TRY; also US valuation
// figures), İş Yatırım daily data (BIST stocks), Nasdaq (US charts and search).
const STOCK_UA_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
  Accept: 'application/json,text/plain,*/*',
};
const YAHOO_HOSTS = ['https://query1.finance.yahoo.com', 'https://query2.finance.yahoo.com'];
const STOCK_SYMBOL_PATTERN = /^\^?[A-Z0-9][A-Z0-9.=-]{0,19}$/;
const STOCK_MAX_SYMBOLS = 40;
const YAHOO_SPARK_BATCH = 20;
const STOCK_FETCH_TIMEOUT_MS = 8000;
const STOCK_QUOTE_CACHE_MS = 60 * 1000;
const STOCK_CHART_CACHE_MS = 5 * 60 * 1000;
const STOCK_SEARCH_CACHE_MS = 10 * 60 * 1000;
const STOCK_CACHE_MAX_ENTRIES = 600;
// Yahoo ranges -> bar size. Daily and longer ranges also return dividends.
const STOCK_CHART_RANGES = { '1d': '5m', '5d': '30m', '1mo': '1d', '3mo': '1d', '6mo': '1d', '1y': '1d', '5y': '1wk' };
const STOCK_CHART_MAX_POINTS = 400;
const STOCK_SPARK_POINTS = 48;
// Yahoo symbols -> CNBC symbols (indices / FX); plain US tickers map as-is (class shares use a dot).
const CNBC_SYMBOLS = { 'XU100.IS': '.XU100', 'XU030.IS': '.XU030', '^GSPC': '.SPX', '^IXIC': '.IXIC', '^DJI': '.DJI', 'USDTRY=X': 'TRY=' };
const US_SEARCH_EXCHANGES = new Set(['NMS', 'NYQ', 'NGM', 'NCM', 'ASE', 'PCX', 'BTS', 'NAS', 'NYS', 'NSQ', 'NYSE', 'NASDAQ']);
const stockCache = new Map();

const stockCacheGet = (key) => {
  const entry = stockCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    stockCache.delete(key);
    return null;
  }
  return entry.value;
};

const stockCacheSet = (key, value, ttlMs) => {
  if (stockCache.size >= STOCK_CACHE_MAX_ENTRIES) stockCache.delete(stockCache.keys().next().value);
  stockCache.set(key, { value, expiresAt: Date.now() + ttlMs });
};

const stockNumber = (value) => {
  const number = typeof value === 'number' ? value : Number(String(value ?? '').replace(/[,%$+\s]/g, ''));
  return Number.isFinite(number) ? number : null;
};

const fetchStockJson = async (url) => {
  const response = await fetch(url, { headers: STOCK_UA_HEADERS, signal: AbortSignal.timeout(STOCK_FETCH_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
};

const fetchYahooJson = async (path) => {
  let lastError = null;
  for (const host of YAHOO_HOSTS) {
    try {
      return await fetchStockJson(`${host}${path}`);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error('Yahoo unavailable');
};

const normalizeStockSymbols = (raw) => {
  const symbols = [];
  for (const part of String(raw || '').split(',')) {
    const symbol = part.trim().toUpperCase();
    if (STOCK_SYMBOL_PATTERN.test(symbol) && !symbols.includes(symbol)) symbols.push(symbol);
  }
  return symbols.slice(0, STOCK_MAX_SYMBOLS);
};

const isBistSymbol = (symbol) => symbol.endsWith('.IS');
const isBistStock = (symbol) => isBistSymbol(symbol) && !/^XU\d{3}\.IS$/.test(symbol);

/** Every n-th value so a series has at most `max` points (last value always kept). */
const thinSeries = (values, max) => {
  if (values.length <= max) return values;
  const step = values.length / max;
  const out = [];
  for (let index = 0; index < max - 1; index += 1) out.push(values[Math.floor(index * step)]);
  out.push(values[values.length - 1]);
  return out;
};

const tradingState = (meta, nowSeconds) => {
  const regular = meta?.currentTradingPeriod?.regular;
  if (!regular || !Number.isFinite(regular.start) || !Number.isFinite(regular.end)) return null;
  return nowSeconds >= regular.start && nowSeconds < regular.end ? 'open' : 'closed';
};

const cleanName = (value) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, 80) : '');

/** One Yahoo spark/chart response -> quote (prices in the instrument's currency). */
const quoteFromYahoo = (response, nowSeconds) => {
  const meta = response?.meta;
  const price = stockNumber(meta?.regularMarketPrice);
  if (!meta || typeof meta.symbol !== 'string' || price === null || price <= 0) return null;
  const previousClose = stockNumber(meta.previousClose) ?? stockNumber(meta.chartPreviousClose);
  const closes = (response?.indicators?.quote?.[0]?.close || []).map(stockNumber).filter((value) => value !== null && value > 0);
  const change = previousClose ? price - previousClose : null;
  return {
    symbol: meta.symbol.toUpperCase(),
    name: cleanName(meta.longName) || cleanName(meta.shortName) || meta.symbol,
    shortName: cleanName(meta.shortName) || null,
    currency: typeof meta.currency === 'string' ? meta.currency.toUpperCase().slice(0, 3) : null,
    exchange: cleanName(meta.fullExchangeName) || null,
    type: typeof meta.instrumentType === 'string' ? meta.instrumentType : null,
    price,
    previousClose,
    change,
    changePercent: change !== null && previousClose ? (change / previousClose) * 100 : null,
    dayHigh: stockNumber(meta.regularMarketDayHigh),
    dayLow: stockNumber(meta.regularMarketDayLow),
    yearHigh: stockNumber(meta.fiftyTwoWeekHigh),
    yearLow: stockNumber(meta.fiftyTwoWeekLow),
    volume: stockNumber(meta.regularMarketVolume),
    marketTime: Number.isFinite(meta.regularMarketTime) ? meta.regularMarketTime * 1000 : null,
    marketState: tradingState(meta, nowSeconds),
    spark: thinSeries(closes, STOCK_SPARK_POINTS),
    source: 'yahoo',
  };
};

const loadYahooQuotes = async (symbols) => {
  const quotes = {};
  const nowSeconds = Date.now() / 1000;
  const batches = [];
  for (let index = 0; index < symbols.length; index += YAHOO_SPARK_BATCH) batches.push(symbols.slice(index, index + YAHOO_SPARK_BATCH));
  await Promise.all(batches.map(async (batch) => {
    try {
      const data = await fetchYahooJson(`/v7/finance/spark?symbols=${batch.map(encodeURIComponent).join(',')}&range=1d&interval=15m`);
      for (const item of data?.spark?.result || []) {
        const quote = quoteFromYahoo(item?.response?.[0], nowSeconds);
        if (quote && batch.includes(quote.symbol)) quotes[quote.symbol] = quote;
      }
    } catch {
      // Backups below cover the batch.
    }
  }));
  return quotes;
};

const cnbcSymbolOf = (symbol) => CNBC_SYMBOLS[symbol] || (isBistSymbol(symbol) || symbol.includes('=') || symbol.startsWith('^') ? null : symbol.replace('-', '.'));

const cnbcQuoteUrl = (cnbcSymbols) => `https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?symbols=${cnbcSymbols.map(encodeURIComponent).join('%7C')}&requestMethod=itv&noform=1&partnerId=2&fund=1&exthrs=1&output=json&events=1`;

const loadCnbcRaw = async (cnbcSymbols) => {
  if (!cnbcSymbols.length) return [];
  const data = await fetchStockJson(cnbcQuoteUrl(cnbcSymbols));
  const list = data?.FormattedQuoteResult?.FormattedQuote;
  return Array.isArray(list) ? list.filter((item) => item && item.code === 0) : [];
};

const loadCnbcQuotes = async (symbols) => {
  const map = new Map();
  symbols.forEach((symbol) => {
    const cnbc = cnbcSymbolOf(symbol);
    if (cnbc) map.set(cnbc, symbol);
  });
  const quotes = {};
  try {
    for (const item of await loadCnbcRaw([...map.keys()])) {
      const symbol = map.get(item.symbol);
      const price = stockNumber(item.last);
      if (!symbol || price === null || price <= 0) continue;
      const previousClose = stockNumber(item.previous_day_closing);
      const change = stockNumber(item.change) ?? (previousClose ? price - previousClose : null);
      quotes[symbol] = {
        symbol,
        name: cleanName(item.name) || symbol,
        shortName: cleanName(item.shortName) || null,
        currency: typeof item.currencyCode === 'string' ? item.currencyCode.slice(0, 3) : (symbol === 'USDTRY=X' ? 'TRY' : null),
        exchange: cleanName(item.exchange) || null,
        type: null,
        price,
        previousClose,
        change,
        changePercent: stockNumber(item.change_pct),
        dayHigh: stockNumber(item.high),
        dayLow: stockNumber(item.low),
        yearHigh: stockNumber(item.yrhiprice),
        yearLow: stockNumber(item.yrloprice),
        volume: stockNumber(item.volume),
        marketTime: null,
        marketState: null,
        spark: [],
        source: 'cnbc',
      };
    }
  } catch {
    // Nothing more to try for these.
  }
  return quotes;
};

const isyDate = (date) => `${String(date.getUTCDate()).padStart(2, '0')}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${date.getUTCFullYear()}`;

/** İş Yatırım daily rows (oldest first) for a BIST stock code; [] when unavailable. */
const loadIsyRows = async (symbol, days) => {
  const code = symbol.replace(/\.IS$/, '');
  const end = new Date(Date.now() + 3 * 60 * 60 * 1000);
  const start = new Date(end.getTime() - days * 24 * 60 * 60 * 1000);
  const data = await fetchStockJson(`https://www.isyatirim.com.tr/_layouts/15/Isyatirim.Website/Common/Data.aspx/HisseTekil?hisse=${encodeURIComponent(code)}&startdate=${isyDate(start)}&enddate=${isyDate(end)}`);
  const rows = Array.isArray(data?.value) ? data.value : [];
  return rows
    .map((row) => {
      const match = /^(\d{2})-(\d{2})-(\d{4})$/.exec(String(row?.HGDG_TARIH || ''));
      const close = stockNumber(row?.HGDG_KAPANIS);
      if (!match || close === null || close <= 0) return null;
      return { time: Date.UTC(Number(match[3]), Number(match[2]) - 1, Number(match[1]), 15), close, low: stockNumber(row.HGDG_MIN), high: stockNumber(row.HGDG_MAX) };
    })
    .filter(Boolean)
    .sort((a, b) => a.time - b.time);
};

const loadIsyQuotes = async (symbols) => {
  const quotes = {};
  await Promise.all(symbols.filter(isBistStock).slice(0, 20).map(async (symbol) => {
    try {
      const rows = await loadIsyRows(symbol, 14);
      const last = rows[rows.length - 1];
      if (!last) return;
      const previous = rows[rows.length - 2] || null;
      const change = previous ? last.close - previous.close : null;
      quotes[symbol] = {
        symbol,
        name: symbol.replace(/\.IS$/, ''),
        shortName: null,
        currency: 'TRY',
        exchange: 'Borsa İstanbul',
        type: 'EQUITY',
        price: last.close,
        previousClose: previous ? previous.close : null,
        change,
        changePercent: change !== null && previous.close ? (change / previous.close) * 100 : null,
        dayHigh: last.high,
        dayLow: last.low,
        yearHigh: null,
        yearLow: null,
        volume: null,
        marketTime: last.time,
        marketState: null,
        spark: [],
        source: 'isyatirim',
      };
    } catch {
      // Not available.
    }
  }));
  return quotes;
};

const handleStockQuotes = async (request, env) => {
  const authError = await ensureAuthorized(request, env);
  if (authError) return authError;
  const symbols = normalizeStockSymbols(new URL(request.url).searchParams.get('symbols'));
  if (!symbols.length) return withCors(json({ message: 'Hisse kodu gerekli.' }, { status: 400 }), request, env);

  const quotes = {};
  const pending = [];
  symbols.forEach((symbol) => {
    const cached = stockCacheGet(`q:${symbol}`);
    if (cached) quotes[symbol] = cached;
    else pending.push(symbol);
  });
  if (pending.length) {
    const fresh = await loadYahooQuotes(pending);
    let missing = pending.filter((symbol) => !fresh[symbol]);
    if (missing.length) Object.assign(fresh, await loadCnbcQuotes(missing));
    missing = pending.filter((symbol) => !fresh[symbol]);
    if (missing.length) Object.assign(fresh, await loadIsyQuotes(missing));
    Object.values(fresh).forEach((quote) => {
      stockCacheSet(`q:${quote.symbol}`, quote, STOCK_QUOTE_CACHE_MS);
      quotes[quote.symbol] = quote;
    });
  }
  const missing = symbols.filter((symbol) => !quotes[symbol]);
  return withCors(json({ quotes, missing, fetchedAt: new Date().toISOString() }, { status: 200 }), request, env);
};

const dividendsFrom = (events) => Object.values(events?.dividends || {})
  .map((item) => ({ time: Number(item?.date) * 1000, amount: stockNumber(item?.amount) }))
  .filter((item) => Number.isFinite(item.time) && item.amount !== null && item.amount > 0)
  .sort((a, b) => a.time - b.time)
  .slice(-40);

const RANGE_DAYS = { '1mo': 31, '3mo': 92, '6mo': 183, '1y': 366, '5y': 1830 };

const loadYahooChart = async (symbol, range) => {
  const interval = STOCK_CHART_RANGES[range];
  const data = await fetchYahooJson(`/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=${interval}&events=div`);
  const result = data?.chart?.result?.[0];
  const quote = quoteFromYahoo(result, Date.now() / 1000);
  if (!quote) return null;
  const times = result.timestamp || [];
  const closes = result.indicators?.quote?.[0]?.close || [];
  const points = [];
  times.forEach((time, index) => {
    const close = stockNumber(closes[index]);
    if (Number.isFinite(time) && close !== null && close > 0) points.push([time * 1000, close]);
  });
  // A chart's previous close is the close before its first point (only meaningful for 1d).
  return { symbol, range, quote: { ...quote, spark: [] }, points: thinSeries(points, STOCK_CHART_MAX_POINTS), basePrice: stockNumber(result.meta?.chartPreviousClose), dividends: dividendsFrom(result.events), source: 'yahoo' };
};

const loadNasdaqChart = async (symbol, range) => {
  const days = RANGE_DAYS[range];
  if (!days || isBistSymbol(symbol) || symbol.startsWith('^') || symbol.includes('=')) return null;
  const to = new Date();
  const from = new Date(to.getTime() - days * 24 * 60 * 60 * 1000);
  const iso = (date) => date.toISOString().slice(0, 10);
  const assetClass = ['SPY', 'QQQ', 'VT', 'VOO', 'IVV', 'DIA'].includes(symbol) ? 'etf' : 'stocks';
  const data = await fetchStockJson(`https://api.nasdaq.com/api/quote/${encodeURIComponent(symbol.replace('-', '.'))}/chart?assetclass=${assetClass}&fromdate=${iso(from)}&todate=${iso(to)}`);
  const rows = Array.isArray(data?.data?.chart) ? data.data.chart : [];
  const points = rows
    .map((row) => [Number(row?.x), stockNumber(row?.y ?? row?.z?.close)])
    .filter(([time, close]) => Number.isFinite(time) && close !== null && close > 0)
    .sort((a, b) => a[0] - b[0]);
  return points.length ? { symbol, range, quote: null, points: thinSeries(points, STOCK_CHART_MAX_POINTS), basePrice: null, dividends: [], source: 'nasdaq' } : null;
};

const loadIsyChart = async (symbol, range) => {
  const days = RANGE_DAYS[range];
  if (!days || !isBistStock(symbol)) return null;
  const rows = await loadIsyRows(symbol, days);
  const points = rows.map((row) => [row.time, row.close]);
  return points.length ? { symbol, range, quote: null, points: thinSeries(points, STOCK_CHART_MAX_POINTS), basePrice: null, dividends: [], source: 'isyatirim' } : null;
};

const handleStockChart = async (request, env) => {
  const authError = await ensureAuthorized(request, env);
  if (authError) return authError;
  const params = new URL(request.url).searchParams;
  const [symbol] = normalizeStockSymbols(params.get('symbol'));
  const range = String(params.get('range') || '1mo');
  if (!symbol || !STOCK_CHART_RANGES[range]) return withCors(json({ message: 'Geçersiz hisse ya da aralık.' }, { status: 400 }), request, env);
  const key = `c:${symbol}:${range}`;
  const cached = stockCacheGet(key);
  if (cached) return withCors(json(cached, { status: 200 }), request, env);
  let chart = null;
  for (const load of [loadYahooChart, loadIsyChart, loadNasdaqChart]) {
    try {
      chart = await load(symbol, range);
    } catch {
      chart = null;
    }
    if (chart) break;
  }
  if (!chart) return withCors(json({ message: 'Grafik verisi şu an alınamadı.' }, { status: 502 }), request, env);
  const payload = { ...chart, fetchedAt: new Date().toISOString() };
  stockCacheSet(key, payload, range === '1d' ? STOCK_QUOTE_CACHE_MS : STOCK_CHART_CACHE_MS);
  return withCors(json(payload, { status: 200 }), request, env);
};

/** US valuation figures from CNBC (BIST stocks have none here). */
const handleStockProfile = async (request, env) => {
  const authError = await ensureAuthorized(request, env);
  if (authError) return authError;
  const [symbol] = normalizeStockSymbols(new URL(request.url).searchParams.get('symbol'));
  if (!symbol) return withCors(json({ message: 'Hisse kodu gerekli.' }, { status: 400 }), request, env);
  const key = `p:${symbol}`;
  const cached = stockCacheGet(key);
  if (cached) return withCors(json(cached, { status: 200 }), request, env);
  const cnbc = isBistSymbol(symbol) || symbol.startsWith('^') || symbol.includes('=') ? null : cnbcSymbolOf(symbol);
  let profile = { symbol, available: false };
  if (cnbc) {
    try {
      const [item] = await loadCnbcRaw([cnbc]);
      if (item) {
        const yieldText = String(item.dividendyield || '').trim();
        profile = {
          symbol,
          available: true,
          pe: stockNumber(item.pe),
          eps: stockNumber(item.eps),
          marketCap: cleanName(item.mktcapView) || null,
          dividendYield: yieldText ? stockNumber(yieldText) : null,
          beta: stockNumber(item.beta),
          source: 'cnbc',
        };
      }
    } catch {
      // Profile stays unavailable.
    }
  }
  stockCacheSet(key, profile, STOCK_SEARCH_CACHE_MS);
  return withCors(json(profile, { status: 200 }), request, env);
};

const foldTurkish = (text) => text.replace(/[çÇğĞıİöÖşŞüÜ]/g, (ch) => ({ ç: 'c', Ç: 'C', ğ: 'g', Ğ: 'G', ı: 'i', İ: 'I', ö: 'o', Ö: 'O', ş: 's', Ş: 'S', ü: 'u', Ü: 'U' })[ch]);

const searchYahoo = async (query) => {
  let data = await fetchYahooJson(`/v1/finance/search?q=${encodeURIComponent(query)}&quotesCount=12&newsCount=0&listsCount=0`);
  // Yahoo's index has Turkish names without diacritics ("Turk Hava Yollari").
  if (!data?.quotes?.length && foldTurkish(query) !== query) {
    data = await fetchYahooJson(`/v1/finance/search?q=${encodeURIComponent(foldTurkish(query))}&quotesCount=12&newsCount=0&listsCount=0`);
  }
  return (Array.isArray(data?.quotes) ? data.quotes : [])
    .filter((item) => typeof item?.symbol === 'string' && ['EQUITY', 'ETF', 'INDEX'].includes(item.quoteType))
    .filter((item) => item.exchange === 'IST' || US_SEARCH_EXCHANGES.has(item.exchange) || item.quoteType === 'INDEX')
    .map((item) => ({
      symbol: item.symbol.toUpperCase(),
      name: cleanName(item.longname) || cleanName(item.shortname) || item.symbol,
      exchange: cleanName(item.exchDisp) || cleanName(item.exchange) || null,
      type: item.quoteType,
    }))
    .filter((item) => STOCK_SYMBOL_PATTERN.test(item.symbol));
};

const searchNasdaq = async (query) => {
  const data = await fetchStockJson(`https://api.nasdaq.com/api/autocomplete/slookup/10?search=${encodeURIComponent(query)}`);
  return (Array.isArray(data?.data) ? data.data : [])
    .filter((item) => typeof item?.symbol === 'string' && ['STOCKS', 'ETF'].includes(item.asset))
    .map((item) => ({ symbol: item.symbol.toUpperCase().replace('.', '-'), name: cleanName(item.name) || item.symbol, exchange: cleanName(item.exchange) || null, type: item.asset === 'ETF' ? 'ETF' : 'EQUITY' }))
    .filter((item) => STOCK_SYMBOL_PATTERN.test(item.symbol));
};

const handleStockSearch = async (request, env) => {
  const authError = await ensureAuthorized(request, env);
  if (authError) return authError;
  const query = String(new URL(request.url).searchParams.get('q') || '').trim().slice(0, 60);
  if (query.length < 1) return withCors(json({ results: [] }, { status: 200 }), request, env);
  const key = `s:${query.toLocaleLowerCase('tr-TR')}`;
  const cached = stockCacheGet(key);
  if (cached) return withCors(json(cached, { status: 200 }), request, env);
  let results = null;
  let source = 'yahoo';
  try {
    results = await searchYahoo(query);
  } catch {
    results = null;
  }
  if (!results) {
    try {
      results = await searchNasdaq(query);
      source = 'nasdaq';
    } catch {
      return withCors(json({ message: 'Arama şu an yapılamadı.' }, { status: 502 }), request, env);
    }
  }
  const payload = { results: results.slice(0, 12), source };
  stockCacheSet(key, payload, STOCK_SEARCH_CACHE_MS);
  return withCors(json(payload, { status: 200 }), request, env);
};

// --- IGDB (Oyunlar: arama ve Backloggd içe aktarma eşleştirmesi) ---
// Secrets: IGDB_CLIENT_ID, IGDB_CLIENT_SECRET (Twitch developer app). The app token is cached per isolate.
const IGDB_TOKEN_URL = 'https://id.twitch.tv/oauth2/token';
const IGDB_API_URL = 'https://api.igdb.com/v4';
const IGDB_TIMEOUT_MS = 10000;
const IGDB_MAX_LOOKUP = 50;
const IGDB_SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,119}$/;
const IGDB_IMAGE_ID_PATTERN = /^[A-Za-z0-9_-]{1,40}$/;
const IGDB_GAME_FIELDS = 'fields name,slug,first_release_date,release_dates.date,release_dates.human,cover.image_id,platforms.name,platforms.abbreviation,genres.name,summary;';
const IGDB_HOUR_SECONDS = 3600;
let igdbTokenCache = { token: '', expiresAt: 0 };

const getIgdbCredentials = (env) => ({
  clientId: String(env.IGDB_CLIENT_ID || '').trim(),
  clientSecret: String(env.IGDB_CLIENT_SECRET || '').trim(),
});

const getIgdbToken = async (env, forceRefresh) => {
  if (!forceRefresh && igdbTokenCache.token && igdbTokenCache.expiresAt > Date.now()) return igdbTokenCache.token;
  const { clientId, clientSecret } = getIgdbCredentials(env);
  const tokenUrl = new URL(IGDB_TOKEN_URL);
  tokenUrl.searchParams.set('client_id', clientId);
  tokenUrl.searchParams.set('client_secret', clientSecret);
  tokenUrl.searchParams.set('grant_type', 'client_credentials');
  const response = await fetch(tokenUrl.toString(), { method: 'POST', signal: AbortSignal.timeout(IGDB_TIMEOUT_MS) });
  const payload = await response.json().catch(() => null);
  if (!response.ok || typeof payload?.access_token !== 'string') {
    throw new Error(`IGDB token request failed (${response.status})`);
  }
  const ttlSeconds = Number(payload.expires_in) || 3600;
  igdbTokenCache = { token: payload.access_token, expiresAt: Date.now() + Math.max(60, ttlSeconds - 300) * 1000 };
  return igdbTokenCache.token;
};

/** POSTs an Apicalypse query; a rejected (expired/revoked) token is refreshed once. */
const igdbQuery = async (env, endpoint, body) => {
  const { clientId } = getIgdbCredentials(env);
  const send = async (forceRefresh) => fetch(`${IGDB_API_URL}/${endpoint}`, {
    method: 'POST',
    headers: {
      'Client-ID': clientId,
      Authorization: `Bearer ${await getIgdbToken(env, forceRefresh)}`,
      Accept: 'application/json',
      'Content-Type': 'text/plain',
    },
    body,
    signal: AbortSignal.timeout(IGDB_TIMEOUT_MS),
  });
  let response = await send(false);
  if (response.status === 401) {
    igdbTokenCache = { token: '', expiresAt: 0 };
    response = await send(true);
  }
  const payload = await response.json().catch(() => null);
  return { ok: response.ok, status: response.status, payload };
};

const igdbCoverUrl = (imageId) => (typeof imageId === 'string' && IGDB_IMAGE_ID_PATTERN.test(imageId)
  ? `https://images.igdb.com/igdb/image/upload/t_cover_big/${imageId}.jpg`
  : undefined);

const uniqueNames = (list, pick, limit) => {
  const names = [];
  (Array.isArray(list) ? list : []).forEach((entry) => {
    const name = String(pick(entry) || '').trim().slice(0, 60);
    if (name && !names.includes(name)) names.push(name);
  });
  return names.slice(0, limit);
};

/** Only the fields the apps use, with bounded sizes. */
const pickIgdbGame = (game) => {
  if (!game || typeof game.id !== 'number' || typeof game.name !== 'string' || !game.name.trim()) return null;
  const releaseDates = (Array.isArray(game.release_dates) ? game.release_dates : []).filter((entry) => entry && typeof entry === 'object');
  // first_release_date (unix seconds); for unannounced dates IGDB only has a "human" label such as "TBD" or "Q3 2027".
  const releaseSeconds = typeof game.first_release_date === 'number' && game.first_release_date > 0
    ? game.first_release_date
    : undefined;
  const humanFor = (seconds) => releaseDates.find((entry) => entry.date === seconds && typeof entry.human === 'string')?.human;
  const undatedHuman = releaseDates.find((entry) => typeof entry.date !== 'number' && typeof entry.human === 'string')?.human;
  const releaseText = String((releaseSeconds ? humanFor(releaseSeconds) : undatedHuman) || '').trim().slice(0, 40) || undefined;
  const year = releaseSeconds ? new Date(releaseSeconds * 1000).getUTCFullYear() : undefined;
  return {
    igdbId: game.id,
    slug: typeof game.slug === 'string' && IGDB_SLUG_PATTERN.test(game.slug) ? game.slug : undefined,
    title: game.name.trim().slice(0, 200),
    year: Number.isInteger(year) && year > 1950 && year < 2200 ? year : undefined,
    releaseDate: releaseSeconds ? releaseSeconds * 1000 : undefined,
    releaseText,
    coverUrl: igdbCoverUrl(game.cover?.image_id),
    platforms: uniqueNames(game.platforms, (entry) => entry?.abbreviation || entry?.name, 16),
    genres: uniqueNames(game.genres, (entry) => entry?.name, 6),
    summary: typeof game.summary === 'string' ? game.summary.trim().slice(0, 1200) : undefined,
  };
};

/** IGDB 401/403 means OUR credentials are rejected, not the user's session (same rule as TMDb). */
const igdbUpstreamError = (result, request, env) => withCors(json({
  message: result.status === 401 || result.status === 403
    ? 'IGDB servisi isteği reddetti (sunucu anahtarı). Daha sonra tekrar deneyin.'
    : `IGDB isteği başarısız (${result.status})`,
}, { status: result.status === 401 || result.status === 403 ? 502 : result.status }), request, env);

const ensureIgdbReady = async (request, env) => {
  const authError = await ensureAuthorized(request, env);
  if (authError) return authError;
  if (request.method !== 'GET') {
    return withCors(json({ message: 'Method not allowed' }, { status: 405 }), request, env);
  }
  const { clientId, clientSecret } = getIgdbCredentials(env);
  if (!clientId || !clientSecret) {
    return withCors(json({ message: 'IGDB anahtarları eksik.' }, { status: 500 }), request, env);
  }
  return null;
};

/** Seconds → hours, rounded to 0.5; 0 / missing → undefined. */
const ttbHours = (seconds) => (typeof seconds === 'number' && seconds > 0
  ? Math.max(0.5, Math.round((seconds / IGDB_HOUR_SECONDS) * 2) / 2)
  : undefined);

/**
 * Adds IGDB's player-submitted "time to beat" (game_time_to_beats; values in seconds) as
 * ttb: { hastily, normally, completely } in hours. Best effort: a failure leaves the games as they are.
 */
const attachTimeToBeat = async (env, games) => {
  const ids = games.map((game) => game.igdbId).filter((id) => Number.isInteger(id));
  if (!ids.length) return games;
  try {
    const result = await igdbQuery(env, 'game_time_to_beats', `fields game_id,hastily,normally,completely; where game_id = (${ids.join(',')}); limit ${ids.length};`);
    if (!result.ok || !Array.isArray(result.payload)) return games;
    const byGame = new Map();
    result.payload.forEach((row) => {
      if (!row || !Number.isInteger(row.game_id)) return;
      const ttb = { hastily: ttbHours(row.hastily), normally: ttbHours(row.normally), completely: ttbHours(row.completely) };
      if (ttb.hastily || ttb.normally || ttb.completely) byGame.set(row.game_id, ttb);
    });
    return games.map((game) => (byGame.has(game.igdbId) ? { ...game, ttb: byGame.get(game.igdbId) } : game));
  } catch (error) {
    console.warn('IGDB time-to-beat failed:', (error && error.message) || String(error));
    return games;
  }
};

const runIgdbGamesQuery = async (request, env, body) => {
  try {
    const result = await igdbQuery(env, 'games', body);
    if (!result.ok) return igdbUpstreamError(result, request, env);
    const picked = (Array.isArray(result.payload) ? result.payload : []).map(pickIgdbGame).filter(Boolean);
    const games = await attachTimeToBeat(env, picked);
    // schema 2 = release dates + time to beat included; the apps only mark games as synced on schema >= 2.
    return withCors(json({ games, schema: 2 }), request, env);
  } catch (error) {
    console.warn('IGDB request failed:', (error && error.message) || String(error));
    return withCors(json({ message: 'IGDB servisine bağlanılamadı.' }, { status: 502 }), request, env);
  }
};

/** GET /igdb/search?q=zelda → { games: [...] } (main games only, no editions/ports). */
const handleIgdbSearch = async (request, env) => {
  const readyError = await ensureIgdbReady(request, env);
  if (readyError) return readyError;
  const url = new URL(request.url);
  // Quotes/backslashes would break out of the Apicalypse string; the rest is plain search text.
  const query = String(url.searchParams.get('q') || '').replace(/["\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
  if (query.length < 2) {
    return withCors(json({ message: 'Arama en az 2 karakter olmalı.' }, { status: 400 }), request, env);
  }
  return runIgdbGamesQuery(request, env, `search "${query}"; ${IGDB_GAME_FIELDS} where version_parent = null; limit 20;`);
};

/** GET /igdb/lookup?ids=1,2&slugs=a,b → { games: [...] } (at most 50 ids + slugs in total). */
const handleIgdbLookup = async (request, env) => {
  const readyError = await ensureIgdbReady(request, env);
  if (readyError) return readyError;
  const url = new URL(request.url);
  const splitParam = (name) => String(url.searchParams.get(name) || '').split(',').map((value) => value.trim()).filter(Boolean);
  const ids = splitParam('ids');
  const slugs = splitParam('slugs').map((value) => value.toLowerCase());
  if (ids.some((value) => !/^\d{1,10}$/.test(value)) || slugs.some((value) => !IGDB_SLUG_PATTERN.test(value))) {
    return withCors(json({ message: 'ids veya slugs parametresi geçersiz.' }, { status: 400 }), request, env);
  }
  if (!ids.length && !slugs.length) {
    return withCors(json({ message: 'ids veya slugs parametresi gerekli.' }, { status: 400 }), request, env);
  }
  if (ids.length + slugs.length > IGDB_MAX_LOOKUP) {
    return withCors(json({ message: `Tek seferde en fazla ${IGDB_MAX_LOOKUP} oyun sorgulanabilir.` }, { status: 413 }), request, env);
  }
  const conditions = [];
  if (ids.length) conditions.push(`id = (${ids.join(',')})`);
  if (slugs.length) conditions.push(`slug = (${slugs.map((slug) => `"${slug}"`).join(',')})`);
  return runIgdbGamesQuery(request, env, `${IGDB_GAME_FIELDS} where ${conditions.join(' | ')}; limit ${IGDB_MAX_LOOKUP};`);
};

/** GET /igdb/platforms?ids=6,48 → { platforms: [{ id, name }] } (short name: abbreviation, else the full name). */
const handleIgdbPlatforms = async (request, env) => {
  const readyError = await ensureIgdbReady(request, env);
  if (readyError) return readyError;
  const ids = String(new URL(request.url).searchParams.get('ids') || '').split(',').map((value) => value.trim()).filter(Boolean);
  if (!ids.length || ids.length > IGDB_MAX_LOOKUP || ids.some((value) => !/^\d{1,6}$/.test(value))) {
    return withCors(json({ message: 'ids parametresi geçersiz.' }, { status: 400 }), request, env);
  }
  try {
    const result = await igdbQuery(env, 'platforms', `fields name,abbreviation; where id = (${ids.join(',')}); limit ${IGDB_MAX_LOOKUP};`);
    if (!result.ok) return igdbUpstreamError(result, request, env);
    const platforms = (Array.isArray(result.payload) ? result.payload : [])
      .map((entry) => ({ id: entry?.id, name: String(entry?.abbreviation || entry?.name || '').trim().slice(0, 60) }))
      .filter((entry) => Number.isInteger(entry.id) && entry.name);
    return withCors(json({ platforms }), request, env);
  } catch (error) {
    console.warn('IGDB platforms failed:', (error && error.message) || String(error));
    return withCors(json({ message: 'IGDB servisine bağlanılamadı.' }, { status: 502 }), request, env);
  }
};

// --- Steam (Oyunlar: oynama saatleri) ---
// Secret: STEAM_API_KEY (https://steamcommunity.com/dev/apikey). The user's Steam privacy setting
// "Game details" must be Public, otherwise GetOwnedGames returns no games.
const STEAM_API_URL = 'https://api.steampowered.com';
const STEAM_TIMEOUT_MS = 10000;
const STEAM_ID_PATTERN = /^7656119\d{10}$/;
const STEAM_VANITY_PATTERN = /^[A-Za-z0-9_-]{2,32}$/;
const STEAM_MAX_GAMES = 3000;
const STEAM_MAX_IGDB_MAPPED = 1000;
const STEAM_MAX_WISHLIST = 1000;
const STEAM_STORE_BATCH = 100;

/** Profile link, 17-digit SteamID64 or custom URL name → { steamId } | { vanity } | null. */
const parseSteamProfile = (raw) => {
  const text = String(raw || '').trim().slice(0, 200);
  const fromUrl = /steamcommunity\.com\/(profiles|id)\/([^/?#\s]+)/i.exec(text);
  if (fromUrl) {
    if (fromUrl[1].toLowerCase() === 'profiles') return STEAM_ID_PATTERN.test(fromUrl[2]) ? { steamId: fromUrl[2] } : null;
    return STEAM_VANITY_PATTERN.test(fromUrl[2]) ? { vanity: fromUrl[2] } : null;
  }
  if (STEAM_ID_PATTERN.test(text)) return { steamId: text };
  if (STEAM_VANITY_PATTERN.test(text)) return { vanity: text };
  return null;
};

/** Never log the URL: it carries the key. */
const steamGet = async (env, path, params) => {
  const url = new URL(`${STEAM_API_URL}/${path}`);
  url.searchParams.set('key', String(env.STEAM_API_KEY || '').trim());
  Object.entries(params).forEach(([name, value]) => url.searchParams.set(name, String(value)));
  const response = await fetch(url.toString(), { signal: AbortSignal.timeout(STEAM_TIMEOUT_MS) });
  const payload = await response.json().catch(() => null);
  return { ok: response.ok, status: response.status, payload };
};

const steamUpstreamError = (result, request, env) => withCors(json({
  message: result.status === 401 || result.status === 403
    ? 'Steam servisi isteği reddetti (sunucu anahtarı).'
    : `Steam isteği başarısız (${result.status})`,
}, { status: 502 }), request, env);

/**
 * Steam app id → IGDB game id via IGDB external_games (uid = app id). The docs mark `category` as
 * deprecated in favour of `external_game_source`; both are tried (Steam = 1) and the one that answers is kept.
 */
const mapSteamAppsToIgdb = async (env, appIds) => {
  const map = new Map();
  const { clientId, clientSecret } = getIgdbCredentials(env);
  if (!clientId || !clientSecret || !appIds.length) return map;
  const filters = ['external_game_source = 1', 'category = 1'];
  let filter = null;
  try {
    for (let offset = 0; offset < Math.min(appIds.length, STEAM_MAX_IGDB_MAPPED); offset += 250) {
      const uids = appIds.slice(offset, offset + 250).map((id) => `"${id}"`).join(',');
      const tryFilters = filter ? [filter] : filters;
      let rows = null;
      for (const candidate of tryFilters) {
        const result = await igdbQuery(env, 'external_games', `fields game,uid; where ${candidate} & uid = (${uids}); limit 500;`);
        if (result.ok && Array.isArray(result.payload) && (filter || result.payload.length)) {
          filter = candidate;
          rows = result.payload;
          break;
        }
      }
      if (!rows) break;
      rows.forEach((row) => {
        const appId = Number(row?.uid);
        if (Number.isInteger(row?.game) && Number.isInteger(appId) && !map.has(appId)) map.set(appId, row.game);
      });
    }
  } catch (error) {
    console.warn('IGDB external_games failed:', (error && error.message) || String(error));
  }
  return map;
};

/** Auth + method + key + profile checks shared by the Steam routes; returns { error } or { profile }. */
const prepareSteamRequest = async (request, env) => {
  const authError = await ensureAuthorized(request, env);
  if (authError) return { error: authError };
  if (request.method !== 'GET') {
    return { error: withCors(json({ message: 'Method not allowed' }, { status: 405 }), request, env) };
  }
  if (!String(env.STEAM_API_KEY || '').trim()) {
    return { error: withCors(json({ message: 'Steam anahtarı eksik.' }, { status: 500 }), request, env) };
  }
  const profile = parseSteamProfile(new URL(request.url).searchParams.get('profile'));
  if (!profile) {
    return { error: withCors(json({ message: 'Steam profil linkini ya da 17 haneli SteamID’ni yaz.' }, { status: 400 }), request, env) };
  }
  return { profile };
};

/** Custom URL name → SteamID64; returns { steamId } or { error }. */
const resolveSteamId = async (profile, request, env) => {
  if (profile.steamId) return { steamId: profile.steamId };
  const resolved = await steamGet(env, 'ISteamUser/ResolveVanityURL/v1/', { vanityurl: profile.vanity });
  if (!resolved.ok) return { error: steamUpstreamError(resolved, request, env) };
  const answer = resolved.payload?.response;
  if (answer?.success !== 1 || !STEAM_ID_PATTERN.test(String(answer.steamid || ''))) {
    return { error: withCors(json({ message: 'Bu adla bir Steam profili bulunamadı.' }, { status: 404 }), request, env) };
  }
  return { steamId: String(answer.steamid) };
};

const steamPrivateError = (request, env, what) => withCors(json({
  code: 'steam_private',
  message: `Bu Steam hesabının ${what} gizli. Steam → Profil → Profili düzenle → Gizlilik ayarları → “Oyun ayrıntıları”nı Herkese açık yap.`,
}, { status: 403 }), request, env);

/**
 * GET /steam/games?profile=<link | SteamID64 | custom name>
 * → { steamId, ownedCount, games: [{ appId, name, minutes, lastPlayed?, igdbId? }] } (played games only).
 */
const handleSteamGames = async (request, env) => {
  const prepared = await prepareSteamRequest(request, env);
  if (prepared.error) return prepared.error;
  try {
    const resolved = await resolveSteamId(prepared.profile, request, env);
    if (resolved.error) return resolved.error;
    const { steamId } = resolved;
    const owned = await steamGet(env, 'IPlayerService/GetOwnedGames/v1/', {
      steamid: steamId,
      include_appinfo: 1,
      include_played_free_games: 1,
      format: 'json',
    });
    if (!owned.ok) return steamUpstreamError(owned, request, env);
    const list = owned.payload?.response?.games;
    if (!Array.isArray(list)) return steamPrivateError(request, env, 'oyun listesi');
    const played = list
      .filter((game) => Number.isInteger(game?.appid) && typeof game.playtime_forever === 'number' && game.playtime_forever > 0)
      .map((game) => ({
        appId: game.appid,
        name: String(game.name || '').trim().slice(0, 200),
        minutes: Math.round(game.playtime_forever),
        lastPlayed: typeof game.rtime_last_played === 'number' && game.rtime_last_played > 0 ? game.rtime_last_played * 1000 : undefined,
      }))
      .filter((game) => game.name)
      .sort((a, b) => b.minutes - a.minutes)
      .slice(0, STEAM_MAX_GAMES);
    const igdbIds = await mapSteamAppsToIgdb(env, played.map((game) => game.appId));
    const games = played.map((game) => (igdbIds.has(game.appId) ? { ...game, igdbId: igdbIds.get(game.appId) } : game));
    // Every owned app (played or not): lets the apps tell "bought it" from "dropped it" for wishlist games.
    const ownedAppIds = list.map((game) => game?.appid).filter((appId) => Number.isInteger(appId)).slice(0, STEAM_MAX_GAMES * 2);
    return withCors(json({ steamId, ownedCount: list.length, ownedAppIds, games }), request, env);
  } catch (error) {
    console.warn('Steam request failed:', (error && error.name) || 'error');
    return withCors(json({ message: 'Steam servisine bağlanılamadı.' }, { status: 502 }), request, env);
  }
};

/** Store names for app ids (IStoreBrowseService/GetItems, no key needed), 100 per call. */
const steamStoreNames = async (appIds) => {
  const names = new Map();
  for (let offset = 0; offset < appIds.length; offset += STEAM_STORE_BATCH) {
    const input = {
      ids: appIds.slice(offset, offset + STEAM_STORE_BATCH).map((appid) => ({ appid })),
      context: { language: 'english', country_code: 'US' },
      data_request: { include_basic_info: false },
    };
    const url = new URL(`${STEAM_API_URL}/IStoreBrowseService/GetItems/v1/`);
    url.searchParams.set('input_json', JSON.stringify(input));
    const response = await fetch(url.toString(), { signal: AbortSignal.timeout(STEAM_TIMEOUT_MS) });
    if (!response.ok) break;
    const payload = await response.json().catch(() => null);
    (Array.isArray(payload?.response?.store_items) ? payload.response.store_items : []).forEach((item) => {
      const name = String(item?.name || '').trim().slice(0, 200);
      if (Number.isInteger(item?.appid) && name) names.set(item.appid, name);
    });
  }
  return names;
};

/**
 * GET /steam/wishlist?profile=<link | SteamID64 | custom name>
 * → { steamId, items: [{ appId, name, addedAt?, igdbId? }] } in the user's wishlist order.
 * IWishlistService/GetWishlist answers { response: {} } when the wishlist is private.
 */
const handleSteamWishlist = async (request, env) => {
  const prepared = await prepareSteamRequest(request, env);
  if (prepared.error) return prepared.error;
  try {
    const resolved = await resolveSteamId(prepared.profile, request, env);
    if (resolved.error) return resolved.error;
    const { steamId } = resolved;
    const wishlist = await steamGet(env, 'IWishlistService/GetWishlist/v1/', { steamid: steamId });
    if (!wishlist.ok) return steamUpstreamError(wishlist, request, env);
    const rows = wishlist.payload?.response?.items;
    if (!Array.isArray(rows)) {
      // Private and empty wishlists look the same; the item count tells them apart.
      const count = await steamGet(env, 'IWishlistService/GetWishlistItemCount/v1/', { steamid: steamId });
      if (count.ok && count.payload?.response?.count === 0) return withCors(json({ steamId, items: [] }), request, env);
      return steamPrivateError(request, env, 'istek listesi');
    }
    const picked = rows
      .filter((row) => Number.isInteger(row?.appid))
      .sort((a, b) => (Number(a.priority) || 0) - (Number(b.priority) || 0))
      .slice(0, STEAM_MAX_WISHLIST)
      .map((row) => ({
        appId: row.appid,
        addedAt: typeof row.date_added === 'number' && row.date_added > 0 ? row.date_added * 1000 : undefined,
      }));
    const appIds = picked.map((item) => item.appId);
    const [names, igdbIds] = await Promise.all([steamStoreNames(appIds), mapSteamAppsToIgdb(env, appIds)]);
    const items = picked
      .map((item) => ({ ...item, name: names.get(item.appId) || '', igdbId: igdbIds.get(item.appId) }))
      .filter((item) => item.name);
    return withCors(json({ steamId, items }), request, env);
  } catch (error) {
    console.warn('Steam wishlist failed:', (error && error.name) || 'error');
    return withCors(json({ message: 'Steam servisine bağlanılamadı.' }, { status: 502 }), request, env);
  }
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return handleOptions(request, env);
    }

    if (url.pathname === '/deepl/translate') {
      return handleDeepL(request, env);
    }

    if (url.pathname === '/ai/chat') {
      return handleAiChat(request, env);
    }

    if (url.pathname === '/weather') {
      return handleWeather(request, env);
    }

    if (url.pathname === '/calendar/events') {
      return handleCalendarEvents(request, env);
    }

    if (url.pathname === '/omdb') {
      return handleOmdb(request, env);
    }

    if (url.pathname === '/tmdb/discover') {
      return handleTmdbDiscover(request, env);
    }

    if (url.pathname === '/tmdb/details') {
      return handleTmdbDetails(request, env);
    }

    if (url.pathname === '/tmdb/search') {
      return handleTmdbSearch(request, env);
    }

    if (url.pathname === '/tmdb/person') {
      return handleTmdbPerson(request, env);
    }

    if (url.pathname === '/igdb/search') {
      return handleIgdbSearch(request, env);
    }

    if (url.pathname === '/igdb/lookup') {
      return handleIgdbLookup(request, env);
    }

    if (url.pathname === '/igdb/platforms') {
      return handleIgdbPlatforms(request, env);
    }

    if (url.pathname === '/steam/games') {
      return handleSteamGames(request, env);
    }

    if (url.pathname === '/steam/wishlist') {
      return handleSteamWishlist(request, env);
    }

    if (url.pathname === '/card-rates') {
      return handleCardRates(request, env);
    }

    if (url.pathname === '/market-rates') {
      return handleMarketRates(request, env);
    }

    if (url.pathname === '/stocks/quotes') {
      return handleStockQuotes(request, env);
    }

    if (url.pathname === '/stocks/chart') {
      return handleStockChart(request, env);
    }

    if (url.pathname === '/stocks/profile') {
      return handleStockProfile(request, env);
    }

    if (url.pathname === '/stocks/search') {
      return handleStockSearch(request, env);
    }

    return withCors(json({ message: 'Not found' }, { status: 404 }), request, env);
  },
};

