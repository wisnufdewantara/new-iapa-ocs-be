import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditLogService } from '../common/audit-log.service';
import { DEFAULT_EMAIL_TEMPLATES, EmailTemplateDefault } from './email-template.constant';
import { DEFAULT_LANG, Lang, TKey, t } from '../i18n/i18n';

// Override admin disimpan di tabel email_template (PK template_key,
// varchar 50) TANPA ubah skema: bahasa Indonesia pakai key polos (baris
// lama tetap valid), bahasa lain pakai "<key>@<lang>", mis. "loa@en".
export function storageKey(key: string, lang: Lang): string {
  return lang === DEFAULT_LANG ? key : `${key}@${lang}`;
}

type Part = 'label' | 'subject' | 'bodyHtml';

// Teks default dari locale JSON. t() tanpa params TIDAK menyentuh
// {{variabel}}, dan fallback-nya sudah lang → en → id.
function defaultText(key: string, part: Part, lang: Lang): string {
  return t(`emails.${key}.${part}` as TKey, undefined, lang);
}

@Injectable()
export class EmailTemplateService {
  constructor(
    private prisma: PrismaService,
    private auditLog: AuditLogService,
  ) {}

  private def(key: string): EmailTemplateDefault {
    const def = DEFAULT_EMAIL_TEMPLATES.find((d) => d.key === key);
    if (!def) throw new NotFoundException(t('errors.emailTemplates.unknown', { key }));
    return def;
  }

  /**
   * Semua template untuk satu bahasa (default id). `overridden` = sudah
   * ada override admin khusus bahasa itu. Label mengikuti bahasa UI admin
   * (request), subject/body mengikuti `locale` yang diminta.
   */
  async findAll(locale: Lang = DEFAULT_LANG) {
    const rows = await this.prisma.email_template.findMany({
      where: { template_key: { in: DEFAULT_EMAIL_TEMPLATES.map((d) => storageKey(d.key, locale)) } },
    });
    const byKey = new Map(rows.map((r) => [r.template_key, r]));
    return DEFAULT_EMAIL_TEMPLATES.map((d) => {
      const row = byKey.get(storageKey(d.key, locale));
      return {
        templateKey: d.key,
        label: t(`emails.${d.key}.label` as TKey),
        variables: d.variables,
        subject: row?.subject ?? defaultText(d.key, 'subject', locale),
        bodyHtml: row?.body_html ?? defaultText(d.key, 'bodyHtml', locale),
        overridden: !!row,
      };
    });
  }

  async update(key: string, dto: { subject: string; bodyHtml: string }, actorUserId?: string, locale: Lang = DEFAULT_LANG) {
    this.def(key);
    const id = storageKey(key, locale);
    const label = defaultText(key, 'label', DEFAULT_LANG) + (locale === DEFAULT_LANG ? '' : ` (${locale})`);
    const updated = await this.prisma.email_template.upsert({
      where: { template_key: id },
      create: { template_key: id, label, subject: dto.subject, body_html: dto.bodyHtml },
      update: { subject: dto.subject, body_html: dto.bodyHtml },
    });
    await this.auditLog.log(actorUserId, 'update_email_template', 'email_template', id);
    return updated;
  }

  /**
   * Dipakai Loa/Certificate/Payment/PaperFeedback/Auth — ambil subject+body
   * dalam bahasa PENERIMA lalu interpolate {{variabel}}. Urutan: override
   * admin bahasa itu → default bahasa itu → default en → default id.
   */
  async render(key: string, variables: Record<string, string>, lang: Lang = DEFAULT_LANG) {
    this.def(key);
    const row = await this.prisma.email_template.findUnique({ where: { template_key: storageKey(key, lang) } });
    const subject = row?.subject ?? defaultText(key, 'subject', lang);
    const bodyHtml = row?.body_html ?? defaultText(key, 'bodyHtml', lang);
    const interpolate = (s: string) => s.replace(/\{\{(\w+)\}\}/g, (_, k) => variables[k] ?? '');
    return { subject: interpolate(subject), bodyHtml: interpolate(bodyHtml) };
  }
}
