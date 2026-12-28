import type { ApiError, FavoriReponse, RecettesListeReponse } from '../types/api';
import { tokenStorage, type TokenPair } from './tokenStorage';

/**
 * Client REST de `/wp-json/cuisine/v1/` (et de la recherche publique `/wp-json/custom/v1/search`).
 *
 * Authentification (contrat S1, inc/api/app-routes.php + filtre determine_current_user limité à /cuisine/v1/app/) :
 * l'appli envoie `Authorization: Bearer <jeton d'accès>` (jamais de cookie : credentials 'omit', donc jamais de
 * nonce wp_rest). Les jetons sont tenus par tokenStorage (expo-secure-store sur iOS / Android, mémoire seule sur le
 * web) ; ils ne sont jamais journalisés ni recopiés dans un message d'erreur.
 *
 * 401 sur une requête qui portait un jeton : UN SEUL renouvellement à la fois (promesse partagée), via le gestionnaire
 * fourni par setRefreshHandler (authApi : POST /app/auth/refresh, rotation). Les requêtes en attente rejouent une seule
 * fois avec le nouveau jeton. Échec définitif du renouvellement (refus, jeton absent, réponse invalide, ou 401 au
 * rejeu) : purge des jetons et du cache, puis onUnauthorized (purge de la session de l'écran). Échec passager (réseau,
 * délai, 429, 5xx) : l'erreur remonte sans déconnecter.
 *
 * Base : variable d'environnement EXPO_PUBLIC_API_URL (aucune URL en dur), qui finit par /wp-json/cuisine/v1 ; la
 * recherche publique en déduit /wp-json/custom/v1. https obligatoire ; http seulement vers localhost / 127.0.0.1 /
 * 10.0.2.2 et uniquement en développement (__DEV__).
 *
 * Garde-fous : méthodes en liste blanche, chemin relatif sans « % », « .. » ni « // » (segments dynamiques validés par
 * idSegment / postalSegment de types/api.ts), noms de paramètres stricts, délai maximal REQUEST_TIMEOUT_MS qui couvre
 * aussi la lecture du corps, taille de réponse bornée (MAX_RESPONSE_BYTES), JSON analysé sans exception non typée et
 * validable par un garde de type, pas de redirection suivie.
 *
 * Performance : cache mémoire des GET avec ETag (If-None-Match → 304 renvoie l'entrée en cache), borné à
 * CACHE_MAX_ENTRIES entrées de CACHE_MAX_ENTRY_BYTES au plus, jamais pour une réponse « no-store », clé par langue,
 * espace, état connecté et URL ; purge complète à la déconnexion et au changement de langue. Nouvel essai automatique
 * des GET (ou d'une requête marquée retry) sur 429 (Retry-After respecté) et 502 / 503 / 504 : MAX_RETRIES essais de
 * plus au plus, attente plafonnée à MAX_RETRY_WAIT_MS, interrompue par l'AbortSignal de l'appelant.
 */
export const REQUEST_TIMEOUT_MS = 15000;
export const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
export const MAX_RETRIES = 2;
export const MAX_RETRY_WAIT_MS = 10000;
export const CACHE_MAX_ENTRIES = 100;
export const CACHE_MAX_ENTRY_BYTES = 256 * 1024;
const METHODS = ['GET', 'POST', 'PUT', 'DELETE'] as const;
type Method = (typeof METHODS)[number];
/** Espace de noms REST : cuisine/v1 (routes de l'appli) ou custom/v1 (recherche publique du header). */
export type Namespace = 'cuisine' | 'custom';
const RETRY_STATUSES = new Set([429, 502, 503, 504]);

