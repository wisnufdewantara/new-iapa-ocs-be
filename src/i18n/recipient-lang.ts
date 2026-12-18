import type { PrismaService } from '../prisma/prisma.service';
import { Lang, normalizeLang } from './i18n';

// Email selalu dibuat dalam bahasa PENERIMA, bukan bahasa admin yang
// menekan tombol kirim. Urutan: users.locale (diset dari toggle bahasa
// di FE, PATCH /api/auth/me/locale) → kalau belum pernah diset, tebak
// dari negara: kosong/Indonesia → id, selain itu → en.

const INDONESIA = new Set(['indonesia', 'id', 'idn', 'republic of indonesia', 'republik indonesia']);

export interface LangSource {
  locale?: string | null;
  country?: string | null;
}

export function recipientLang(user: LangSource | null | undefined): Lang {
  const country = (user?.country ?? '').trim().toLowerCase();
  const byCountry: Lang = !country || INDONESIA.has(country) ? 'id' : 'en';
  return user?.locale ? normalizeLang(user.locale, byCountry) : byCountry;
}

const LANG_SELECT = { locale: true, country: true } as const;

/**
 * Bahasa penulis paper (paper_writers) — belum tentu punya akun. Pakai
 * akun yang ter-link (user_id) kalau ada, kalau nggak bahasa submitter
 * paper-nya, terakhir default 'id'.
 */
export async function writerLang(
  prisma: PrismaService,
  writer: { user_id?: string | null; paper_id?: string | null },
): Promise<Lang> {
  if (writer.user_id) {
    const u = await prisma.users.findUnique({ where: { user_id: writer.user_id }, select: LANG_SELECT });
    if (u) return recipientLang(u);
  }
  if (writer.paper_id) {
    const p = await prisma.papers.findUnique({
      where: { paper_id: writer.paper_id },
      select: { users: { select: LANG_SELECT } },
    });
    if (p?.users) return recipientLang(p.users);
  }
  return 'id';
}
