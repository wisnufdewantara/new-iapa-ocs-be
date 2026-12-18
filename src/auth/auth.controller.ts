import { Body, Controller, Get, Patch, Post, Req, UnauthorizedException, UseGuards, ForbiddenException } from '@nestjs/common';
import { JwtAuthGuard } from './jwt-auth.guard';
import { PermissionsGuard } from '../common/permissions.guard';
import { RequirePermission } from '../common/permissions.decorator';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { VerifyAdminGateDto } from './dto/verify-admin-gate.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { UpdateLocaleDto } from './dto/update-locale.dto';
import { t } from '../i18n/i18n';

@Controller('api/auth')
export class AuthController {
  constructor(private authService: AuthService) {}

  @Post('login')
  login(@Body() dto: LoginDto) {
    return this.authService.login(dto.username, dto.password);
  }

  @Post('register')
  register(@Body() dto: RegisterDto) {
    return this.authService.register(dto);
  }

  @Post('forgot-password')
  forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.authService.forgotPassword(dto.usernameOrEmail);
  }

  @Post('reset-password')
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto.token, dto.newPassword);
  }

  // Dipakai buat auto-fill data penulis pertama di form Submit Paper
  // (niru VSubmitPaper.vue lama), karena JWT payload cuma bawa
  // sub/username/role, bukan affiliation/phone/gender.
  @Get('me')
  @UseGuards(JwtAuthGuard)
  me(@Req() req: any) {
    return this.authService.findProfile(req.user.userId);
  }

  @Patch('me')
  @UseGuards(JwtAuthGuard)
  updateMe(@Body() dto: UpdateProfileDto, @Req() req: any) {
    return this.authService.updateProfile(req.user.userId, dto);
  }

  // Bahasa pilihan (dari pemilih bahasa di FE) — dipakai buat email dari
  // sistem. Diabaikan saat "login sebagai": akun peserta nggak diubah.
  @Patch('me/locale')
  @UseGuards(JwtAuthGuard)
  updateLocale(@Body() dto: UpdateLocaleDto, @Req() req: any) {
    if (req.user.impersonatorId) return { locale: dto.locale, saved: false };
    return this.authService.updateLocale(req.user.userId, dto.locale);
  }

  @Patch('me/password')
  @UseGuards(JwtAuthGuard)
  changePassword(@Body() dto: ChangePasswordDto, @Req() req: any) {
    if (req.user.impersonatorId) {
      throw new ForbiddenException(t('errors.auth.passwordChangeWhileImpersonating'));
    }
    return this.authService.changePassword(req.user.userId, dto);
  }

  // Password kedua khusus buat masuk area /admin. Wajib sudah punya izin
  // admin_gate:verify dulu (JwtAuthGuard + PermissionsGuard) sebelum boleh
  // coba password gate ini — jadi ini lapisan tambahan, bukan pengganti login.
  @Post('verify-admin-gate')
  @UseGuards(JwtAuthGuard, PermissionsGuard)
  @RequirePermission('admin_gate', 'verify')
  verifyAdminGate(@Body() dto: VerifyAdminGateDto) {
    if (dto.password !== process.env.ADMIN_GATE_PASSWORD) {
      throw new UnauthorizedException(t('errors.auth.adminGateWrong'));
    }
    return { verified: true };
  }
}