/** https://… partout ; http://… seulement vers localhost / 127.0.0.1 / 10.0.2.2 (émulateur Android) et en __DEV__. */
export function isAllowedBaseUrl(url: string, dev: boolean = __DEV__): boolean {
  const m = /^(https?):\/\/([^/?#@\s]+)(\/[^?#\s]*)?$/i.exec(url);
  if (!m) return false;
  if (m[1].toLowerCase() === 'https') return true;
  if (!dev) return false;
  const host = m[2].toLowerCase().replace(/:\d+$/, '');
  return host === 'localhost' || host === '127.0.0.1' || host === '10.0.2.2';
}

/** Chemin de route : commence par « / », caractères sûrs uniquement (pas de « % »), sans « // » ni segment « .. ». */
export function isSafePath(path: string): boolean {
  return /^\/[A-Za-z0-9\-._~/]*$/.test(path) && !path.includes('//') && !/(^|\/)\.\.?(\/|$)/.test(path);
}

const normalizeBase = (url: string) => url.trim().replace(/\/+$/, '');
const ENV_BASE = normalizeBase(process.env.EXPO_PUBLIC_API_URL ?? '');

let baseUrl: string | null = ENV_BASE && isAllowedBaseUrl(ENV_BASE) ? ENV_BASE : null;
let locale = 'fr';
let onUnauthorized: (() => void) | null = null;
let refreshHandler: RefreshHandler | null = null;
let refreshing: Promise<boolean> | null = null;
/** Incrémenté à chaque purge : un renouvellement lancé avant une déconnexion n'enregistre jamais ses jetons. */
let sessionEpoch = 0;

export const setBaseUrl = (url: string) => {
  const clean = normalizeBase(url);
  if (!isAllowedBaseUrl(clean)) throw new ApiRequestError(0, null, 'config');
  baseUrl = clean;
  clearApiCache();
};
/** Vrai si une base d'API valide est configurée (sinon l'appli reste sur ses données locales). */
export const isApiConfigured = (): boolean => baseUrl !== null;
/** Origine (schéma + hôte) de l'API, pour n'ouvrir que des liens du site lui-même. */
export function apiOrigin(): string | null {
  const m = baseUrl ? /^(https?:\/\/[^/]+)/i.exec(baseUrl) : null;
  return m ? m[1].toLowerCase() : null;
}
/** Base d'un espace de noms : custom/v1 se déduit de …/wp-json/cuisine/v1, sinon refus (config). */
function baseFor(ns: Namespace): string | null {
  if (!baseUrl) return null;
  if (ns === 'cuisine') return baseUrl;
  return /\/cuisine\/v1$/.test(baseUrl) ? baseUrl.replace(/\/cuisine\/v1$/, '/custom/v1') : null;
}

/** Langue de l'en-tête Accept-Language ; un changement purge le cache GET (réponses traduites). */
export const setApiLocale = (l: string) => {
  const next = /^[a-z]{2}(-[A-Z]{2})?$/.test(l) ? l : 'fr';
  if (next !== locale) clearApiCache();
  locale = next;
};
export const getApiLocale = () => locale;
/** Appelé quand la session est perdue (401 sans renouvellement possible) : la session de l'écran doit être purgée. */
export const setUnauthorizedHandler = (fn: (() => void) | null) => {
  onUnauthorized = fn;
};
/** Renouvellement : reçoit le jeton de renouvellement, renvoie la nouvelle paire (rotation) ou null si refusé. */
export type RefreshHandler = (refreshToken: string) => Promise<TokenPair | null>;
export const setRefreshHandler = (fn: RefreshHandler | null) => {
  refreshHandler = fn;
};

/** Codes d'erreur neutres (traduits par l'interface) : jamais d'URL, d'en-tête ni de jeton dans le message. */
export type ApiErrorCode = 'config' | 'method' | 'path' | 'network' | 'timeout' | 'aborted' | 'too_large' | 'invalid_response' | 'http' | 'unauthorized' | 'amounts_changed' | 'rate_limited';

export class ApiRequestError extends Error {
  constructor(public readonly status: number, public readonly body: ApiError | null, public readonly code: ApiErrorCode) {
    super(code);
  }
}
/** 409 amounts_changed : les montants ont changé côté serveur (abonnement-routes.php), à réafficher avant de payer. */
export class ApiAmountsChangedError extends ApiRequestError {
  constructor(body: ApiError | null, public readonly amounts: unknown) {
    super(409, body, 'amounts_changed');
  }
}
/** 429 : trop de requêtes ; retryAfter en secondes si le serveur l'indique. */
export class ApiRateLimitError extends ApiRequestError {
  constructor(body: ApiError | null, public readonly retryAfter: number | null) {
    super(429, body, 'rate_limited');
  }
}

type QueryValue = string | number | boolean | number[] | undefined;
export type Query = Record<string, QueryValue>;
const PARAM_NAME = /^[a-zA-Z0-9_-]{1,64}$/;

export function toQuery(params?: Query): string {
  if (!params) return '';
  const usp = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => {
    if (v === undefined || !PARAM_NAME.test(k)) return;
    if (Array.isArray(v)) v.forEach((x) => usp.append(k + '[]', String(x)));
    else usp.append(k, String(v));
  });
  const s = usp.toString();
  return s ? '?' + s : '';
}

/** Taille en octets UTF-8 d'un texte (TextEncoder s'il existe, sinon calcul direct sur les points de code). */
export function utf8ByteLength(s: string): number {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(s).length;
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length && (s.charCodeAt(i + 1) & 0xfc00) === 0xdc00) {
      n += 4;
      i++;
    } else n += 3; // BMP ou demi-substitut isolé (remplacé par U+FFFD, 3 octets)
  }
  return n;
}

