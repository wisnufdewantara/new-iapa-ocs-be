import { IsIn } from 'class-validator';
import { LANGS, type Lang } from '../../i18n/i18n';

export class UpdateLocaleDto {
  @IsIn(LANGS)
  locale: Lang;
}
