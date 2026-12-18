import { BadRequestException, Body, Controller, Get, Param, Put, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { PermissionsGuard } from '../common/permissions.guard';
import { RequirePermission } from '../common/permissions.decorator';
import { EmailTemplateService } from './email-template.service';
import { UpdateEmailTemplateDto } from './dto/update-email-template.dto';
import { DEFAULT_LANG, Lang, isLang, t } from '../i18n/i18n';

// ?locale= kosong → id (bahasa sumber); selain kode di LANGS ditolak 400.
function parseLocale(locale?: string): Lang {
  if (locale == null || locale === '') return DEFAULT_LANG;
  if (!isLang(locale)) throw new BadRequestException(t('errors.common.invalidLocale', { locale }));
  return locale;
}

// Sama permission dengan System Settings (settings:manage) — template
// email ini konsepnya bagian dari pengaturan sistem.
@Controller('api/email-templates')
@UseGuards(JwtAuthGuard, PermissionsGuard)
@RequirePermission('settings', 'manage')
export class EmailTemplateController {
  constructor(private emailTemplateService: EmailTemplateService) {}

  @Get()
  findAll(@Query('locale') locale?: string) {
    return this.emailTemplateService.findAll(parseLocale(locale));
  }

  @Put(':key')
  update(@Param('key') key: string, @Body() dto: UpdateEmailTemplateDto, @Req() req: any, @Query('locale') locale?: string) {
    return this.emailTemplateService.update(key, dto, (req.user as { userId: string }).userId, parseLocale(locale));
  }
}