/**
 * En-tête Retry-After (RFC 9110) : nombre de secondes ou date HTTP (« Wed, 21 Oct 2026 07:28:00 GMT »). Renvoie les
 * secondes restantes (>= 0, plafonnées à 1 h) ou null si absent / illisible.
 */
export function parseRetryAfter(value: string | null, now: number = Date.now()): number | null {
  const v = (value ?? '').trim();
  if (!v) return null;
  if (/^\d+$/.test(v)) return Math.min(Number(v), 3600);
  const at = Date.parse(v);
  if (!Number.isFinite(at)) return null;
  return Math.min(Math.max(0, Math.ceil((at - now) / 1000)), 3600);
}

/** Lecture du corps bornée à MAX_RESPONSE_BYTES (flux si disponible, sinon texte entier contrôlé). */
async function readBody(res: Response): Promise<string> {
  const declared = Number(res.headers.get('content-length') ?? '0');
  if (declared > MAX_RESPONSE_BYTES) throw new ApiRequestError(res.status, null, 'too_large');
  const reader = res.body && typeof res.body.getReader === 'function' ? res.body.getReader() : null;
  if (!reader) {
    const text = await res.text();
    // Sans flux : la limite porte sur les octets UTF-8 réels (un caractère peut en peser jusqu'à 4).
    if (text.length > MAX_RESPONSE_BYTES || utf8ByteLength(text) > MAX_RESPONSE_BYTES) throw new ApiRequestError(res.status, null, 'too_large');
    return text;
  }
  const decoder = new TextDecoder('utf-8');
  let size = 0;
  let out = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_RESPONSE_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw new ApiRequestError(res.status, null, 'too_large');
    }
    out += decoder.decode(value, { stream: true });
  }
  return out + decoder.decode();
}

function parseJson(text: string): { ok: true; value: unknown } | { ok: false } {
  if (!text) return { ok: true, value: null };
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false };
  }
}

const asApiError = (v: unknown): ApiError | null =>
  v && typeof v === 'object' && typeof (v as ApiError).code === 'string' && typeof (v as ApiError).message === 'string' ? (v as ApiError) : null;

export type Guard<T> = (v: unknown) => v is T;
/** Options d'une requête. auth: false n'envoie jamais le jeton ; retry: nouvel essai sur 429 / 502-504 (GET par défaut). */
export type RequestOpts<T> = {
  query?: Query;
  body?: unknown;
  signal?: AbortSignal;
  /** ETag fourni par l'appelant (getCached) : un 304 renvoie alors { notModified: true }. */
  etag?: string;
  guard?: Guard<T>;
  auth?: boolean;
  retry?: boolean;
  /** Cache mémoire ETag des GET (vrai par défaut ; jamais pour une réponse no-store). */
  cache?: boolean;
  ns?: Namespace;
};
/** Résultat d'une lecture avec cache : 304 n'est pas une erreur. */
export type CachedResult<T> = { notModified: true; etag: string | null } | { notModified: false; data: T; etag: string | null };

// ── Cache mémoire des GET (ETag) ─────────────────────────────────────────────
type CacheEntry = { etag: string; data: unknown };
const cache = new Map<string, CacheEntry>();
const ETAG_RE = /^(W\/)?"[\x21\x23-\x7E]{1,200}"$/;
/** Purge du cache GET (déconnexion, changement de langue ou de base). */
export function clearApiCache(): void {
  cache.clear();
}
/** Nombre d'entrées en cache (tests et diagnostic, sans exposer le contenu). */
export const apiCacheSize = (): number => cache.size;
function cacheGet(key: string): CacheEntry | undefined {
  const e = cache.get(key);
  if (e) {
    cache.delete(key); // LRU : l'entrée lue repasse en dernier
    cache.set(key, e);
  }
  return e;
}
function cacheSet(key: string, e: CacheEntry): void {
  cache.delete(key);
  cache.set(key, e);
  while (cache.size > CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next();
    if (oldest.done) break;
    cache.delete(oldest.value);
  }
}

/**
 * Purge complète de la session côté client : jetons (mémoire + stockage sécurisé), cache, renouvellement en cours
 * invalidé. Appelée par la déconnexion ; ne contacte pas le serveur (authApi.deconnexion le fait avant).
 */
