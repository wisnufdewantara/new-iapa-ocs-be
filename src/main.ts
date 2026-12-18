import 'reflect-metadata';
import 'dotenv/config';
import { join } from 'path';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ValidationPipe } from '@nestjs/common';
import { AppModule } from './app.module';
import { i18nMiddleware } from './i18n/i18n';
import { i18nValidationExceptionFactory } from './i18n/validation-exception.factory';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // Body parser dipasang manual dengan inflate: false — body request yang
  // dikompres (Content-Encoding gzip/deflate/br) langsung ditolak 415,
  // nggak pernah masuk decoder. Mitigasi CVE-2026-111497 (out-of-bounds
  // write di decoder Brotli Node.js, Okt 2026); browser nggak pernah kirim
  // body terkompres, jadi aman buat klien normal. Karena dipasang di sini,
  // Nest otomatis melewati parser bawaannya (dicek dari nama fungsi).
  // Opsi lain sama dengan default Nest (limit 100kb, urlencoded extended).
  app.useBodyParser('json', { inflate: false });
  app.useBodyParser('urlencoded', { inflate: false, extended: true });
  app.enableCors();
  // Bahasa per request (Accept-Language) buat pesan error/validasi — lihat src/i18n/i18n.ts.
  app.use(i18nMiddleware);
  // Pesan validasi diterjemahkan per constraint (bentuk respons tetap
  // message: string[]) — lihat src/i18n/validation-exception.factory.ts.
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, transform: true, exceptionFactory: i18nValidationExceptionFactory }),
  );
  // Dokumen paper & bukti transfer SENGAJA diblokir dari static route di
  // bawah — keduanya sekarang HARUS lewat endpoint terautentikasi/token
  // (PaperDocumentController, PaymentProofController), nggak boleh diakses
  // langsung publik tanpa auth lagi. Subfolder lain (certificate-templates,
  // dst) tetap publik lewat static route seperti biasa — udah dicek
  // terpisah (random UUID filename, nggak ada listing, nggak ada
  // disclosure URL saat gagal validasi).
  app.use((req: import('express').Request, res: import('express').Response, next: import('express').NextFunction) => {
    if (req.path.startsWith('/api/uploads/papers/') || req.path.startsWith('/api/uploads/payment-proofs/')) {
      res.status(404).end();
      return;
    }
    next();
  });
  // File upload baru (Submit Paper dst) disimpan di disk lokal server,
  // diserve balik lewat static route ini — lihat papers-upload.config.ts.
  // Prefix SENGAJA di bawah /api (bukan /uploads di root): di produksi,
  // .htaccess FE cuma exclude /api dari SPA-fallback rewrite, jadi path
  // di luar /api nggak pernah nyampe ke Node app ini sama sekali (balik
  // ke index.html, Content-Type text/html) — ketauan pas smoke test
  // 2026-09-07 setelah deploy Submit Paper.
  app.useStaticAssets(join(process.cwd(), 'uploads'), { prefix: '/api/uploads' });
  const port = process.env.PORT || 8081;
  await app.listen(port);
  console.log(`newocs-be listening on port ${port}`);
}
bootstrap();
