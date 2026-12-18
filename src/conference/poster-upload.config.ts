import { BadRequestException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { existsSync, mkdirSync } from 'fs';
import { extname, join } from 'path';
import { diskStorage } from 'multer';
import { t, langOf } from '../i18n/i18n';

// Pola sama seperti papers-upload.config.ts / payment-upload.config.ts:
// disk lokal server, bukan Supabase Storage.
export const POSTERS_UPLOAD_DIR = join(process.cwd(), 'uploads', 'posters');

if (!existsSync(POSTERS_UPLOAD_DIR)) {
  mkdirSync(POSTERS_UPLOAD_DIR, { recursive: true });
}

export const posterUploadOptions = {
  storage: diskStorage({
    destination: POSTERS_UPLOAD_DIR,
    filename: (_req, file, cb) => {
      cb(null, `${Date.now()}-${randomUUID()}${extname(file.originalname)}`);
    },
  }),
  fileFilter: (req: unknown, file: Express.Multer.File, cb: (err: Error | null, accept: boolean) => void) => {
    if (!file.mimetype.startsWith('image/')) {
      cb(new BadRequestException(t('errors.upload.posterImage', undefined, langOf(req))), false);
      return;
    }
    cb(null, true);
  },
  limits: { fileSize: 5 * 1024 * 1024 },
};