export async function resetApiSession(): Promise<void> {
  sessionEpoch++;
  clearApiCache();
  await tokenStorage.clear();
}

async function failSession(): Promise<void> {
  await resetApiSession();
  onUnauthorized?.();
}

const isTransient = (e: unknown): boolean =>
  e instanceof ApiRequestError && (e.code === 'network' || e.code === 'timeout' || e.status === 429 || e.status >= 500);

/** Un seul renouvellement à la fois : toutes les requêtes en 401 attendent la même promesse. */
function refreshSession(): Promise<boolean> {
  if (!refreshing) {
    const epoch = sessionEpoch;
    refreshing = (async () => {
      const rt = tokenStorage.getRefreshToken();
      if (!rt || !refreshHandler) {
        await failSession();
        return false;
      }
      let pair: TokenPair | null = null;
      try {
        pair = await refreshHandler(rt);
      } catch (e) {
        if (isTransient(e)) throw e; // réseau, délai, 429, 5xx : on garde la session
        pair = null;
      }
      if (epoch !== sessionEpoch) return false; // déconnexion pendant le renouvellement : rien n'est enregistré
      if (!pair) {
        await failSession();
        return false;
      }
      await tokenStorage.save(pair);
      if (!tokenStorage.getAccessToken()) {
        await failSession();
        return false;
      }
      return true;
    })().finally(() => {
      refreshing = null;
    });
  }
  return refreshing;
}

/** Attente interrompable par l'AbortSignal de l'appelant. */
function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new ApiRequestError(0, null, 'aborted'));
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(new ApiRequestError(0, null, 'aborted'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort);
  });
}
/** Attente avant un nouvel essai sans Retry-After : 300 ms, 600 ms… (plafond 2 s) + un léger aléa. */
const backoffMs = (attempt: number) => Math.min(300 * 2 ** attempt, 2000) + Math.floor(Math.random() * 100);

type Raw = { status: number; headers: Headers; text: string };

