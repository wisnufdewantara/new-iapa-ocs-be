import { AsyncLocalStorage } from 'async_hooks';
import type { NextFunction, Request, Response } from 'express';
import id from './locales/id.json';
import en from './locales/en.json';
import th from './locales/th.json';
import ja from './locales/ja.json';
import zh from './locales/zh.json';

// Pesan yang keluar dari backend (error, validasi, email) diterjemahkan
// lewat key di src/i18n/locales/<lang>.json — pasangan dari sistem
// multi-bahasa FE (newocs-fe/src/i18n). Bahasa per request diambil dari
// header Accept-Language yang selalu dikirim FE (lib/axios.ts) dan
// disimpan di AsyncLocalStorage, jadi service cukup panggil t('...')
// tanpa nerusin bahasa ke mana-mana. Di luar request (job background,
// email ke orang lain) bahasanya dikasih eksplisit: t(key, params, lang),
// biasanya users.locale penerima.
//
// Bahasa Indonesia = sumber kebenaran key; scripts/check-i18n.mjs ngecek
// semua bahasa punya key & placeholder yang sama.

export const LANGS = ['id', 'en', 'th', 'ja', 'zh'] as const;
export type Lang = (typeof LANGS)[number];
export const DEFAULT_LANG: Lang = 'id';

type Dict = typeof id;
type Leaves<T, P extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Leaves<T[K], `${P}${K}.`>;
}[keyof T & string];
export type TKey = Leaves<Dict>;
export type TParams = Record<string, string | number | null | undefined>;

const DICTS: Record<Lang, unknown> = { id, en, th, ja, zh };

export function isLang(v: unknown): v is Lang {
  return typeof v === 'string' && (LANGS as readonly string[]).includes(v);
}

/** Normalisasi "en-US", "zh-Hans-CN", null, dst ke salah satu LANGS. */
export function normalizeLang(v: unknown, fallback: Lang = DEFAULT_LANG): Lang {
  if (typeof v !== 'string' || !v) return fallback;
  for (const part of v.split(',')) {
    const code = part.trim().split(';')[0].slice(0, 2).toLowerCase();
    if (code === 'in') return 'id';
    if (isLang(code)) return code;
  }
  return fallback;
}

const store = new AsyncLocalStorage<{ lang: Lang }>();

/** Middleware Express: simpan bahasa request (Accept-Language) buat t(). */
export function i18nMiddleware(req: Request, _res: Response, next: NextFunction) {
  store.run({ lang: normalizeLang(req.headers['accept-language']) }, next);
}

/** Bahasa request yang sedang diproses (default id di luar request). */
export function requestLang(): Lang {
  return store.getStore()?.lang ?? DEFAULT_LANG;
}

function lookup(dict: unknown, key: string): string | undefined {
  let node: unknown = dict;
  for (const part of key.split('.')) {
    if (node == null || typeof node !== 'object') return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return typeof node === 'string' && node !== '' ? node : undefined;
}

/**
 * Terjemahan backend. Tanpa `lang` → bahasa request aktif. Placeholder
 * {nama} diganti dari params; urutan fallback: lang → en → id → key.
 */
export function t(key: TKey, params?: TParams, lang: Lang = requestLang()): string {
  const text = lookup(DICTS[lang], key) ?? lookup(DICTS.en, key) ?? lookup(DICTS.id, key) ?? key;
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (m, k: string) => (params[k] != null ? String(params[k]) : m));
}

/**
 * Bahasa dari header request mentah. Dipakai di tempat yang jalan DI LUAR
 * konteks AsyncLocalStorage — mis. fileFilter multer, yang dipanggil dari
 * event stream upload (konteks socket), bukan dari rantai middleware.
 */
export function langOf(req: unknown): Lang {
  const headers = (req as { headers?: Record<string, unknown> } | null | undefined)?.headers;
  return normalizeLang(headers?.['accept-language']);
}

/** true kalau `key` ada di kamus Indonesia (sumber kebenaran key). */
export function isTKey(key: unknown): key is TKey {
  return typeof key === 'string' && lookup(DICTS.id, key) !== undefined;
}
