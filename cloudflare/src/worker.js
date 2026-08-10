const json = (data, init = {}) => {
  const headers = new Headers(init.headers || {});
  headers.set('Content-Type', 'application/json; charset=utf-8');
  return new Response(JSON.stringify(data), { ...init, headers });
};

const DEFAULT_CREDIT_CARD_RATES = {
  monthlyContractRate: 3.25,
  monthlyDelayRate: 3.55,
  monthlyCashAdvanceRate: 4.25,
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
    return withCors(json({ message: (error && error.message) || 'Oturum dogrulanamadi.' }, { status: 401 }), request, env);
  }
};

const ensureRateLimit = async (request, env, bindingName, scope) => {
  const limiter = env[bindingName];
  if (!limiter || typeof limiter.limit !== 'function') return null;
  const payload = verifiedAuthPayloads.get(request);
  const userId = typeof payload?.sub === 'string' ? payload.sub : 'unknown';
  const result = await limiter.limit({ key: `${scope}:${userId}` });
  if (result.success) return null;
  return withCors(json({ message: 'Çok fazla istek gönderildi. Lütfen biraz bekleyip tekrar dene.' }, { status: 429 }), request, env);
};

const ensureAuthorized = async (request, env) => {
  const hasBrowserOrigin = Boolean(request.headers.get('Origin') || request.headers.get('Referer'));
  if (hasBrowserOrigin) {
    const originError = ensureOrigin(request, env);
    if (originError) return originError;
  }
  const authError = await ensureFirebaseAuth(request, env);
  if (authError) return authError;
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

  const bodyText = await request.text();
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
        body: bodyText,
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

const handleAiChat = async (request, env) => {
  const authError = await ensureAuthorized(request, env);
  if (authError) return authError;
  if (request.method !== 'POST') {
    return withCors(json({ message: 'Method not allowed' }, { status: 405 }), request, env);
  }

  const openRouterApiKey = String(env.OPENROUTER_API_KEY || '').trim();
  const fallbackModel = String(env.OPENROUTER_MODEL || 'openrouter/free').trim();
  if (!openRouterApiKey) {
    return withCors(json({ message: 'OpenRouter API key eksik.' }, { status: 500 }), request, env);
  }

  const aiRateError = await ensureRateLimit(request, env, 'AI_RATE_LIMITER', 'ai-chat');
  if (aiRateError) return aiRateError;

  const contentLength = Number(request.headers.get('Content-Length') || 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_AI_BODY_BYTES) {
    return withCors(json({ message: 'İstek içeriği çok büyük.' }, { status: 413 }), request, env);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return withCors(json({ message: 'JSON body okunamadı.' }, { status: 400 }), request, env);
  }

  const allowedModels = String(env.OPENROUTER_ALLOWED_MODELS || fallbackModel)
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  const model = allowedModels.includes(fallbackModel) ? fallbackModel : allowedModels[0];
  const rawMessages = Array.isArray(body?.messages) ? body.messages : [];
  const messages = rawMessages.slice(-MAX_AI_MESSAGES).flatMap((message) => {
    const role = ['system', 'user', 'assistant'].includes(message?.role) ? message.role : null;
    const content = typeof message?.content === 'string' ? message.content.trim().slice(0, MAX_AI_MESSAGE_CHARS) : '';
    return role && content ? [{ role, content }] : [];
  });
  const totalMessageChars = messages.reduce((total, message) => total + message.content.length, 0);
  const requestedTemperature = typeof body?.temperature === 'number' ? body.temperature : 0.7;
  const temperature = Math.min(1, Math.max(0, requestedTemperature));
  const requestedMaxTokens = typeof body?.max_tokens === 'number' ? body.max_tokens : 1024;
  const maxTokens = Math.min(2048, Math.max(128, Math.round(requestedMaxTokens)));

  if (!model) {
    return withCors(json({ message: 'İzin verilen bir yapay zekâ modeli yapılandırılmamış.' }, { status: 500 }), request, env);
  }
  if (messages.length === 0 || totalMessageChars > MAX_AI_TOTAL_CHARS) {
    return withCors(json({ message: 'Mesaj listesi boş veya çok büyük.' }, { status: 400 }), request, env);
  }

  try {
    const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${openRouterApiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': getPrimaryAllowedOrigin(env),
        'X-Title': 'Recto',
      },
      body: JSON.stringify({
        model,
        messages,
        temperature,
        max_tokens: maxTokens,
      }),
    });

    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      return withCors(json({ message: payload?.error?.message || `OpenRouter isteği başarısız (${response.status})` }, { status: response.status }), request, env);
    }

    const content = String(payload?.choices?.[0]?.message?.content || '').trim();
    if (!content) {
      return withCors(json({ message: 'Model boş yanıt döndürdü.' }, { status: 502 }), request, env);
    }

    return withCors(json({ content }), request, env);
  } catch {
    return withCors(json({ message: 'OpenRouter servisine bağlanılamadı.' }, { status: 502 }), request, env);
  }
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
  const requestedLat = Number(url.searchParams.get('lat'));
  const requestedLon = Number(url.searchParams.get('lon'));
  const hasCoordinates = Number.isFinite(requestedLat) && Number.isFinite(requestedLon);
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

    const openMeteoResponse = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&hourly=temperature_2m,apparent_temperature,relative_humidity_2m,precipitation_probability,weather_code,wind_speed_10m&forecast_days=2&timezone=auto`);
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

const parseCreditCardRates = (html) => {
  const rows = html.match(/<tr[\s\S]*?<\/tr>/gi) || [];
  for (const row of rows) {
    if (!/\d{1,2}\/\d{1,2}\/\d{4}/.test(row)) continue;
    const cleaned = row.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
    const values = cleaned.match(/\d+,\d+/g) || [];
    if (values.length < 8) continue;
    const parsed = values.map((item) => Number(item.replace(',', '.')));
    if (parsed.some((item) => !Number.isFinite(item))) continue;
    return {
      monthlyContractRate: parsed[1],
      monthlyDelayRate: parsed[2],
      monthlyCashAdvanceRate: parsed[7],
    };
  }
  return null;
};

const handleCardRates = async (request, env) => {
  const authError = await ensureAuthorized(request, env);
  if (authError) return authError;
  if (request.method !== 'GET') {
    return withCors(json({ message: 'Method not allowed' }, { status: 405 }), request, env);
  }

  try {
    const response = await fetch(TCMB_CARD_RATES_URL);
    if (!response.ok) {
      return withCors(json(DEFAULT_CREDIT_CARD_RATES, { status: 200 }), request, env);
    }

    const html = await response.text();
    const parsed = parseCreditCardRates(html);
    return withCors(json(parsed || DEFAULT_CREDIT_CARD_RATES, { status: 200 }), request, env);
  } catch {
    return withCors(json(DEFAULT_CREDIT_CARD_RATES, { status: 200 }), request, env);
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

    if (url.pathname === '/card-rates') {
      return handleCardRates(request, env);
    }

    return withCors(json({ message: 'Not found' }, { status: 404 }), request, env);
  },
};