/** Un appel réseau : délai maximal (en-têtes ET corps) + annulation par l'appelant (AbortSignal.any n'existe pas partout). */
async function attempt(method: Method, url: string, headers: Record<string, string>, body: string | undefined, signal?: AbortSignal): Promise<Raw> {
  if (signal?.aborted) throw new ApiRequestError(0, null, 'aborted'); // déjà annulée : aucun appel réseau
  // La cause est notée au moment de l'annulation : 'aborted' (appelant) ou 'timeout' (délai interne dépassé).
  const ctrl = new AbortController();
  let abortCause: 'timeout' | 'aborted' | null = null;
  const timer = setTimeout(() => {
    if (!abortCause) abortCause = 'timeout';
    ctrl.abort();
  }, REQUEST_TIMEOUT_MS);
  const onAbort = () => {
    if (!abortCause) abortCause = 'aborted';
    ctrl.abort();
  };
  signal?.addEventListener('abort', onAbort);
  try {
    const res = await fetch(url, { method, headers, body, signal: ctrl.signal, credentials: 'omit', redirect: 'error' });
    const text = res.status === 304 ? '' : await readBody(res);
    return { status: res.status, headers: res.headers, text };
  } catch (e) {
    if (e instanceof ApiRequestError) throw e;
    throw new ApiRequestError(0, null, ctrl.signal.aborted ? abortCause ?? 'aborted' : 'network');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

async function send<T>(method: Method, path: string, opts: RequestOpts<T>): Promise<CachedResult<T>> {
  if (!METHODS.includes(method)) throw new ApiRequestError(0, null, 'method');
  if (!isSafePath(path)) throw new ApiRequestError(0, null, 'path');
  const ns = opts.ns ?? 'cuisine';
  const base = baseFor(ns);
  if (!base) throw new ApiRequestError(0, null, 'config');
  const url = base + path + toQuery(opts.query);
  const useAuth = opts.auth !== false;
  const retry = opts.retry ?? method === 'GET';
  const useCache = method === 'GET' && opts.cache !== false && opts.etag === undefined;
  const body = opts.body !== undefined ? JSON.stringify(opts.body) : undefined;
  let replayed = false;
  let tries = 0;

  for (;;) {
    const token = useAuth ? tokenStorage.getAccessToken() : null;
    const headers: Record<string, string> = { Accept: 'application/json', 'Accept-Language': locale };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = 'Bearer ' + token;
    const key = useCache ? locale + '|' + ns + '|' + (token ? 'm' : 'v') + '|' + path + toQuery(opts.query) : null;
    const cached = key ? cacheGet(key) : undefined;
    const etagSent = opts.etag ?? cached?.etag;
    if (etagSent && ETAG_RE.test(etagSent)) headers['If-None-Match'] = etagSent;

    const raw = await attempt(method, url, headers, body, opts.signal);
    const etag = raw.headers.get('etag');
    if (raw.status === 304) {
      if (opts.etag !== undefined) return { notModified: true, etag: etag ?? opts.etag };
      if (cached) return { notModified: false, data: cached.data as T, etag: etag ?? cached.etag };
      throw new ApiRequestError(304, null, 'invalid_response');
    }
    const parsed = parseJson(raw.text);
    const errBody = parsed.ok ? asApiError(parsed.value) : null;

    if (raw.status === 401) {
      if (token) {
        if (!replayed) {
          replayed = true;
          const current = tokenStorage.getAccessToken();
          // Un autre appel a déjà renouvelé le jeton pendant celui-ci : on rejoue directement.
          if (current && current !== token) continue;
          if (await refreshSession()) continue;
        } else {
          await failSession(); // 401 même après renouvellement : session perdue
        }
      }
      throw new ApiRequestError(401, errBody, 'unauthorized');
    }
    if (raw.status === 409 && errBody?.code === 'amounts_changed') {
      throw new ApiAmountsChangedError(errBody, (errBody as ApiError & { data?: unknown }).data ?? null);
    }
    if (RETRY_STATUSES.has(raw.status)) {
      const retryAfter = parseRetryAfter(raw.headers.get('retry-after'));
      const wait = retryAfter !== null ? retryAfter * 1000 : backoffMs(tries);
      if (retry && tries < MAX_RETRIES && wait <= MAX_RETRY_WAIT_MS) {
        tries++;
        await sleep(wait, opts.signal);
        continue;
      }
      if (raw.status === 429) throw new ApiRateLimitError(errBody, retryAfter);
      throw new ApiRequestError(raw.status, errBody, 'http');
    }
    if (raw.status < 200 || raw.status >= 300) throw new ApiRequestError(raw.status, errBody, 'http');
    if (!parsed.ok || (opts.guard && !opts.guard(parsed.value))) throw new ApiRequestError(raw.status, null, 'invalid_response');
    const noStore = /no-store/i.test(raw.headers.get('cache-control') ?? '');
    if (key && etag && ETAG_RE.test(etag) && !noStore && raw.text.length <= CACHE_MAX_ENTRY_BYTES) cacheSet(key, { etag, data: parsed.value });
    return { notModified: false, data: parsed.value as T, etag };
  }
}

async function request<T>(method: Method, path: string, opts: RequestOpts<T> = {}): Promise<T> {
  const r = await send<T>(method, path, opts);
  if (r.notModified) throw new ApiRequestError(304, null, 'invalid_response');
  return r.data;
}

// Gardes de type des réponses déjà consommées.
export const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
export const isRecettesListe: Guard<RecettesListeReponse> = (v): v is RecettesListeReponse =>
  isObj(v) && typeof v.html === 'string' && typeof v.has_more === 'boolean' && typeof v.next_page === 'number';
export const isFavoriReponse: Guard<FavoriReponse> = (v): v is FavoriReponse => isObj(v) && typeof v.is_favorite === 'boolean' && typeof v.message === 'string';

/** Toute la logique HTTP passe par ici ; les modules de services/endpoints/ (un par fichier de routes du thème) ne font que typer les routes. */
export const api = {
  /** Requête complète (espace de noms, auth, retry, cache, corps) : base des modules endpoints/. */
  request: <T>(method: Method, path: string, opts: RequestOpts<T> = {}) => request<T>(method, path, opts),
  get: <T>(path: string, query?: Query, signal?: AbortSignal, guard?: Guard<T>) => request<T>('GET', path, { query, signal, guard }),
  /** GET avec ETag fourni par l'appelant : renvoie { notModified: true } sur 304 (ex. /app/ia/prompts). */
  getCached: <T>(path: string, etag?: string, query?: Query, guard?: Guard<T>) => send<T>('GET', path, { query, etag, guard }),
  post: <T>(path: string, body?: unknown, guard?: Guard<T>) => request<T>('POST', path, { body, guard }),
  put: <T>(path: string, body?: unknown, guard?: Guard<T>) => request<T>('PUT', path, { body, guard }),
  /** DELETE, avec un corps JSON facultatif (ex. DELETE /app/courses/listes/{id}). */
  del: <T>(path: string, body?: unknown, guard?: Guard<T>) => request<T>('DELETE', path, { body, guard }),
};
export type { Method as HttpMethod };
