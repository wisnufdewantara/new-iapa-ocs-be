// Daftar email notifikasi yang dikirim newocs + variabel yang boleh
// dipakai di template-nya. Teks default (label/subject/bodyHtml) per
// bahasa ada di src/i18n/locales/<lang>.json → emails.<key>.* (id = teks
// asli). Kalau admin belum pernah nyimpen override buat satu key+bahasa,
// teks default itu yang dipakai — jadi baris di tabel email_template CUMA
// ada kalau udah pernah diedit.
// Variabel diisi via {{nama}}, di-interpolate polos (no HTML escaping —
// isinya trusted, dikontrol admin doang, bukan dari input publik).
export const EMAIL_TEMPLATE_KEYS = [
  'loa',
  'certificate',
  'certificate_award',
  'invoice',
  'receipt',
  'paper_feedback',
  'password_reset',
] as const;
export type EmailTemplateKey = (typeof EMAIL_TEMPLATE_KEYS)[number];

export interface EmailTemplateDefault {
  key: EmailTemplateKey;
  variables: string[];
}

export const DEFAULT_EMAIL_TEMPLATES: EmailTemplateDefault[] = [
  { key: 'loa', variables: ['firstName', 'paperTitle'] },
  { key: 'certificate', variables: ['name', 'type', 'dashboardLink'] },
  { key: 'certificate_award', variables: ['firstName', 'awardLabel'] },
  { key: 'invoice', variables: ['firstName', 'description', 'deadlineBlock'] },
  { key: 'receipt', variables: ['firstName', 'description'] },
  { key: 'paper_feedback', variables: ['firstName', 'paperTitle', 'conferenceName', 'threadLink'] },
  { key: 'password_reset', variables: ['firstName', 'resetLink'] },
];
